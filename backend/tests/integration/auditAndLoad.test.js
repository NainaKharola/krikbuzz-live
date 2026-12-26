import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import WebSocket from 'ws';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { setPool } from '../../src/config/db.js';
import { attachWebSocketServer, closeWebSocketServer, getConnectedClientCount } from '../../src/websocket/wsHub.js';
import { resetChatRateLimiter } from '../../src/services/chatService.js';
import { createInMemoryPgPool } from '../helpers/inMemoryPg.js';

function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const timestamps = [];
    ws.on('message', (data) => {
      timestamps.push(Date.now());
      messages.push(JSON.parse(data.toString()));
    });
    ws.once('open', () => resolve({ ws, messages, timestamps }));
    ws.once('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for condition'));
      }
    }, 10);
  });
}

describe('Mandatory Features Audit & 50-Client WebSocket Load Test', () => {
  let mockPool;
  let server;
  let baseUrl;
  let wsBaseUrl;
  let prevAiProvider;
  let adminToken;
  const fans = [];

  before(async () => {
    prevAiProvider = env.aiProvider;
    env.aiProvider = 'none';
    mockPool = createInMemoryPgPool();
    mockPool.__seedAdmin({
      id: crypto.randomUUID(),
      email: 'audit-admin@krikbuzz.test',
      name: 'Audit Admin',
      password_hash: await bcrypt.hash('adminpass123', 6),
    });
    setPool(mockPool);
    resetChatRateLimiter();

    const app = createApp();
    server = http.createServer(app);
    attachWebSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}/ws`;

    const adminLogin = await request(baseUrl).post('/api/auth/login').send({
      email: 'audit-admin@krikbuzz.test',
      password: 'adminpass123',
    });
    adminToken = adminLogin.body.token;

    for (let i = 1; i <= 3; i += 1) {
      const res = await request(baseUrl).post('/api/auth/signup').send({
        email: `audit-fan-${i}@test.com`,
        password: 'password123',
        name: `Audit Fan ${i}`,
        role: 'admin', // Must always be ignored
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.user.role, 'fan');
      fans.push({ token: res.body.token, user: res.body.user });
    }
  });

  after(async () => {
    env.aiProvider = prevAiProvider;
    closeWebSocketServer();
    await new Promise((resolve) => server.close(resolve));
    setPool(null);
  });

  it('protects admin simulation against missing, invalid, expired, and fan JWTs', async () => {
    assert.equal((await request(baseUrl).post('/api/matches/demo/simulate').send({})).status, 401);
    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', 'Bearer bad.jwt.value').send({})).status,
      401
    );

    const expired = jwt.sign(
      { sub: fans[0].user.id, email: fans[0].user.email, name: fans[0].user.name, role: 'admin' },
      env.jwtSecret,
      { expiresIn: -10 }
    );
    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${expired}`).send({})).status,
      401
    );

    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${fans[0].token}`).send({})).status,
      403
    );
  });

  it('locks predictions exactly when the over starts and awards 10, 3, and 0 points accurately', async () => {
    // At 0 legal balls, over 0 is locked and over 1 is open
    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/predictions').set('Authorization', `Bearer ${fans[0].token}`).send({ innings: 1, over: 0, bucket: '0-5' })).status,
      409
    );

    // 5 legal balls of over 0 played -> over 1 STILL open!
    for (let i = 0; i < 5; i += 1) {
      const s = await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${adminToken}`).send({ runsScored: 0, extras: 0, extraType: 'none', wicket: false });
      assert.equal(s.status, 201);
    }

    // All 3 fans predict over 1 (0-based index 1) right before the 6th ball of over 0
    // Actual over 1 total will be 3 runs ('0-5'):
    // - Fan 1 predicts '0-5' => 10 pts (exact)
    // - Fan 2 predicts '6-10' => 3 pts (adjacent)
    // - Fan 3 predicts '11+' => 0 pts (opposite)
    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/predictions').set('Authorization', `Bearer ${fans[0].token}`).send({ innings: 1, over: 1, bucket: '0-5' })).status,
      201
    );
    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/predictions').set('Authorization', `Bearer ${fans[1].token}`).send({ innings: 1, over: 1, bucket: '6-10' })).status,
      201
    );
    assert.equal(
      (await request(baseUrl).post('/api/matches/demo/predictions').set('Authorization', `Bearer ${fans[2].token}`).send({ innings: 1, over: 1, bucket: '11+' })).status,
      201
    );

    // Illegal wide on ball 5 of over 0 must NOT start over 1 yet!
    await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${adminToken}`).send({ runsScored: 0, extras: 1, extraType: 'wide', wicket: false });

    // 6th legal ball of over 0 completes over 0 -> over 1 starts NOW -> LOCKED!
    await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${adminToken}`).send({ runsScored: 0, extras: 0, extraType: 'none', wicket: false });
    const postLock = await request(baseUrl).post('/api/matches/demo/predictions').set('Authorization', `Bearer ${fans[0].token}`).send({ innings: 1, over: 1, bucket: '0-5' });
    assert.equal(postLock.status, 409);
    assert.equal(postLock.body.error.code, 'PREDICTION_LOCKED');

    // Over 1: 1 wide (1) + 2 singles (2) + 4 dots (0) => 3 runs ('0-5')
    await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${adminToken}`).send({ runsScored: 0, extras: 1, extraType: 'wide', wicket: false });
    for (const runs of [1, 1, 0, 0, 0, 0]) {
      await request(baseUrl).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${adminToken}`).send({ runsScored: runs, extras: 0, extraType: 'none', wicket: false });
    }

    const lb = await request(baseUrl).get('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    const byName = Object.fromEntries(lb.body.leaderboard.map((r) => [r.name, r.total_points]));
    assert.equal(byName['Audit Fan 1'], 10);
    assert.equal(byName['Audit Fan 2'], 3);
    assert.equal(byName['Audit Fan 3'], 0);
  });

  it('broadcasts chat in real time over WebSocket and enforces 5/10s per-user rate limit', async () => {
    resetChatRateLimiter();
    const observer = await openWs(`${wsBaseUrl}?matchId=demo&since=99999`);
    await waitFor(() => observer.messages.some((m) => m.type === 'synced'));

    for (let i = 1; i <= 5; i += 1) {
      const res = await request(baseUrl)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fans[0].token}`)
        .send({ text: `Realtime cheer ${i}` });
      assert.equal(res.status, 201);
    }

    await waitFor(() => observer.messages.filter((m) => m.type === 'chat').length === 5);
    const chatTexts = observer.messages.filter((m) => m.type === 'chat').map((m) => m.data.text);
    assert.deepEqual(chatTexts, [
      'Realtime cheer 1',
      'Realtime cheer 2',
      'Realtime cheer 3',
      'Realtime cheer 4',
      'Realtime cheer 5',
    ]);

    const sixth = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fans[0].token}`)
      .send({ text: 'Too fast!' });
    assert.equal(sixth.status, 429);
    assert.ok(sixth.body.error.details.retryAfterSec >= 1);

    // Different user is not affected by Fan 1's rate limit
    const otherUser = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fans[1].token}`)
      .send({ text: 'Fan 2 can still chat!' });
    assert.equal(otherUser.status, 201);

    observer.ws.close();
  });

  it('delivers every ball to 50 concurrent WebSocket clients within 1s and replays missed balls cleanly on reconnect', async () => {
    const CLIENT_COUNT = 50;
    const matchState = await request(baseUrl).get('/api/matches/demo');
    const baselineSeq = matchState.body.match.last_seq;

    // Connect 50 simultaneous WebSocket clients starting from baselineSeq
    const clients = await Promise.all(
      Array.from({ length: CLIENT_COUNT }, () => openWs(`${wsBaseUrl}?matchId=demo&since=${baselineSeq}`))
    );
    await waitFor(() => clients.every((c) => c.messages.some((m) => m.type === 'synced')));
    assert.equal(getConnectedClientCount('demo'), CLIENT_COUNT);

    // Broadcast 5 sequential balls and measure per-client delivery latency
    const latenciesMs = [];
    const expectedLiveSeqs = [];

    for (let i = 1; i <= 5; i += 1) {
      const sendAt = Date.now();
      const sim = await request(baseUrl)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ runsScored: i % 4, extras: 0, extraType: 'none', wicket: false });
      assert.equal(sim.status, 201);
      const seq = sim.body.ball.seq;
      expectedLiveSeqs.push(seq);

      await waitFor(() =>
        clients.every((c) => c.messages.some((m) => m.type === 'ball' && m.seq === seq))
      );

      for (const c of clients) {
        const idx = c.messages.findIndex((m) => m.type === 'ball' && m.seq === seq);
        latenciesMs.push(c.timestamps[idx] - sendAt);
      }
    }

    latenciesMs.sort((a, b) => a - b);
    const maxLatency = latenciesMs[latenciesMs.length - 1];
    const p95Latency = latenciesMs[Math.floor(latenciesMs.length * 0.95)];
    const medianLatency = latenciesMs[Math.floor(latenciesMs.length * 0.5)];
    console.log(
      `[50-WS BENCHMARK] deliveries=${latenciesMs.length} median=${medianLatency}ms p95=${p95Latency}ms max=${maxLatency}ms`
    );

    assert.ok(maxLatency < 1000, `Expected max latency < 1000ms, got ${maxLatency}ms`);

    // Every client must have all 5 balls in strict ascending order with zero duplicates
    for (const c of clients) {
      const seqs = c.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
      assert.deepEqual(seqs, expectedLiveSeqs);
    }

    // Disconnect 10 clients mid-match, emit 3 balls, reconnect with each client's lastSeq
    const reconnectingClients = clients.slice(0, 10);
    const disconnectSeq = expectedLiveSeqs[expectedLiveSeqs.length - 1];
    for (const c of reconnectingClients) c.ws.close();
    await waitFor(() => getConnectedClientCount('demo') === CLIENT_COUNT - 10);

    const missedSeqs = [];
    for (let i = 1; i <= 3; i += 1) {
      const sim = await request(baseUrl)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ runsScored: 2, extras: 0, extraType: 'none', wicket: false });
      assert.equal(sim.status, 201);
      missedSeqs.push(sim.body.ball.seq);
    }

    const reconnected = await Promise.all(
      reconnectingClients.map((_, idx) => {
        // Test varied reconnect offsets (lastSeen, lastSeen - 2, baseline)
        const since = idx % 3 === 0 ? disconnectSeq : idx % 3 === 1 ? disconnectSeq - 2 : baselineSeq;
        return openWs(`${wsBaseUrl}?matchId=demo&since=${since}`).then((client) => ({ client, since }));
      })
    );

    await waitFor(() => reconnected.every((r) => r.client.messages.some((m) => m.type === 'synced')));

    for (const { client, since } of reconnected) {
      const received = client.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
      const expected = [...expectedLiveSeqs, ...missedSeqs].filter((s) => s > since);
      assert.deepEqual(received, expected);
      assert.equal(new Set(received).size, received.length, 'No duplicates allowed on reconnect');
    }

    for (const c of clients.slice(10)) c.ws.close();
    for (const { client } of reconnected) client.ws.close();
  });
});
