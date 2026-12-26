import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOvers,
  calculateRunRate,
  isLegalDelivery,
  getRunsBucket,
  calculatePredictionPoints,
  applyDeliveryToState,
  aggregateInningsStats,
} from '../../src/services/scoringEngine.js';

test('formatOvers converts legal ball counts accurately', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
  assert.equal(formatOvers(120), '20.0');
});

test('calculateRunRate handles zero balls and computes runs per over', () => {
  assert.equal(calculateRunRate(0, 0), 0);
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(calculateRunRate(15, 10), 9);
  assert.equal(calculateRunRate(25, 18), 8.33);
});

test('isLegalDelivery handles wides, no-balls, byes, and leg-byes correctly', () => {
  assert.equal(isLegalDelivery('none'), true);
  assert.equal(isLegalDelivery('bye'), true);
  assert.equal(isLegalDelivery('legbye'), true);
  assert.equal(isLegalDelivery('wide'), false);
  assert.equal(isLegalDelivery('noball'), false);
  assert.equal(isLegalDelivery('noball+bye'), false);
  assert.equal(isLegalDelivery('noball+legbye'), false);
});

test('prediction bucket mapping and scoring points follow exact rules', () => {
  assert.equal(getRunsBucket(0), '0-5');
  assert.equal(getRunsBucket(5), '0-5');
  assert.equal(getRunsBucket(6), '6-10');
  assert.equal(getRunsBucket(10), '6-10');
  assert.equal(getRunsBucket(11), '11+');
  assert.equal(getRunsBucket(24), '11+');

  // Exact match = 10 pts
  assert.equal(calculatePredictionPoints('0-5', '0-5'), 10);
  assert.equal(calculatePredictionPoints('6-10', '6-10'), 10);
  assert.equal(calculatePredictionPoints('11+', '11+'), 10);

  // Adjacent = 3 pts
  assert.equal(calculatePredictionPoints('0-5', '6-10'), 3);
  assert.equal(calculatePredictionPoints('6-10', '0-5'), 3);
  assert.equal(calculatePredictionPoints('6-10', '11+'), 3);
  assert.equal(calculatePredictionPoints('11+', '6-10'), 3);

  // Opposite = 0 pts
  assert.equal(calculatePredictionPoints('0-5', '11+'), 0);
  assert.equal(calculatePredictionPoints('11+', '0-5'), 0);
});

test('applyDeliveryToState does not increment legalBalls on wide or no-ball', () => {
  const base = { totalRuns: 10, wickets: 1, legalBalls: 5, extrasTotal: 0 };

  // Wide on 0.5 keeps legalBalls at 5 and does NOT complete over
  const wideRes = applyDeliveryToState(base, {
    runsScored: 0,
    extras: 1,
    extraType: 'wide',
    wicket: false,
  });
  assert.equal(wideRes.legalDelivery, false);
  assert.equal(wideRes.overNumber, 0);
  assert.equal(wideRes.ballNumber, 5);
  assert.equal(wideRes.overCompleted, false);
  assert.equal(wideRes.nextState.legalBalls, 5);
  assert.equal(wideRes.nextState.totalRuns, 11);
  assert.equal(wideRes.nextState.extrasTotal, 1);

  // No-ball with 4 off bat keeps legalBalls at 5
  const nbRes = applyDeliveryToState(base, {
    runsScored: 4,
    extras: 1,
    extraType: 'noball',
    wicket: false,
  });
  assert.equal(nbRes.legalDelivery, false);
  assert.equal(nbRes.nextState.legalBalls, 5);
  assert.equal(nbRes.nextState.totalRuns, 15);
  assert.equal(nbRes.overCompleted, false);

  // Leg-bye IS a legal delivery and completes the over on ball 6
  const lbRes = applyDeliveryToState(base, {
    runsScored: 0,
    extras: 1,
    extraType: 'legbye',
    wicket: false,
  });
  assert.equal(lbRes.legalDelivery, true);
  assert.equal(lbRes.ballNumber, 6);
  assert.equal(lbRes.nextState.legalBalls, 6);
  assert.equal(lbRes.nextState.overs, '1.0');
  assert.equal(lbRes.overCompleted, true);
  assert.equal(lbRes.swapForRuns, true);
});

test('aggregateInningsStats computes batter, bowler, extras, and run rate accurately', () => {
  const sampleBalls = [
    { over_number: 0, batter: 'A', bowler: 'X', runs_scored: 4, extras: 0, extra_type: 'none', total_runs: 4, wicket: false, legal_delivery: true },
    { over_number: 0, batter: 'A', bowler: 'X', runs_scored: 0, extras: 1, extra_type: 'wide', total_runs: 1, wicket: false, legal_delivery: false },
    { over_number: 0, batter: 'A', bowler: 'X', runs_scored: 6, extras: 0, extra_type: 'none', total_runs: 6, wicket: false, legal_delivery: true },
    { over_number: 0, batter: 'A', bowler: 'X', runs_scored: 0, extras: 1, extra_type: 'bye', total_runs: 1, wicket: false, legal_delivery: true },
    { over_number: 0, batter: 'B', bowler: 'X', runs_scored: 0, extras: 0, extra_type: 'none', total_runs: 0, wicket: true, wicket_type: 'bowled', legal_delivery: true },
  ];

  const stats = aggregateInningsStats(sampleBalls);
  assert.equal(stats.totalRuns, 12);
  assert.equal(stats.wickets, 1);
  assert.equal(stats.legalBalls, 4);
  assert.equal(stats.overs, '0.4');
  assert.equal(stats.fours, 1);
  assert.equal(stats.sixes, 1);
  assert.equal(stats.extras.total, 2);
  assert.equal(stats.extras.wides, 1);
  assert.equal(stats.extras.byes, 1);

  const batterA = stats.batters.find((b) => b.name === 'A');
  assert.equal(batterA.runs, 10);
  // Wide does NOT count as a ball faced by batter A (4, 6, bye => 3 balls)
  assert.equal(batterA.balls, 3);
  assert.equal(batterA.fours, 1);
  assert.equal(batterA.sixes, 1);

  const bowlerX = stats.bowlers.find((b) => b.name === 'X');
  assert.equal(bowlerX.legalBalls, 4);
  assert.equal(bowlerX.wickets, 1);
  // Bye is NOT charged to bowler X (12 total - 1 bye = 11)
  assert.equal(bowlerX.runsConceded, 11);
});
