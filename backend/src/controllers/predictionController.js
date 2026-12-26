import {
  submitPrediction,
  getLeaderboard,
  getUserPredictions,
} from '../services/predictionService.js';

export async function createPrediction(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const { innings, over, bucket } = req.validatedBody;
    const prediction = await submitPrediction({
      matchId: id,
      userId: req.user.id,
      innings,
      over,
      bucket,
    });
    res.status(201).json({ prediction });
  } catch (err) {
    next(err);
  }
}

export async function getMatchLeaderboard(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const leaderboard = await getLeaderboard(id);
    res.status(200).json({ leaderboard });
  } catch (err) {
    next(err);
  }
}

export async function getMyPredictions(req, res, next) {
  try {
    const { id } = req.validatedParams;
    const predictions = await getUserPredictions(id, req.user.id);
    res.status(200).json({ predictions });
  } catch (err) {
    next(err);
  }
}
