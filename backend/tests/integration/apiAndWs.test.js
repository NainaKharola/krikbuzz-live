process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'none';

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import WebSocket from 'ws';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { setPool } from '../../src/config/db.js';
import { attachWebSocketServer, closeWebSocketServer } from '../../src/websocket/wsHub.js';
import { resetChatRateLimiter } from '../../src/services/chatService.js';
import { createInMemoryPgPool } from '../helpers/inMemoryPg.js';

function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', (data) => messages.push(JSON.parse(data.toString())));
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for WebSocket condition'));
      }
    }, 20);
  });
}

describe('Krikbuzz Live API & WebSocket Integration', () => {
  let mockPool;
  let server;
  let baseUrl;
  let wsBaseUrl;
  let fanToken;
  let fan2Token;
  let adminToken;
  let prevAiProvider;

  before(async () => {
    prevAiProvider = env.aiProvider;
    env.aiProvider = 'none';
    mockPool = createInMemoryPgPool();
    // Bootstrap admin directly into DB (never via public signup)
    mockPool.__seedAdmin({
      id: crypto.randomUUID(),
      email: 'admin@krikbuzz.test',
      name: 'Match Admin',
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
  });

  after(async () => {
    env.aiProvider = prevAiProvider;
    closeWebSocketServer();
    await new Promise((resolve) => server.close(resolve));
    setPool(null);
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await request(baseUrl).get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  it('POST /api/auth/signup validates input, hashes password, and NEVER grants admin role from body', async () => {
    // Missing /api prefix must return 404 (no duplicate unprefixed routes)
    const wrongPrefix = await request(baseUrl).post('/auth/signup').send({
      email: 'fan1@test.com',
      password: 'password123',
      name: 'Fan One',
    });
    assert.equal(wrongPrefix.status, 404);
    assert.equal(wrongPrefix.body.error.code, 'ROUTE_NOT_FOUND');

    // Invalid input rejected with 400
    const badEmail = await request(baseUrl).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: 'password123',
      name: 'Fan One',
    });
    assert.equal(badEmail.status, 400);

    const shortPassword = await request(baseUrl).post('/api/auth/signup').send({
      email: 'shortpw@test.com',
      password: '123',
      name: 'Fan Short',
    });
    assert.equal(shortPassword.status, 400);

    const shortName = await request(baseUrl).post('/api/auth/signup').send({
      email: 'shortname@test.com',
      password: 'password123',
      name: 'A',
    });
    assert.equal(shortName.status, 400);

    const res = await request(baseUrl).post('/api/auth/signup').send({
      email: 'fan1@test.com',
      password: 'password123',
      name: 'Fan One',
      role: 'admin', // Attacker attempt — MUST be ignored
    });

    assert.equal(res.status, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'fan');
    assert.equal(res.body.user.email, 'fan1@test.com');
    assert.equal(res.body.user.password_hash, undefined);
    fanToken = res.body.token;

    // Verify password is stored hashed with bcrypt
    const stored = mockPool.__getUserByEmail('fan1@test.com');
    assert.notEqual(stored.password_hash, 'password123');
    assert.equal(await bcrypt.compare('password123', stored.password_hash), true);

    // Duplicate email rejected with 409
    const dup = await request(baseUrl).post('/api/auth/signup').send({
      email: 'fan1@test.com',
      password: 'password123',
      name: 'Fan Dup',
    });
    assert.equal(dup.status, 409);

    // Second fan for leaderboard test
    const f2 = await request(baseUrl).post('/api/auth/signup').send({
      email: 'fan2@test.com',
      password: 'password123',
      name: 'Fan Two',
    });
    assert.equal(f2.status, 201);
    fan2Token = f2.body.token;
  });

  it('POST /api/auth/login and GET /api/auth/me authenticate users accurately', async () => {
    const bad = await request(baseUrl).post('/api/auth/login').send({
      email: 'fan1@test.com',
      password: 'wrong-password',
    });
    assert.equal(bad.status, 401);

    const fanLogin = await request(baseUrl).post('/api/auth/login').send({
      email: 'fan1@test.com',
      password: 'password123',
    });
    assert.equal(fanLogin.status, 200);
    assert.ok(fanLogin.body.token);
    assert.equal(fanLogin.body.user.role, 'fan');
    assert.equal(fanLogin.body.user.password_hash, undefined);

    const meUnauth = await request(baseUrl).get('/api/auth/me');
    assert.equal(meUnauth.status, 401);

    const meRes = await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fanLogin.body.token}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.email, 'fan1@test.com');
    assert.equal(meRes.body.user.role, 'fan');

    const adminLogin = await request(baseUrl).post('/api/auth/login').send({
      email: 'admin@krikbuzz.test',
      password: 'adminpass123',
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.user.role, 'admin');
    adminToken = adminLogin.body.token;
  });

  it('POST /api/matches/:id/simulate enforces JWT and admin-only role', async () => {
    const unauth = await request(baseUrl).post('/api/matches/demo/simulate').send({});
    assert.equal(unauth.status, 401);

    const fanAttempt = await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    assert.equal(fanAttempt.status, 403);

    const invalidToken = await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', 'Bearer not-a-real-jwt')
      .send({});
    assert.equal(invalidToken.status, 401);
  });

  it('locks started over predictions, prevents duplicates, scores completed over, and updates leaderboard', async () => {
    // Over 0 is already active (0 legal balls played >= 0 * 6) -> locked
    const lockedRes = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 0, bucket: '0-5' });
    assert.equal(lockedRes.status, 409);

    // Fan 1 predicts '6-10' for Over 1 (0-based index 1) -> will be exact (8 runs) = 10 pts
    const p1 = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    assert.equal(p1.status, 201);

    // Duplicate prediction rejected via DB unique constraint
    const dup = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    assert.equal(dup.status, 409);

    // Fan 2 predicts '0-5' for Over 1 -> adjacent to '6-10' = 3 pts
    const p2 = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    assert.equal(p2.status, 201);

    // Simulate Over 0 (6 legal dots) + 1 wide (illegal, must NOT advance legal ball count)
    for (let i = 0; i < 6; i += 1) {
      const sim = await request(baseUrl)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ runsScored: 1, extras: 0, extraType: 'none', wicket: false });
      assert.equal(sim.status, 201);
      assert.equal(sim.body.ball.seq, i + 1);
    }

    // Over 1: 1 wide (1 run) + 6 legal deliveries summing to 7 runs => 8 total runs ('6-10')
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ runsScored: 0, extras: 1, extraType: 'wide', wicket: false });

    const over1Runs = [1, 1, 2, 0, 2, 1]; // sums to 7 (+1 wide = 8)
    for (const runs of over1Runs) {
      await request(baseUrl)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ runsScored: runs, extras: 0, extraType: 'none', wicket: false });
    }

    const lbRes = await request(baseUrl).get('/api/matches/demo/leaderboard');
    assert.equal(lbRes.status, 200);
    assert.equal(lbRes.body.leaderboard.length, 2);
    assert.equal(lbRes.body.leaderboard[0].name, 'Fan One');
    assert.equal(lbRes.body.leaderboard[0].total_points, 10);
    assert.equal(lbRes.body.leaderboard[1].name, 'Fan Two');
    assert.equal(lbRes.body.leaderboard[1].total_points, 3);
  });

  it('replays historical balls in order and delivers live WebSocket events without duplicates', async () => {
    // REST historical replay since seq=10
    const restReplay = await request(baseUrl).get('/api/matches/demo/balls?since=10');
    assert.equal(restReplay.status, 200);
    assert.equal(restReplay.body.balls.length, 3); // seq 11, 12, 13
    assert.deepEqual(restReplay.body.balls.map((b) => b.seq), [11, 12, 13]);

    // Connect WebSocket requesting replay since seq=9
    const { ws, messages } = await openWs(`${wsBaseUrl}?matchId=demo&since=9`);
    await waitFor(() => messages.some((m) => m.type === 'synced'));

    // Trigger 2 live balls while connected
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ runsScored: 4, extras: 0, extraType: 'none', wicket: false });
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ runsScored: 6, extras: 0, extraType: 'none', wicket: false });

    await waitFor(() => messages.filter((m) => m.type === 'ball').length === 6);
    ws.close();

    const seqs = messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    // Strict ascending order, zero gaps, zero duplicates: 10, 11, 12, 13, 14, 15
    assert.deepEqual(seqs, [10, 11, 12, 13, 14, 15]);
  });

  it('enforces chat authentication, HTTP 422 moderation, and 5/10s rate limit (HTTP 429)', async () => {
    resetChatRateLimiter();

    const unauth = await request(baseUrl).post('/api/matches/demo/chat').send({ text: 'Hello' });
    assert.equal(unauth.status, 401);

    const abusive = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'You are an asshole!' });
    assert.equal(abusive.status, 422);

    // Send 5 allowed messages (actually 4 more after the rate-limiter counted abusive attempt? Check!)
    resetChatRateLimiter();
    for (let i = 1; i <= 5; i += 1) {
      const ok = await request(baseUrl)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great shot #${i}!` });
      assert.equal(ok.status, 201);
      assert.equal(ok.body.message.moderation_source, 'fallback');
    }

    const sixth = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'One message too fast!' });
    assert.equal(sixth.status, 429);
  });

  it('POST /api/matches/:id/ask returns strictly grounded SQL answers', async () => {
    const sixesRes = await request(baseUrl)
      .post('/api/matches/demo/ask')
      .send({ question: 'How many sixes have been hit?' });
    assert.equal(sixesRes.status, 200);
    assert.match(sixesRes.body.answer, /1 six/);
    assert.equal(sixesRes.body.grounded, true);

    const outOfScope = await request(baseUrl)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the stadium crowd attendance and weather?' });
    assert.equal(outOfScope.status, 200);
    assert.match(outOfScope.body.answer, /does not contain/i);
  });
});
