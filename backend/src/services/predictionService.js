import { query, withTransaction } from '../config/db.js';
import { AppError } from '../utils/errors.js';
import {
  VALID_BUCKETS,
  getRunsBucket,
  calculatePredictionPoints,
} from './scoringEngine.js';

/**
 * Checks whether a prediction for (innings, over) is still open or already locked.
 * Rule: A prediction locks the moment that over starts (legal_balls >= over * 6)
 * or if the match has moved past that innings.
 */
export function isOverLockedForPrediction(matchRow, innings, over) {
  if (matchRow.status !== 'live') return { locked: true, reason: 'Match is not currently live.' };
  if (innings < matchRow.current_innings) {
    return { locked: true, reason: `Innings ${innings} has already ended.` };
  }
  if (over >= matchRow.overs_limit) {
    return { locked: true, reason: `Over ${over} exceeds match overs limit (${matchRow.overs_limit}).` };
  }
  if (innings === matchRow.current_innings) {
    const currentOver = Math.floor(matchRow.legal_balls / 6);
    if (over <= currentOver && matchRow.legal_balls >= over * 6) {
      return {
        locked: true,
        reason: `Over ${over + 1} has already started and predictions for it are locked.`,
      };
    }
  }
  return { locked: false, reason: null };
}

/**
 * Creates a fan prediction for an upcoming over.
 * Enforces: valid bucket, match existence, lock check, and DB unique constraint.
 */
export async function submitPrediction({ matchId, userId, innings, over, bucket }) {
  if (!VALID_BUCKETS.includes(bucket)) {
    throw new AppError(
      `Invalid bucket '${bucket}'. Allowed buckets: ${VALID_BUCKETS.join(', ')}.`,
      400,
      'INVALID_BUCKET'
    );
  }

  try {
    return await withTransaction(async (client) => {
      // Lock the match row (FOR SHARE) so a prediction cannot race past an over-start commit.
      const matchRes = await client.query(
        'SELECT * FROM matches WHERE id = $1 FOR SHARE',
        [matchId]
      );
      if (matchRes.rowCount === 0) {
        throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
      }
      const match = matchRes.rows[0];

      const lockState = isOverLockedForPrediction(match, innings, over);
      if (lockState.locked) {
        throw new AppError(lockState.reason, 409, 'PREDICTION_LOCKED');
      }

      const insertRes = await client.query(
        `INSERT INTO predictions (match_id, user_id, cycle_number, innings, over_number, bucket, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')
         RETURNING id, match_id, user_id, cycle_number, innings, over_number, bucket,
                   status, actual_runs, actual_bucket, points_awarded, created_at, scored_at`,
        [matchId, userId, match.cycle_number, innings, over, bucket]
      );
      return insertRes.rows[0];
    });
  } catch (err) {
    // PostgreSQL unique violation (uq_predictions_user_over)
    if (err.code === '23505') {
      throw new AppError(
        `You have already submitted a prediction for innings ${innings}, over ${over + 1}.`,
        409,
        'DUPLICATE_PREDICTION'
      );
    }
    throw err;
  }
}

/**
 * Scores all pending predictions for a completed over inside the caller's DB transaction.
 * Exact bucket => 10 pts | Adjacent bucket => 3 pts | Other => 0 pts
 */
export async function scoreOverPredictions(client, { matchId, cycleNumber, innings, overNumber }) {
  const sumRes = await client.query(
    `SELECT COALESCE(SUM(total_runs), 0)::INT AS over_runs
     FROM balls
     WHERE match_id = $1
       AND cycle_number = $2
       AND innings = $3
       AND over_number = $4`,
    [matchId, cycleNumber, innings, overNumber]
  );

  const actualRuns = Number(sumRes.rows[0].over_runs);
  const actualBucket = getRunsBucket(actualRuns);

  const pendingRes = await client.query(
    `SELECT id, user_id, bucket
     FROM predictions
     WHERE match_id = $1
       AND cycle_number = $2
       AND innings = $3
       AND over_number = $4
       AND status = 'pending'
     FOR UPDATE`,
    [matchId, cycleNumber, innings, overNumber]
  );

  const scoredResults = [];
  for (const pred of pendingRes.rows) {
    const points = calculatePredictionPoints(pred.bucket, actualBucket);
    await client.query(
      `UPDATE predictions
       SET status = 'scored',
           actual_runs = $1,
           actual_bucket = $2,
           points_awarded = $3,
           scored_at = NOW()
       WHERE id = $4`,
      [actualRuns, actualBucket, points, pred.id]
    );
    scoredResults.push({
      id: Number(pred.id),
      user_id: pred.user_id,
      predicted_bucket: pred.bucket,
      actual_runs: actualRuns,
      actual_bucket: actualBucket,
      points_awarded: points,
    });
  }

  return { actualRuns, actualBucket, scoredCount: scoredResults.length, scoredResults };
}

/**
 * Voids any pending predictions for unplayed/incomplete overs when an innings ends early (all out)
 * or finishes transitioning, so leaderboard integrity stays clean.
 */
export async function voidRemainingInningsPredictions(client, { matchId, cycleNumber, innings }) {
  const res = await client.query(
    `UPDATE predictions
     SET status = 'void',
         points_awarded = 0,
         scored_at = NOW()
     WHERE match_id = $1
       AND cycle_number = $2
       AND innings = $3
       AND status = 'pending'`,
    [matchId, cycleNumber, innings]
  );
  return res.rowCount;
}

/**
 * Returns the persisted leaderboard for a match (aggregated across all scored predictions).
 */
export async function getLeaderboard(matchId) {
  const matchCheck = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
  if (matchCheck.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }

  const res = await query(
    `SELECT
       u.id AS user_id,
       u.name,
       COALESCE(SUM(p.points_awarded), 0)::INT AS total_points,
       COUNT(p.id) FILTER (WHERE p.status = 'scored')::INT AS predictions_scored,
       COUNT(p.id) FILTER (WHERE p.points_awarded = 10)::INT AS exact_hits,
       COUNT(p.id) FILTER (WHERE p.points_awarded = 3)::INT AS adjacent_hits
     FROM predictions p
     INNER JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1 AND p.status = 'scored'
     GROUP BY u.id, u.name
     ORDER BY total_points DESC, exact_hits DESC, u.name ASC
     LIMIT 50`,
    [matchId]
  );

  return res.rows.map((row, idx) => ({
    rank: idx + 1,
    user_id: row.user_id,
    name: row.name,
    total_points: Number(row.total_points),
    predictions_scored: Number(row.predictions_scored),
    exact_hits: Number(row.exact_hits),
    adjacent_hits: Number(row.adjacent_hits),
  }));
}

/**
 * Fetches the authenticated user's predictions for the current match cycle.
 */
export async function getUserPredictions(matchId, userId) {
  const matchRes = await query('SELECT cycle_number FROM matches WHERE id = $1', [matchId]);
  if (matchRes.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }
  const cycleNumber = matchRes.rows[0].cycle_number;

  const res = await query(
    `SELECT id, match_id, cycle_number, innings, over_number, bucket,
            status, actual_runs, actual_bucket, points_awarded, created_at, scored_at
     FROM predictions
     WHERE match_id = $1 AND user_id = $2 AND cycle_number = $3
     ORDER BY innings DESC, over_number DESC`,
    [matchId, userId, cycleNumber]
  );
  return res.rows;
}
