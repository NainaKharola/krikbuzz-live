import { query, withTransaction } from '../config/db.js';
import { AppError } from '../utils/errors.js';
import { getInningsTeams } from '../simulator/roster.js';
import {
  formatOvers,
  calculateRunRate,
  applyDeliveryToState,
  aggregateInningsStats,
} from './scoringEngine.js';
import {
  scoreOverPredictions,
  voidRemainingInningsPredictions,
} from './predictionService.js';
import { buildFallbackCommentary, scheduleCommentaryEnrichment } from '../ai/commentary.js';
import { isAiConfigured } from '../ai/aiProvider.js';
import { broadcastBall, broadcastMatchEvent } from '../websocket/wsHub.js';

/**
 * Generates a realistic cricket delivery outcome using weighted probabilities.
 * Includes dots, singles, doubles, triples, boundaries, sixes, wides, no-balls,
 * byes, leg-byes, and wickets (bowled, caught, lbw, run out).
 */
export function generateRealisticOutcome() {
  const roll = Math.random();

  if (roll < 0.30) return { runsScored: 0, extras: 0, extraType: 'none', wicket: false };
  if (roll < 0.56) return { runsScored: 1, extras: 0, extraType: 'none', wicket: false };
  if (roll < 0.67) return { runsScored: 2, extras: 0, extraType: 'none', wicket: false };
  if (roll < 0.69) return { runsScored: 3, extras: 0, extraType: 'none', wicket: false };
  if (roll < 0.80) return { runsScored: 4, extras: 0, extraType: 'none', wicket: false };
  if (roll < 0.86) return { runsScored: 6, extras: 0, extraType: 'none', wicket: false };
  if (roll < 0.90) {
    // Wide: illegal delivery (+1 or +2 extras)
    return { runsScored: 0, extras: Math.random() < 0.85 ? 1 : 2, extraType: 'wide', wicket: false };
  }
  if (roll < 0.925) {
    // No-ball: illegal delivery (+1 extra + optional bat runs)
    const batRuns = Math.random() < 0.6 ? 0 : Math.random() < 0.7 ? 1 : 4;
    return { runsScored: batRuns, extras: 1, extraType: 'noball', wicket: false };
  }
  if (roll < 0.945) {
    // Leg-bye: legal delivery
    return { runsScored: 0, extras: Math.random() < 0.8 ? 1 : 2, extraType: 'legbye', wicket: false };
  }
  if (roll < 0.955) {
    // Bye: legal delivery
    return { runsScored: 0, extras: 1, extraType: 'bye', wicket: false };
  }

  // Wicket (~4.5% of balls)
  const wicketTypes = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];
  const wicketType = wicketTypes[Math.floor(Math.random() * wicketTypes.length)];
  return { runsScored: 0, extras: 0, extraType: 'none', wicket: true, wicketType };
}

export function formatMatchRow(row) {
  return {
    id: row.id,
    title: row.title,
    venue: row.venue,
    team_a: row.team_a,
    team_b: row.team_b,
    team_a_short: row.team_a_short,
    team_b_short: row.team_b_short,
    overs_limit: Number(row.overs_limit),
    status: row.status,
    is_demo: Boolean(row.is_demo),
    cycle_number: Number(row.cycle_number),
    current_innings: Number(row.current_innings),
    total_runs: Number(row.total_runs),
    wickets: Number(row.wickets),
    legal_balls: Number(row.legal_balls),
    overs: formatOvers(row.legal_balls),
    run_rate: calculateRunRate(Number(row.total_runs), Number(row.legal_balls)),
    extras_total: Number(row.extras_total),
    target: Number(row.current_innings) === 2 ? Number(row.inning1_runs) + 1 : null,
    innings1: {
      team: row.team_a,
      team_short: row.team_a_short,
      runs: Number(row.inning1_runs),
      wickets: Number(row.inning1_wickets),
      legal_balls: Number(row.inning1_legal_balls),
      overs: formatOvers(row.inning1_legal_balls),
    },
    innings2: {
      team: row.team_b,
      team_short: row.team_b_short,
      runs: Number(row.inning2_runs),
      wickets: Number(row.inning2_wickets),
      legal_balls: Number(row.inning2_legal_balls),
      overs: formatOvers(row.inning2_legal_balls),
    },
    last_seq: Math.max(0, Number(row.next_seq) - 1),
    striker: row.striker,
    non_striker: row.non_striker,
    bowler: row.bowler,
    last_result_summary: row.last_result_summary || null,
    updated_at: row.updated_at,
  };
}

export async function listMatches() {
  const res = await query(
    `SELECT * FROM matches
     ORDER BY is_demo DESC, updated_at DESC`
  );
  return res.rows.map(formatMatchRow);
}

export async function getMatchDetails(matchId) {
  const matchRes = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
  if (matchRes.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }
  const match = matchRes.rows[0];

  const ballsRes = await query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND cycle_number = $2 AND innings = $3
     ORDER BY seq ASC`,
    [matchId, match.cycle_number, match.current_innings]
  );

  const stats = aggregateInningsStats(ballsRes.rows);

  return {
    ...formatMatchRow(match),
    stats,
  };
}

/**
 * Returns all persisted balls for a match where seq > sinceSeq, ordered ascending.
 */
export async function getBallsSince(matchId, sinceSeq = 0) {
  const matchCheck = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
  if (matchCheck.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }

  const res = await query(
    `SELECT id, match_id, seq, cycle_number, innings, over_number, ball_number,
            batter, bowler, runs_scored, extras, extra_type, total_runs,
            wicket, wicket_type, wicket_player, delivery_type, legal_delivery,
            commentary, commentary_source, created_at
     FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    [matchId, sinceSeq]
  );

  return res.rows.map((row) => ({
    ...row,
    id: Number(row.id),
    seq: Number(row.seq),
    cycle_number: Number(row.cycle_number),
    innings: Number(row.innings),
    over_number: Number(row.over_number),
    ball_number: Number(row.ball_number),
    runs_scored: Number(row.runs_scored),
    extras: Number(row.extras),
    total_runs: Number(row.total_runs),
    wicket: Boolean(row.wicket),
    legal_delivery: Boolean(row.legal_delivery),
  }));
}

/**
 * Atomically simulates & persists one delivery inside a PostgreSQL transaction.
 * Guarantees:
 * - Strictly increasing `seq` via row lock (`FOR UPDATE`) + UNIQUE(match_id, seq)
 * - Accurate cricket scoring (legal vs illegal balls, overs, extras, wickets)
 * - Prediction scoring on completed overs
 * - Safe innings transitions & always-live demo looping
 * - Ball is persisted BEFORE broadcast
 */
export async function simulateNextBall(matchId, customOutcome = null) {
  const txResult = await withTransaction(async (client) => {
    const lockRes = await client.query(
      'SELECT * FROM matches WHERE id = $1 FOR UPDATE',
      [matchId]
    );
    if (lockRes.rowCount === 0) {
      throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
    }

    let match = lockRes.rows[0];
    let cycleNumber = Number(match.cycle_number);
    let currentInnings = Number(match.current_innings);
    let totalRuns = Number(match.total_runs);
    let wickets = Number(match.wickets);
    let legalBalls = Number(match.legal_balls);
    let extrasTotal = Number(match.extras_total);
    let inn1Runs = Number(match.inning1_runs);
    let inn1Wickets = Number(match.inning1_wickets);
    let inn1LegalBalls = Number(match.inning1_legal_balls);
    let inn2Runs = Number(match.inning2_runs);
    let inn2Wickets = Number(match.inning2_wickets);
    let inn2LegalBalls = Number(match.inning2_legal_balls);
    let lastResultSummary = match.last_result_summary;
    const oversLimit = Number(match.overs_limit);
    const seq = Number(match.next_seq);

    // If demo match completed the previous cycle, roll seamlessly into a new cycle
    // while keeping `seq` strictly increasing forever.
    const inn2AlreadyDone =
      currentInnings === 2 &&
      (wickets >= 10 || legalBalls >= oversLimit * 6 || (inn1Runs > 0 && totalRuns > inn1Runs));

    if (inn2AlreadyDone) {
      if (!match.is_demo) {
        throw new AppError('This match has already completed.', 409, 'MATCH_COMPLETED');
      }
      cycleNumber += 1;
      currentInnings = 1;
      totalRuns = 0;
      wickets = 0;
      legalBalls = 0;
      extrasTotal = 0;
      inn1Runs = 0;
      inn1Wickets = 0;
      inn1LegalBalls = 0;
      inn2Runs = 0;
      inn2Wickets = 0;
      inn2LegalBalls = 0;
      const freshTeams = getInningsTeams(1);
      match.striker = freshTeams.batting.batters[0];
      match.non_striker = freshTeams.batting.batters[1];
      match.bowler = freshTeams.bowling.bowlers[0];
    }

    const { batting, bowling } = getInningsTeams(currentInnings);
    let striker = match.striker || batting.batters[0];
    let nonStriker = match.non_striker || batting.batters[1];
    const bowlerIndex = Math.floor(legalBalls / 6) % bowling.bowlers.length;
    let bowler = match.bowler || bowling.bowlers[bowlerIndex];

    const outcome = customOutcome || generateRealisticOutcome();
    const result = applyDeliveryToState(
      { totalRuns, wickets, legalBalls, extrasTotal },
      outcome
    );

    const draftBall = {
      match_id: matchId,
      seq,
      cycle_number: cycleNumber,
      innings: currentInnings,
      over_number: result.overNumber,
      ball_number: result.ballNumber,
      batter: striker,
      bowler,
      runs_scored: result.runsScored,
      extras: result.extras,
      extra_type: result.extraType,
      total_runs: result.totalRunsForBall,
      wicket: result.wicket,
      wicket_type: result.wicketType,
      wicket_player: result.wicket ? striker : null,
      delivery_type: result.deliveryType,
      legal_delivery: result.legalDelivery,
    };

    const initialCommentary = buildFallbackCommentary(draftBall);

    const insertRes = await client.query(
      `INSERT INTO balls (
         match_id, seq, cycle_number, innings, over_number, ball_number,
         batter, bowler, runs_scored, extras, extra_type, total_runs,
         wicket, wicket_type, wicket_player, delivery_type, legal_delivery,
         commentary, commentary_source
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'fallback')
       RETURNING *`,
      [
        draftBall.match_id,
        draftBall.seq,
        draftBall.cycle_number,
        draftBall.innings,
        draftBall.over_number,
        draftBall.ball_number,
        draftBall.batter,
        draftBall.bowler,
        draftBall.runs_scored,
        draftBall.extras,
        draftBall.extra_type,
        draftBall.total_runs,
        draftBall.wicket,
        draftBall.wicket_type,
        draftBall.wicket_player,
        draftBall.delivery_type,
        draftBall.legal_delivery,
        initialCommentary,
      ]
    );

    const persistedBall = insertRes.rows[0];

    // Advance innings counters
    totalRuns = result.nextState.totalRuns;
    wickets = result.nextState.wickets;
    legalBalls = result.nextState.legalBalls;
    extrasTotal = result.nextState.extrasTotal;

    if (currentInnings === 1) {
      inn1Runs = totalRuns;
      inn1Wickets = wickets;
      inn1LegalBalls = legalBalls;
    } else {
      inn2Runs = totalRuns;
      inn2Wickets = wickets;
      inn2LegalBalls = legalBalls;
    }

    // Rotate strike & replace dismissed batter
    if (result.wicket && wickets < 10) {
      const nextBatterIdx = Math.min(batting.batters.length - 1, wickets + 1);
      striker = batting.batters[nextBatterIdx];
    }
    if (result.swapForRuns) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // Score predictions when an over completes
    let predictionScoring = null;
    if (result.overCompleted) {
      predictionScoring = await scoreOverPredictions(client, {
        matchId,
        cycleNumber,
        innings: currentInnings,
        overNumber: result.overNumber,
      });
      // End-of-over strike swap & new bowler
      [striker, nonStriker] = [nonStriker, striker];
      const nextBowlerIdx = Math.floor(legalBalls / 6) % bowling.bowlers.length;
      bowler = bowling.bowlers[nextBowlerIdx];
    }

    // Check innings transition or match completion
    let nextStatus = 'live';
    const targetChased = currentInnings === 2 && totalRuns > inn1Runs;
    const inningsEnded = wickets >= 10 || legalBalls >= oversLimit * 6 || targetChased;

    if (inningsEnded) {
      await voidRemainingInningsPredictions(client, {
        matchId,
        cycleNumber,
        innings: currentInnings,
      });

      if (currentInnings === 1) {
        currentInnings = 2;
        totalRuns = 0;
        wickets = 0;
        legalBalls = 0;
        extrasTotal = 0;
        const inn2Teams = getInningsTeams(2);
        striker = inn2Teams.batting.batters[0];
        nonStriker = inn2Teams.batting.batters[1];
        bowler = inn2Teams.bowling.bowlers[0];
        lastResultSummary = `${batting.name} posted ${inn1Runs}/${inn1Wickets} (${formatOvers(inn1LegalBalls)}). Target: ${inn1Runs + 1}.`;
      } else {
        if (targetChased) {
          lastResultSummary = `${batting.name} won by ${10 - wickets} wickets (${inn2Runs}/${inn2Wickets} vs ${inn1Runs}/${inn1Wickets})!`;
        } else if (inn2Runs === inn1Runs) {
          lastResultSummary = `Match tied! Both teams finished on ${inn1Runs}.`;
        } else {
          lastResultSummary = `${bowling.name} won by ${inn1Runs - inn2Runs} runs!`;
        }
        nextStatus = match.is_demo ? 'live' : 'completed';
      }
    }

    const updatedMatchRes = await client.query(
      `UPDATE matches
       SET status = $1,
           cycle_number = $2,
           current_innings = $3,
           total_runs = $4,
           wickets = $5,
           legal_balls = $6,
           extras_total = $7,
           inning1_runs = $8,
           inning1_wickets = $9,
           inning1_legal_balls = $10,
           inning2_runs = $11,
           inning2_wickets = $12,
           inning2_legal_balls = $13,
           next_seq = $14,
           striker = $15,
           non_striker = $16,
           bowler = $17,
           last_result_summary = $18,
           updated_at = NOW()
       WHERE id = $19
       RETURNING *`,
      [
        nextStatus,
        cycleNumber,
        currentInnings,
        totalRuns,
        wickets,
        legalBalls,
        extrasTotal,
        inn1Runs,
        inn1Wickets,
        inn1LegalBalls,
        inn2Runs,
        inn2Wickets,
        inn2LegalBalls,
        seq + 1,
        striker,
        nonStriker,
        bowler,
        lastResultSummary,
        matchId,
      ]
    );

    return {
      ball: persistedBall,
      match: formatMatchRow(updatedMatchRes.rows[0]),
      predictionScoring,
      cycleCompleted: inningsEnded && currentInnings === 2,
    };
  });

  // AFTER commit: non-blocking real-time WebSocket broadcasts
  broadcastBall(matchId, txResult.ball);
  broadcastMatchEvent(matchId, {
    type: 'match_update',
    matchId,
    data: txResult.match,
  });

  if (txResult.predictionScoring && txResult.predictionScoring.scoredCount > 0) {
    broadcastMatchEvent(matchId, {
      type: 'prediction_scored',
      matchId,
      data: txResult.predictionScoring,
    });
  }

  // AFTER commit & broadcast: asynchronous AI commentary enrichment (never blocks!)
  if (isAiConfigured()) {
    scheduleCommentaryEnrichment(txResult.ball, (update) => {
      broadcastMatchEvent(matchId, {
        type: 'commentary_update',
        matchId,
        data: update,
      });
    });
  }

  return txResult;
}
