import test from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import {
  isAiConfigured,
  isGroqReasoningModel,
  generateAiText,
  resetAiProviderState,
  getRateLimitCooldownMs,
} from '../../src/ai/aiProvider.js';
import { generateBallCommentary, scheduleCommentaryEnrichment } from '../../src/ai/commentary.js';
import { moderateChatMessage } from '../../src/ai/moderation.js';
import { answerMatchQuestion } from '../../src/ai/askTheMatch.js';
import { setPool } from '../../src/config/db.js';
import { createInMemoryPgPool } from '../helpers/inMemoryPg.js';

function withTempGroqEnv(overrides, fn) {
  const saved = {
    aiProvider: env.aiProvider,
    groqApiKey: env.groqApiKey,
    groqModel: env.groqModel,
    aiTimeoutMs: env.aiTimeoutMs,
  };
  Object.assign(env, {
    aiProvider: 'groq',
    groqApiKey: 'test-key-not-real',
    groqModel: 'openai/gpt-oss-20b',
    aiTimeoutMs: 500,
    ...overrides,
  });
  resetAiProviderState();
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      Object.assign(env, saved);
      resetAiProviderState();
    });
}

test('isGroqReasoningModel detects gpt-oss and reasoning families', () => {
  assert.equal(isGroqReasoningModel('openai/gpt-oss-20b'), true);
  assert.equal(isGroqReasoningModel('openai/gpt-oss-120b'), true);
  assert.equal(isGroqReasoningModel('llama-3.1-8b-instant'), false);
});

test('missing API key cleanly falls back for all three AI features', async () => {
  await withTempGroqEnv({ aiProvider: 'groq', groqApiKey: '' }, async () => {
    assert.equal(isAiConfigured(), false);
    const out = await generateAiText({ systemPrompt: 's', userPrompt: 'u' });
    assert.equal(out, null);

    const comm = await generateBallCommentary({
      batter: 'R. Sharma',
      bowler: 'M. Siraj',
      runs_scored: 4,
      extras: 0,
      extra_type: 'none',
      total_runs: 4,
      wicket: false,
      legal_delivery: true,
    });
    assert.equal(comm.source, 'fallback');
    assert.match(comm.commentary, /FOUR/i);

    const mod = await moderateChatMessage('Great shot!');
    assert.equal(mod.allowed, true);
    assert.equal(mod.source, 'fallback');
  });
});

test('groq gpt-oss-20b sends reasoning_effort=low, include_reasoning=false, max_completion_tokens and no reasoning_format', async (t) => {
  let capturedBody = null;
  let capturedAuth = null;

  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    capturedAuth = init.headers.Authorization;
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: '<think>internal</think>"R. Sharma drives M. Siraj cleanly for four. Extra ignored sentence."',
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  await withTempGroqEnv({}, async () => {
    const comm = await generateBallCommentary({
      over_number: 1,
      ball_number: 2,
      batter: 'R. Sharma',
      bowler: 'M. Siraj',
      runs_scored: 4,
      extras: 0,
      extra_type: 'none',
      total_runs: 4,
      wicket: false,
      legal_delivery: true,
    });

    assert.equal(capturedAuth, 'Bearer test-key-not-real');
    assert.equal(capturedBody.model, 'openai/gpt-oss-20b');
    assert.equal(capturedBody.reasoning_effort, 'low');
    assert.equal(capturedBody.include_reasoning, false);
    assert.equal('reasoning_format' in capturedBody, false);
    assert.equal('max_tokens' in capturedBody, false);
    assert.ok(capturedBody.max_completion_tokens >= 512);
    assert.equal(comm.source, 'ai');
    assert.equal(comm.commentary, 'R. Sharma drives M. Siraj cleanly for four.');
  });
});

test('invalid API key (401) returns null and falls back honestly', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 })
  );

  await withTempGroqEnv({}, async () => {
    const comm = await generateBallCommentary({
      batter: 'V. Kohli',
      bowler: 'J. Bumrah',
      runs_scored: 1,
      extras: 0,
      extra_type: 'none',
      total_runs: 1,
      wicket: false,
      legal_delivery: true,
    });
    assert.equal(comm.source, 'fallback');

    const mod = await moderateChatMessage('Well played team!');
    assert.equal(mod.allowed, true);
    assert.equal(mod.source, 'fallback');
  });
});

test('HTTP 429 enters cooldown and prevents repeated requests', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
      status: 429,
      headers: { 'retry-after': '5' },
    });
  });

  await withTempGroqEnv({}, async () => {
    const first = await generateAiText({ systemPrompt: 's', userPrompt: 'u' });
    assert.equal(first, null);
    assert.equal(calls, 1);
    assert.ok(getRateLimitCooldownMs() > 0);

    const second = await generateAiText({ systemPrompt: 's', userPrompt: 'u' });
    assert.equal(second, null);
    assert.equal(calls, 1, 'Second request must be skipped during cooldown');
  });
});

test('AI timeout aborts cleanly and falls back without throwing', async (t) => {
  t.mock.method(globalThis, 'fetch', (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      });
    })
  );

  await withTempGroqEnv({ aiTimeoutMs: 50 }, async () => {
    const res = await generateBallCommentary({
      batter: 'S. Yadav',
      bowler: 'L. Ferguson',
      runs_scored: 6,
      extras: 0,
      extra_type: 'none',
      total_runs: 6,
      wicket: false,
      legal_delivery: true,
    });
    assert.equal(res.source, 'fallback');
    assert.match(res.commentary, /SIX/i);
  });
});

test('moderateChatMessage uses JSON mode, blocks abuse via AI, and falls back on malformed JSON', async (t) => {
  let nextContent = '{"allowed":false,"reason":"Harassment detected"}';
  let capturedResponseFormat = null;

  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    capturedResponseFormat = JSON.parse(init.body).response_format;
    return new Response(
      JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: nextContent } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  await withTempGroqEnv({}, async () => {
    const blocked = await moderateChatMessage('Go throw yourself off the stand');
    assert.deepEqual(capturedResponseFormat, { type: 'json_object' });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.source, 'ai');
    assert.match(blocked.reason, /Harassment/i);

    nextContent = 'not valid json at all';
    const fallback = await moderateChatMessage('Let us cheer for the batters!');
    assert.equal(fallback.allowed, true);
    assert.equal(fallback.source, 'fallback');
  });
});

test('answerMatchQuestion grounds facts via SQL before calling AI and refuses out-of-scope', async (t) => {
  const pool = createInMemoryPgPool();
  setPool(pool);
  await pool.query(
    `INSERT INTO balls (
       match_id, seq, cycle_number, innings, over_number, ball_number,
       batter, bowler, runs_scored, extras, extra_type, total_runs,
       wicket, wicket_type, wicket_player, delivery_type, legal_delivery,
       commentary, commentary_source
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'fallback')`,
    ['demo', 1, 1, 1, 0, 1, 'R. Sharma', 'M. Siraj', 6, 0, 'none', 6, false, null, null, 'six', true, 'SIX!']
  );

  let fetchCalls = 0;
  let capturedPrompt = '';
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    fetchCalls += 1;
    capturedPrompt = JSON.parse(init.body).messages[1].content;
    return new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'stop',
            message: { content: 'R. Sharma is the top scorer with 6 runs off 1 ball.' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  await withTempGroqEnv({}, async () => {
    const outOfScope = await answerMatchQuestion('demo', 'What is the weather forecast today?');
    assert.equal(outOfScope.source, 'database');
    assert.equal(fetchCalls, 0, 'Out-of-scope questions should be refused without calling Groq');
    assert.match(outOfScope.answer, /does not contain/i);

    const grounded = await answerMatchQuestion('demo', 'Who is the top scorer?');
    assert.equal(grounded.source, 'ai');
    assert.equal(fetchCalls, 1);
    assert.match(capturedPrompt, /R\. Sharma/);
    assert.match(grounded.answer, /6 runs/);
  });
});

test('scheduleCommentaryEnrichment never throws when AI or DB fails', async (t) => {
  const failingPool = {
    query: async () => {
      throw new Error('DB unavailable during async enrichment');
    },
  };
  setPool(failingPool);

  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content: 'Crisp single taken.' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  );

  await withTempGroqEnv({}, async () => {
    scheduleCommentaryEnrichment(
      {
        match_id: 'demo',
        seq: 1,
        over_number: 0,
        ball_number: 1,
        batter: 'R. Sharma',
        bowler: 'M. Siraj',
        runs_scored: 1,
        extras: 0,
        extra_type: 'none',
        total_runs: 1,
        wicket: false,
        legal_delivery: true,
        commentary: 'R. Sharma works a single off M. Siraj.',
        commentary_source: 'fallback',
      },
      () => {}
    );
    await new Promise((r) => setTimeout(r, 80));
  });
});
