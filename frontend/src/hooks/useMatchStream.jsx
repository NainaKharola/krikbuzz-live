import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { matchApi, chatApi, WS_BASE_URL } from '../services/api.js';
import { getApiErrorMessage } from '../utils/cricket.js';

const MatchStreamContext = createContext(null);

export function MatchStreamProvider({ matchId = 'demo', children }) {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting'); // connecting | live | reconnecting | offline
  const [lastPredictionEvent, setLastPredictionEvent] = useState(null);
  const [lastSeq, setLastSeq] = useState(0);

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());
  const seenChatIdsRef = useRef(new Set());
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const unmountedRef = useRef(false);

  const appendBallSafely = useCallback((ball) => {
    const seq = Number(ball.seq);
    if (!Number.isFinite(seq) || seenSeqsRef.current.has(seq)) return false;

    seenSeqsRef.current.add(seq);
    if (seq > lastSeqRef.current) {
      lastSeqRef.current = seq;
      setLastSeq(seq);
    }

    setBalls((prev) => {
      const next = [...prev, ball];
      // Keep ascending sequence order even under edge-case network jitter
      next.sort((a, b) => Number(a.seq) - Number(b.seq));
      return next;
    });
    return true;
  }, []);

  const appendChatSafely = useCallback((msg) => {
    const key = msg.id !== undefined ? String(msg.id) : `${msg.author_name}-${msg.created_at}-${msg.text}`;
    if (seenChatIdsRef.current.has(key)) return;
    seenChatIdsRef.current.add(key);
    setChatMessages((prev) => [...prev, msg]);
  }, []);

  const refreshMatchDetails = useCallback(async () => {
    try {
      const fresh = await matchApi.get(matchId);
      if (!unmountedRef.current) {
        setMatch(fresh);
      }
    } catch {
      // Non-fatal background refresh
    }
  }, [matchId]);

  useEffect(() => {
    unmountedRef.current = false;
    seenSeqsRef.current = new Set();
    seenChatIdsRef.current = new Set();
    lastSeqRef.current = 0;
    setLastSeq(0);
    setBalls([]);
    setChatMessages([]);
    setLoading(true);
    setError(null);
    setConnectionStatus('connecting');

    let active = true;

    const connectWebSocket = () => {
      if (!active || unmountedRef.current) return;

      const since = lastSeqRef.current;
      const wsUrl = `${WS_BASE_URL}?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      setConnectionStatus(reconnectAttemptsRef.current === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active || unmountedRef.current) return;
        reconnectAttemptsRef.current = 0;
        setConnectionStatus('live');
      };

      ws.onmessage = (event) => {
        if (!active || unmountedRef.current) return;
        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (payload.type === 'ball' && payload.data) {
          const added = appendBallSafely(payload.data);
          if (added) {
            // Keep scoreboard stats synchronized after new deliveries
            setMatch((prev) => {
              if (!prev) return prev;
              const isNewCycle = Number(payload.data.cycle_number) !== Number(prev.cycle_number);
              if (isNewCycle) return prev;
              return {
                ...prev,
                last_seq: Math.max(Number(prev.last_seq || 0), Number(payload.seq)),
              };
            });
          }
        } else if (payload.type === 'match_update' && payload.data) {
          setMatch((prev) => ({
            ...payload.data,
            stats: prev?.stats,
          }));
          // Periodically refresh full batting/bowling scorecard breakdown
          refreshMatchDetails();
        } else if (payload.type === 'commentary_update' && payload.data) {
          const { seq, commentary, commentary_source } = payload.data;
          setBalls((prev) =>
            prev.map((b) =>
              Number(b.seq) === Number(seq)
                ? { ...b, commentary, commentary_source }
                : b
            )
          );
        } else if (payload.type === 'chat' && payload.data) {
          appendChatSafely(payload.data);
        } else if (payload.type === 'prediction_scored' && payload.data) {
          setLastPredictionEvent({ ...payload.data, receivedAt: Date.now() });
        } else if (payload.type === 'synced') {
          setConnectionStatus('live');
        }
      };

      ws.onclose = () => {
        if (!active || unmountedRef.current) return;
        reconnectAttemptsRef.current += 1;
        setConnectionStatus('reconnecting');
        const delayMs = Math.min(10000, 1000 * Math.pow(1.6, Math.min(reconnectAttemptsRef.current, 5)));
        reconnectTimerRef.current = setTimeout(connectWebSocket, delayMs);
      };

      ws.onerror = () => {
        if (!active || unmountedRef.current) return;
        setConnectionStatus('offline');
      };
    };

    // Strict hydration sequence:
    // 1. Fetch current match details via REST
    // 2. Fetch historical balls via REST
    // 3. Connect to WebSocket starting from last known seq
    async function hydrateAndConnect() {
      try {
        const [matchData, historicalBalls, initialChat] = await Promise.all([
          matchApi.get(matchId),
          matchApi.ballsSince(matchId, 0),
          chatApi.list(matchId, 60).catch(() => []),
        ]);

        if (!active || unmountedRef.current) return;

        setMatch(matchData);

        const sortedBalls = [...historicalBalls].sort((a, b) => Number(a.seq) - Number(b.seq));
        let maxSeq = 0;
        for (const ball of sortedBalls) {
          const seq = Number(ball.seq);
          seenSeqsRef.current.add(seq);
          if (seq > maxSeq) maxSeq = seq;
        }
        lastSeqRef.current = maxSeq;
        setLastSeq(maxSeq);
        setBalls(sortedBalls);

        const seenChat = new Set();
        for (const msg of initialChat) {
          seenChat.add(String(msg.id));
        }
        seenChatIdsRef.current = seenChat;
        setChatMessages(initialChat);

        setLoading(false);
        connectWebSocket();
      } catch (err) {
        if (!active || unmountedRef.current) return;
        setError(getApiErrorMessage(err, 'Unable to load match data. Make sure the backend server is running.'));
        setLoading(false);
        setConnectionStatus('offline');
      }
    }

    hydrateAndConnect();

    return () => {
      active = false;
      unmountedRef.current = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [matchId, appendBallSafely, appendChatSafely, refreshMatchDetails]);

  return (
    <MatchStreamContext.Provider
      value={{
        matchId,
        match,
        balls,
        chatMessages,
        loading,
        error,
        connectionStatus,
        lastSeq,
        lastPredictionEvent,
        refreshMatchDetails,
        appendChatSafely,
      }}
    >
      {children}
    </MatchStreamContext.Provider>
  );
}

export function useMatchStream() {
  const ctx = useContext(MatchStreamContext);
  if (!ctx) {
    throw new Error('useMatchStream must be used inside MatchStreamProvider');
  }
  return ctx;
}
