import { Router } from 'express';
import { z } from 'zod';
import {
  getMatches,
  getMatchById,
  getMatchBalls,
  simulateMatchBall,
} from '../controllers/matchController.js';
import {
  createPrediction,
  getMatchLeaderboard,
  getMyPredictions,
} from '../controllers/predictionController.js';
import { listChatMessages, createChatMessage } from '../controllers/chatController.js';
import { askMatch } from '../controllers/askController.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';

const router = Router();

const matchIdParamSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Invalid match ID format.'),
});

const predictionBodySchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(49),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message text cannot be empty.')
    .max(400, 'Message text must be 400 characters or fewer.'),
});

const askBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Question must be at least 2 characters long.')
    .max(300, 'Question must be 300 characters or fewer.'),
});

const simulateBodySchema = z
  .object({
    runsScored: z.number().int().min(0).max(6).optional(),
    extras: z.number().int().min(0).max(6).optional(),
    extraType: z
      .enum(['none', 'wide', 'noball', 'bye', 'legbye', 'noball+bye', 'noball+legbye'])
      .optional(),
    wicket: z.boolean().optional(),
    wicketType: z.string().max(32).optional(),
  })
  .optional()
  .default({});

router.get('/', getMatches);
router.get('/:id', validateParams(matchIdParamSchema), getMatchById);
router.get('/:id/balls', validateParams(matchIdParamSchema), getMatchBalls);

// Predictions & leaderboard
router.post(
  '/:id/predictions',
  authenticate,
  validateParams(matchIdParamSchema),
  validateBody(predictionBodySchema),
  createPrediction
);
router.get(
  '/:id/predictions/me',
  authenticate,
  validateParams(matchIdParamSchema),
  getMyPredictions
);
router.get(
  '/:id/leaderboard',
  validateParams(matchIdParamSchema),
  getMatchLeaderboard
);

// Fan chat
router.get('/:id/chat', validateParams(matchIdParamSchema), listChatMessages);
router.post(
  '/:id/chat',
  authenticate,
  validateParams(matchIdParamSchema),
  validateBody(chatBodySchema),
  createChatMessage
);

// Grounded Ask the Match
router.post(
  '/:id/ask',
  validateParams(matchIdParamSchema),
  validateBody(askBodySchema),
  askMatch
);

// Admin-only manual simulation trigger
router.post(
  '/:id/simulate',
  authenticate,
  requireAdmin,
  validateParams(matchIdParamSchema),
  validateBody(simulateBodySchema),
  simulateMatchBall
);

export default router;
