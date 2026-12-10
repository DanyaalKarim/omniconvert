/**
 * server/src/middleware/errorHandler.js
 * Centralized error handling.
 *
 * Contract (SRS FR-SYS-02, EIR-API-3 — CR-05):
 *   { "success": false, "error": { "code", "message", "details?" } }
 *
 * Security rules:
 *   - Stack traces are NEVER sent to the client.
 *   - 5xx details are logged server-side only; production clients get a generic message.
 *   - 4xx messages (and errors marked `expose`) are safe to return.
 */

const { HttpError } = require('../utils/httpError');
const logger = require('../utils/logger');

/** 404 for unmatched routes — keeps every response JSON. */
function notFound(req, _res, next) {
  next(new HttpError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.path}`));
}

/** Central error handler — Express requires the 4-argument signature. */
function errorHandler(err, req, res, _next) {
  const status = Number.isInteger(err.status) && err.status >= 400 ? err.status : 500;
  const isProduction = process.env.NODE_ENV === 'production';
  const log = req.log || logger;

  if (status >= 500) {
    log.error({ err }, 'request failed');
  } else {
    log.warn({ code: err.code, status }, err.message);
  }

  const exposeMessage = status < 500 || err.expose || !isProduction;
  const body = {
    success: false,
    error: {
      code: err.code || `HTTP_${status}`,
      message: exposeMessage ? err.message : 'Internal server error',
    },
  };
  if (status < 500 && err.details !== undefined) body.error.details = err.details;

  res.status(status).json(body);
}

module.exports = { notFound, errorHandler };
