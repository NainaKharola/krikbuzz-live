import test from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import { runFallbackModeration, moderateChatMessage } from '../../src/ai/moderation.js';
import { buildFallbackCommentary } from '../../src/ai/commentary.js';
import { buildDeterministicAnswer } from '../../src/ai/askTheMatch.js';
import { checkChatRateLimit, resetChatRateLimiter } from '../../src/services/chatService.js';

test('fallback moderation blocks abusive language, threats, spam, and URLs', () => {
  const safe = runFallbackModeration('What a massive six by Yadav!');
  assert.equal(safe.allowed, true);
  assert.equal(safe.source, 'fallback');

  const profane = runFallbackModeration('You are a total asshole');
  assert.equal(profane.allowed, false);
  assert.equal(profane.source, 'fallback');

  const url = runFallbackModeration('Check free streams at https://spam.example.com');
  assert.equal(url.allowed, false);

  const repeated = runFallbackModeration('goooooooooooooooal');
  assert.equal(repeated.allowed, false);
});

test('moderateChatMessage honestly reports fallback source when AI is unconfigured', async () => {
  const prevProvider = env.aiProvider;
  env.aiProvider = 'none';
  try {
    const res = await moderateChatMessage('Great bowling spell!');
    assert.equal(res.allowed, true);
    assert.equal(res.source, 'fallback');
  } finally {
    env.aiProvider = prevProvider;
  }
});

test('buildFallbackCommentary describes only delivery fields accurately', () => {
  const sixLine = buildFallbackCommentary({
    batter: 'S. Yadav',
    bowler: 'M. Siraj',
    runs_scored: 6,
    extras: 0,
    extra_type: 'none',
    wicket: false,
  });
  assert.match(sixLine, /SIX/i);
  assert.match(sixLine, /S\. Yadav/);
  assert.match(sixLine, /M\. Siraj/);

  const wicketLine = buildFallbackCommentary({
    batter: 'V. Kohli',
    bowler: 'J. Bumrah',
    runs_scored: 0,
    extras: 0,
    extra_type: 'none',
    wicket: true,
    wicket_type: 'bowled',
  });
  assert.match(wicketLine, /WICKET/i);
  assert.match(wicketLine, /bowled/i);
});

test('buildDeterministicAnswer answers strictly from facts and rejects out-of-scope questions', () => {
  const facts = {
    match: {
      title: 'Mumbai Strikers vs Bengaluru Blazers',
      battingTeam: 'Mumbai Strikers',
      striker: 'R. Sharma',
      nonStriker: 'I. Kishan',
      bowler: 'M. Siraj',
    },
    totalBallsRecorded: 12,
    currentInnings: {
      innings: 1,
      runs: 22,
      wickets: 1,
      overs: '2.0',
      runRate: 11,
      fours: 2,
      sixes: 2,
      extras: { total: 1, wides: 1, noBalls: 0, byes: 0, legByes: 0 },
      lastOver: { over: 1, runs: 13, bucket: '11+' },
    },
    matchTotals: { totalRuns: 22, totalWickets: 1, totalFours: 2, totalSixes: 2, totalExtras: 1 },
    topScorer: { name: 'R. Sharma', runs: 16, balls: 7, fours: 2, sixes: 1, strikeRate: 228.57 },
    topBowler: { name: 'M. Siraj', wickets: 1, runsConceded: 9, overs: '1.0', economy: 9 },
  };

  assert.match(buildDeterministicAnswer('Who is the top scorer?', facts), /R\. Sharma.*16 runs/);
  assert.match(buildDeterministicAnswer('How many wickets have fallen?', facts), /1 wicket/);
  assert.match(buildDeterministicAnswer('What is the current run rate?', facts), /11/);
  assert.match(buildDeterministicAnswer('How many runs did the last over produce?', facts), /13 runs/);
  assert.match(buildDeterministicAnswer('How many sixes have been hit?', facts), /2 sixes/);

  // Must refuse to invent unrecorded info
  const weatherReply = buildDeterministicAnswer('What is the weather forecast today?', facts);
  assert.match(weatherReply, /does not contain/i);
});

test('chat rate limiter allows 5 messages per 10 seconds and blocks the 6th', () => {
  resetChatRateLimiter();
  const baseTime = 1_000_000;
  for (let i = 0; i < 5; i += 1) {
    const r = checkChatRateLimit('user-1', baseTime + i * 500);
    assert.equal(r.allowed, true);
  }
  const sixth = checkChatRateLimit('user-1', baseTime + 3000);
  assert.equal(sixth.allowed, false);
  assert.ok(sixth.retryAfterSec >= 1);

  // Different user is independent
  assert.equal(checkChatRateLimit('user-2', baseTime + 3000).allowed, true);

  // After window expires, user-1 is allowed again
  assert.equal(checkChatRateLimit('user-1', baseTime + 11000).allowed, true);
});
