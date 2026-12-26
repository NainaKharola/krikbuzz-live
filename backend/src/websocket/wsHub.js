import { EventEmitter } from 'node:events';
import { WebSocketServer, WebSocket } from 'ws';
import { query } from '../config/db.js';
import { logger } from '../utils/logger.js';

/**
 * Abstract event bus interface.
 * Today: in-process Node EventEmitter (single backend instance).
 * Future horizontal scale (100k fans): swap this adapter for Redis Pub/Sub
 * so every backend pod receives persisted match events from the simulator pod.
 */
class LocalMatchEventBus extends EventEmitter {
  publish(matchId, event) {
    this.emit(`match:${matchId}`, event);
  }

  subscribe(matchId, handler) {
    const channel = `match:${matchId}`;
    this.on(channel, handler);
    return () => this.off(channel, handler);
  }
}

export const matchEventBus = new LocalMatchEventBus();
matchEventBus.setMaxListeners(0); // Support many simultaneous WS clients cleanly

const clientsByMatch = new Map();
let wssInstance = null;
let heartbeatTimer = null;

/**
 * Shapes a database ball row into the exact required WebSocket message contract:
 * { type: "ball", seq: <int>, data: { ... } }
 */
export function formatBallMessage(ballRow) {
  return {
    type: 'ball',
    seq: Number(ballRow.seq),
    data: {
      id: ballRow.id !== undefined ? Number(ballRow.id) : undefined,
      match_id: ballRow.match_id,
      seq: Number(ballRow.seq),
      cycle_number: Number(ballRow.cycle_number ?? 1),
      innings: Number(ballRow.innings),
      over_number: Number(ballRow.over_number),
      ball_number: Number(ballRow.ball_number),
      batter: ballRow.batter,
      bowler: ballRow.bowler,
      runs_scored: Number(ballRow.runs_scored),
      extras: Number(ballRow.extras),
      extra_type: ballRow.extra_type,
      total_runs: Number(ballRow.total_runs),
      wicket: Boolean(ballRow.wicket),
      wicket_type: ballRow.wicket_type || null,
      wicket_player: ballRow.wicket_player || null,
      delivery_type: ballRow.delivery_type,
      legal_delivery: Boolean(ballRow.legal_delivery),
      commentary: ballRow.commentary || '',
      commentary_source: ballRow.commentary_source || 'fallback',
      created_at:
        ballRow.created_at instanceof Date
          ? ballRow.created_at.toISOString()
          : ballRow.created_at,
    },
  };
}

function safeSend(ws, payload) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
    return true;
  } catch (err) {
    logger.warn('Failed to send WebSocket message', { message: err.message });
    return false;
  }
}

/**
 * Non-blocking broadcast helper called ONLY AFTER database persistence succeeds.
 */
export function broadcastBall(matchId, ballRow) {
  const message = formatBallMessage(ballRow);
  setImmediate(() => matchEventBus.publish(matchId, message));
}

export function broadcastMatchEvent(matchId, event) {
  setImmediate(() => matchEventBus.publish(matchId, event));
}

export function getConnectedClientCount(matchId) {
  if (matchId) return clientsByMatch.get(matchId)?.size || 0;
  let total = 0;
  for (const set of clientsByMatch.values()) total += set.size;
  return total;
}

/**
 * Attaches the native `ws` server at path `/ws` on the existing HTTP server.
 *
 * Connection URL: ws://host:port/ws?matchId=demo&since=0
 *
 * Strict replay + buffering protocol (guarantees zero gaps and zero duplicates):
 *   1. Accept & validate matchId / since query parameters.
 *   2. Subscribe to live events immediately and buffer incoming messages.
 *   3. Query PostgreSQL for all balls where seq > since ORDER BY seq ASC.
 *   4. Send missed historical balls in ascending sequence order.
 *   5. Flush buffered live events whose seq > lastSentSeq (deduplicated).
 *   6. Transition to direct live delivery (still enforcing seq > lastSentSeq).
 */
export function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  wssInstance = wss;

  wss.on('connection', async (ws, req) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // Parse & validate URL query params
    let matchId;
    let sinceSeq;
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      matchId = (url.searchParams.get('matchId') || '').trim();
      const sinceRaw = url.searchParams.get('since') ?? '0';

      if (!matchId || !/^[a-zA-Z0-9_-]{1,64}$/.test(matchId)) {
        safeSend(ws, { type: 'error', code: 'INVALID_MATCH_ID', message: 'Invalid or missing matchId parameter.' });
        ws.close(4000, 'Invalid matchId');
        return;
      }

      if (!/^\d+$/.test(sinceRaw)) {
        safeSend(ws, { type: 'error', code: 'INVALID_SINCE', message: 'Parameter "since" must be a non-negative integer.' });
        ws.close(4001, 'Invalid since parameter');
        return;
      }
      sinceSeq = Number.parseInt(sinceRaw, 10);
    } catch {
      safeSend(ws, { type: 'error', code: 'MALFORMED_URL', message: 'Malformed WebSocket connection URL.' });
      ws.close(4002, 'Malformed URL');
      return;
    }

    // Track per-connection replay state BEFORE querying PostgreSQL
    let replaying = true;
    let lastSentSeq = sinceSeq;
    let buffer = [];
    let closed = false;

    // Step 2: Subscribe immediately so no live event arrives unseen during DB replay
    const unsubscribe = matchEventBus.subscribe(matchId, (event) => {
      if (closed || ws.readyState !== WebSocket.OPEN) return;

      if (replaying) {
        buffer.push(event);
        return;
      }

      if (event.type === 'ball') {
        const seq = Number(event.seq);
        if (seq <= lastSentSeq) return; // Strict deduplication
        lastSentSeq = seq;
      }
      safeSend(ws, event);
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      const set = clientsByMatch.get(matchId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) clientsByMatch.delete(matchId);
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    if (!clientsByMatch.has(matchId)) {
      clientsByMatch.set(matchId, new Set());
    }
    clientsByMatch.get(matchId).add(ws);

    try {
      // Confirm match exists
      const matchCheck = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
      if (matchCheck.rowCount === 0) {
        safeSend(ws, { type: 'error', code: 'MATCH_NOT_FOUND', message: `Match '${matchId}' not found.` });
        cleanup();
        ws.close(4004, 'Match not found');
        return;
      }

      // Step 3: Replay historical balls from PostgreSQL
      const replayRes = await query(
        `SELECT * FROM balls
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC`,
        [matchId, sinceSeq]
      );

      if (closed || ws.readyState !== WebSocket.OPEN) return;

      // Step 4: Send missed balls in ascending sequence order
      for (const row of replayRes.rows) {
        const seq = Number(row.seq);
        if (seq > lastSentSeq) {
          safeSend(ws, formatBallMessage(row));
          lastSentSeq = seq;
        }
      }

      // Step 5: Flush buffered live events not already sent during replay
      const pendingBalls = buffer
        .filter((e) => e.type === 'ball')
        .sort((a, b) => Number(a.seq) - Number(b.seq));
      const pendingOtherEvents = buffer.filter((e) => e.type !== 'ball');
      buffer = [];

      for (const ballEvent of pendingBalls) {
        const seq = Number(ballEvent.seq);
        if (seq > lastSentSeq) {
          safeSend(ws, ballEvent);
          lastSentSeq = seq;
        }
      }
      for (const otherEvent of pendingOtherEvents) {
        safeSend(ws, otherEvent);
      }

      // Step 6: Switch to direct live streaming
      replaying = false;

      // Informational sync frame so the frontend UI can show "Live & synced"
      safeSend(ws, {
        type: 'synced',
        matchId,
        lastSeq: lastSentSeq,
        replayedCount: replayRes.rowCount,
      });
    } catch (err) {
      logger.error('WebSocket replay failed', { matchId, sinceSeq, message: err.message });
      safeSend(ws, { type: 'error', code: 'REPLAY_FAILED', message: 'Failed to replay match events.' });
      cleanup();
      ws.close(1011, 'Replay error');
    }
  });

  // Periodic ping/pong heartbeat to detect half-open/dropped connections
  heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  });

  logger.info('WebSocket server attached at /ws');
  return wss;
}

export function closeWebSocketServer() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wssInstance) {
    for (const ws of wssInstance.clients) {
      ws.terminate();
    }
    wssInstance.close();
    wssInstance = null;
  }
  clientsByMatch.clear();
}
