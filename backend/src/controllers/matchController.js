import {
  listMatches,
  getMatchDetails,
  getBallsSince,
  simulateNextBall,
} from '../services/matchService.js';
import { AppError } from '../utils/errors.js';

export async function getMatches(_req, res, next) {
  try {
    const matches = await listMatches();
    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
}

export async function getMatchById(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const match = await getMatchDetails(id);
    res.status(200).json({ match });
  } catch (err) {
    next(err);
  }
}

export async function getMatchBalls(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const sinceRaw = req.query.since ?? '0';
    if (!/^\d+$/.test(String(sinceRaw))) {
      return next(
        new AppError('Query parameter "since" must be a non-negative integer.', 400, 'INVALID_SINCE')
      );
    }
    const sinceSeq = Number.parseInt(String(sinceRaw), 10);
    const balls = await getBallsSince(id, sinceSeq);
    res.status(200).json({ balls });
  } catch (err) {
    next(err);
  }
}

export async function simulateMatchBall(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const outcome = req.validatedBody && Object.keys(req.validatedBody).length > 0
      ? req.validatedBody
      : null;
    const result = await simulateNextBall(id, outcome);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}
