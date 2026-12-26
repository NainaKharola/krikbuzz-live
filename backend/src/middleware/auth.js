import { verifyToken } from '../services/authService.js';
import { AppError } from '../utils/errors.js';

/**
 * Verifies the Bearer JWT from the Authorization header.
 * Populates `req.user` with { id, email, name, role }.
 */
export function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return next(new AppError('Authentication token required.', 401, 'AUTH_REQUIRED'));
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    return next(new AppError('Authentication token required.', 401, 'AUTH_REQUIRED'));
  }

  try {
    const payload = verifyToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
    return next();
  } catch (err) {
    const message =
      err.name === 'TokenExpiredError'
        ? 'Authentication token has expired.'
        : 'Invalid authentication token.';
    return next(new AppError(message, 401, 'INVALID_TOKEN'));
  }
}

/**
 * Restricts a route to admin accounts only. Must run after `authenticate`.
 */
export function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new AppError('Authentication token required.', 401, 'AUTH_REQUIRED'));
  }
  if (req.user.role !== 'admin') {
    return next(new AppError('Admin access required.', 403, 'FORBIDDEN'));
  }
  return next();
}
