import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(`Route ${req.method} ${req.originalUrl} not found.`, 404, 'ROUTE_NOT_FOUND'));
}

/**
 * Global error handler enforcing a consistent JSON error envelope across all endpoints:
 * { error: { code, message, details? } }
 */
export function errorHandler(err, _req, res, _next) {
  // Handle malformed JSON request bodies cleanly
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON in request body.',
      },
    });
  }

  const statusCode = err.isOperational ? err.statusCode : 500;
  const code = err.isOperational ? err.code : 'INTERNAL_ERROR';
  const message =
    err.isOperational || !env.isProd ? err.message : 'An unexpected server error occurred.';

  if (statusCode >= 500) {
    logger.error('Unhandled API error', {
      code,
      message: err.message,
      stack: env.isProd ? undefined : err.stack,
    });
  }

  const payload = { error: { code, message } };
  if (err.details !== undefined) {
    payload.error.details = err.details;
  }

  return res.status(statusCode).json(payload);
}
