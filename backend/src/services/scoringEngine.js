/**
 * Pure, deterministic cricket scoring & prediction engine.
 * Zero database or network dependencies — easy to unit-test and explain in interviews.
 */

export const VALID_BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Formats legal ball count into standard cricket overs notation (e.g., 14 -> "2.2").
 */
export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Math.floor(Number(legalBalls) || 0));
  return `${Math.floor(safeBalls / 6)}.${safeBalls % 6}`;
}

/**
 * Calculates run rate as runs per 6 legal balls, rounded to 2 decimals.
 */
export function calculateRunRate(totalRuns, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((totalRuns * 6) / legalBalls).toFixed(2));
}

/**
 * Determines whether a delivery counts as a legal ball toward the over.
 *
 * Rules:
 * - Wides and no-balls NEVER count as legal deliveries.
 * - Byes and leg-byes DO count as legal deliveries unless combined with a wide or no-ball.
 */
export function isLegalDelivery(extraType = 'none') {
  return !['wide', 'noball', 'noball+bye', 'noball+legbye'].includes(extraType);
}

/**
 * Maps total runs scored in an over to its prediction bucket.
 */
export function getRunsBucket(overRuns) {
  const runs = Math.max(0, Number(overRuns) || 0);
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Scores a fan's over prediction:
 * - Exact bucket match  => 10 points
 * - Adjacent bucket     => 3 points
 * - Opposite bucket     => 0 points
 */
export function calculatePredictionPoints(predictedBucket, actualBucket) {
  const predictedIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIdx = VALID_BUCKETS.indexOf(actualBucket);
  if (predictedIdx === -1 || actualIdx === -1) return 0;

  const distance = Math.abs(predictedIdx - actualIdx);
  if (distance === 0) return 10;
  if (distance === 1) return 3;
  return 0;
}

/**
 * Computes the next delivery's over/ball coordinates and updated innings totals
 * from the previous innings state and the delivery outcome.
 */
export function applyDeliveryToState(state, outcome) {
  const extraType = outcome.extraType || 'none';
  const legal = outcome.legalDelivery !== undefined
    ? Boolean(outcome.legalDelivery) && isLegalDelivery(extraType)
    : isLegalDelivery(extraType);

  const runsScored = Math.max(0, Number(outcome.runsScored) || 0);
  const extras = Math.max(0, Number(outcome.extras) || 0);
  const totalBallRuns = runsScored + extras;

  // Wides/no-balls can only produce run-out wickets in real cricket.
  const wicket = Boolean(outcome.wicket) && (legal || outcome.wicketType === 'run out');
  const overNumber = Math.floor(state.legalBalls / 6);

  const nextLegalBalls = legal ? state.legalBalls + 1 : state.legalBalls;
  // Legal deliveries show 1..6; illegal deliveries keep current ball count in over (0..5)
  const ballNumber = legal ? ((nextLegalBalls - 1) % 6) + 1 : state.legalBalls % 6;

  const overCompleted = legal && nextLegalBalls > 0 && nextLegalBalls % 6 === 0;
  const nextTotalRuns = state.totalRuns + totalBallRuns;
  const nextWickets = Math.min(10, state.wickets + (wicket ? 1 : 0));
  const nextExtrasTotal = (state.extrasTotal || 0) + extras;

  // Determine how many runs came from batters running between the wickets (for strike rotation)
  const runningRuns =
    extraType === 'bye' || extraType === 'legbye'
      ? extras
      : extraType === 'wide'
        ? Math.max(0, extras - 1)
        : extraType === 'noball+bye' || extraType === 'noball+legbye'
          ? Math.max(0, extras - 1)
          : runsScored;

  const swapForRuns = runningRuns % 2 === 1;

  return {
    overNumber,
    ballNumber,
    legalDelivery: legal,
    extraType,
    runsScored,
    extras,
    totalRunsForBall: totalBallRuns,
    wicket,
    wicketType: wicket ? outcome.wicketType || 'caught' : null,
    deliveryType: outcome.deliveryType || classifyDelivery(runsScored, extraType, wicket),
    overCompleted,
    swapForRuns,
    nextState: {
      totalRuns: nextTotalRuns,
      wickets: nextWickets,
      legalBalls: nextLegalBalls,
      extrasTotal: nextExtrasTotal,
      overs: formatOvers(nextLegalBalls),
      runRate: calculateRunRate(nextTotalRuns, nextLegalBalls),
    },
  };
}

export function classifyDelivery(runsScored, extraType, wicket) {
  if (wicket) return 'wicket';
  if (extraType === 'wide') return 'wide';
  if (extraType.startsWith('noball')) return 'noball';
  if (extraType === 'bye') return 'bye';
  if (extraType === 'legbye') return 'legbye';
  if (runsScored === 0) return 'dot';
  if (runsScored === 1) return 'single';
  if (runsScored === 2) return 'double';
  if (runsScored === 3) return 'triple';
  if (runsScored === 4) return 'four';
  if (runsScored === 6) return 'six';
  return 'runs';
}

/**
 * Aggregates a list of ball rows into accurate scoreboard statistics:
 * totals, overs, run rate, extras breakdown, batter figures, and bowler figures.
 */
export function aggregateInningsStats(balls) {
  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  let fours = 0;
  let sixes = 0;

  for (const ball of balls) {
    const runsOffBat = Number(ball.runs_scored ?? ball.runsScored ?? 0);
    const ballExtras = Number(ball.extras ?? 0);
    const ballTotal = Number(ball.total_runs ?? ball.totalRuns ?? runsOffBat + ballExtras);
    const extraType = ball.extra_type ?? ball.extraType ?? 'none';
    const legal = Boolean(ball.legal_delivery ?? ball.legalDelivery);
    const isWicket = Boolean(ball.wicket);
    const overNum = Number(ball.over_number ?? ball.overNumber ?? 0);
    const batterName = ball.batter;
    const bowlerName = ball.bowler;

    totalRuns += ballTotal;
    if (isWicket) wickets += 1;
    if (legal) legalBalls += 1;
    if (runsOffBat === 4) fours += 1;
    if (runsOffBat === 6) sixes += 1;

    extras.total += ballExtras;
    if (extraType === 'wide') extras.wides += ballExtras;
    else if (extraType === 'noball') extras.noBalls += ballExtras;
    else if (extraType === 'bye') extras.byes += ballExtras;
    else if (extraType === 'legbye') extras.legByes += ballExtras;
    else if (extraType === 'noball+bye') {
      extras.noBalls += 1;
      extras.byes += Math.max(0, ballExtras - 1);
    } else if (extraType === 'noball+legbye') {
      extras.noBalls += 1;
      extras.legByes += Math.max(0, ballExtras - 1);
    }

    // Batter figures (wides do not count as balls faced)
    if (!battersMap.has(batterName)) {
      battersMap.set(batterName, {
        name: batterName,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        strikeRate: 0,
      });
    }
    const bStat = battersMap.get(batterName);
    bStat.runs += runsOffBat;
    if (extraType !== 'wide') bStat.balls += 1;
    if (runsOffBat === 4) bStat.fours += 1;
    if (runsOffBat === 6) bStat.sixes += 1;
    if (isWicket && (ball.wicket_player || batterName) === batterName) {
      bStat.out = true;
    }

    // Bowler figures (byes & leg-byes are NOT charged to bowler)
    if (!bowlersMap.has(bowlerName)) {
      bowlersMap.set(bowlerName, {
        name: bowlerName,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      });
    }
    const bwStat = bowlersMap.get(bowlerName);
    if (legal) bwStat.legalBalls += 1;
    if (extraType !== 'bye' && extraType !== 'legbye') {
      const charged =
        extraType === 'noball+bye' || extraType === 'noball+legbye' ? 1 + runsOffBat : ballTotal;
      bwStat.runsConceded += charged;
    }
    if (isWicket && (ball.wicket_type ?? ball.wicketType) !== 'run out') {
      bwStat.wickets += 1;
    }

    // Over summary
    oversMap.set(overNum, (oversMap.get(overNum) || 0) + ballTotal);
  }

  const batters = Array.from(battersMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(2)) : 0,
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: calculateRunRate(bw.runsConceded, bw.legalBalls),
  }));

  const overSummaries = Array.from(oversMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, runs]) => ({ over, runs, bucket: getRunsBucket(runs) }));

  return {
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    extras,
    fours,
    sixes,
    batters,
    bowlers,
    overSummaries,
  };
}
