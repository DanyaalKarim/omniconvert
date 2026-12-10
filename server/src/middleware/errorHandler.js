/**
 * server/src/middleware/errorHandler.js
 * Centralized error handling (Phase 4, Step 6).
 *
 * Contract (ARCHITECTURE.md §5.4):
 *   { "success": false, "error": { "code", "message" } }
 *
 * Security rules:
 *   - Stack traces are NEVER sent to the client.
 *   - Unexpected 5xx errors are logged server-side in full, but the client
 *     only ever sees a generic message in production.
 *   - Only errors explicitly marked `expose` (or 4xx client errors) leak
 *     their message to the response in any environment.
 */

/** 404 for unmatched routes — keeps every response JSON, even outside /api. */
function notFound(req, res, next) {
  const err = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  err.status = 404;
  err.expose = true; // safe to show: echoes only the requested path
  next(err);
}

/** Central error handler — must keep the 4-arg signature. */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status = Number.isInteger(err.status) ? err.status : 500;
  const isProduction = process.env.NODE_ENV === 'production';

  // Full detail goes to the server log only (never to the client).
  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} ->`, err.stack || err.message);
  } else {
    console.warn(`[warn]  ${req.method} ${req.originalUrl} -> ${err.message}`);
  }

  const clientMessage =
    status < 500 || err.expose || !isProduction
      ? err.message
      : 'Internal server error';

  res.status(status).json({
    success: false,
    error: {
      code: err.code || `HTTP_${status}`,
      message: clientMessage,
    },
  });
}

module.exports = { notFound, errorHandler };
