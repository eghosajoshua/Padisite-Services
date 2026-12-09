/**
 * AppError + helpers (notFound, badRequest...) and asyncHandler for async Express handlers.
 */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (msg, code = 'BAD_REQUEST', d) => new AppError(400, code, msg, d);
export const unauthorized = (msg = 'Please sign in to continue.', code = 'UNAUTHENTICATED') => new AppError(401, code, msg);
export const forbidden = (msg = 'You do not have access to this.', code = 'FORBIDDEN') => new AppError(403, code, msg);
export const notFound = (msg = 'Not found.') => new AppError(404, 'NOT_FOUND', msg);
export const conflict = (msg, code = 'CONFLICT') => new AppError(409, code, msg);

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
