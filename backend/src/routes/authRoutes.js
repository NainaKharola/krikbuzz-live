import { Router } from 'express';
import { z } from 'zod';
import { signup, login, getMe } from '../controllers/authController.js';
import { validateBody } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimiter.js';

const router = Router();

const signupSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.').max(255),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters long.')
    .max(128, 'Password is too long.'),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters long.')
    .max(100, 'Name must be 100 characters or fewer.'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.').max(255),
  password: z.string().min(1, 'Password is required.').max(128),
});

router.post('/signup', authRateLimiter, validateBody(signupSchema), signup);
router.post('/login', authRateLimiter, validateBody(loginSchema), login);
router.get('/me', authenticate, getMe);

export default router;
