/**
 * 404 and central error handler: turns validation, app, upload and SQLite errors into consistent
 * JSON.
 */
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { isProd } from '../config/env.js';

const SQLITE_CONSTRAINT = 19;
const SQLITE_DUPLICATE = new Set([1555, 2067]); // PRIMARYKEY, UNIQUE

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // Part of the response is already on the wire (e.g. a download): let Express close the connection.
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Please check the highlighted fields.',
      fields: Object.fromEntries(err.issues.map((i) => [i.path.join('.') || '_', i.message])) } });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err.name === 'MulterError') {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({ error: { code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR', message: tooBig ? 'That file is larger than the allowed size.' : 'Upload failed. Check the file and try again.' } });
  }
  // node:sqlite puts the SQLite result code in errcode; the low byte is the primary code.
  if (err.code === 'ERR_SQLITE_ERROR' && (err.errcode & 0xff) === SQLITE_CONSTRAINT) {
    const unique = SQLITE_DUPLICATE.has(err.errcode);
    // A duplicate is ordinary user input; any other constraint may be a code bug, so keep a trace.
    if (!unique) console.warn(`[constraint] ${req.method} ${req.path}: ${err.message}`);
    return res.status(409).json({ error: { code: unique ? 'ALREADY_EXISTS' : 'CONSTRAINT', message: unique ? 'That value is already in use.' : 'This change conflicts with related data.' } });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Invalid JSON body.' } });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request body too large.' } });
  // A path that cannot be percent-decoded, or a body Express refuses to read, is the caller's mistake.
  if (err instanceof URIError || (err.type && err.status >= 400 && err.status < 500)) {
    return res.status(err.status || 400).json({ error: { code: 'BAD_REQUEST', message: 'The request could not be read.' } });
  }
  console.error(err);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: isProd ? 'Something went wrong. Please try again.' : (err.message || 'Something went wrong. Please try again.'),
    },
  });
}
