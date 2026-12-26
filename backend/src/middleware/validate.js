import { AppError } from '../utils/errors.js';

/**
 * Express middleware factory validating req.body, req.query, or req.params using Zod.
 */
export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        message: issue.message,
      }));
      return next(
        new AppError(issues[0]?.message || 'Invalid request payload.', 400, 'VALIDATION_ERROR', issues)
      );
    }
    req.validatedBody = result.data;
    return next();
  };
}

export function validateParams(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'params',
        message: issue.message,
      }));
      return next(
        new AppError(issues[0]?.message || 'Invalid route parameters.', 400, 'VALIDATION_ERROR', issues)
      );
    }
    req.validatedParams = result.data;
    return next();
  };
}
