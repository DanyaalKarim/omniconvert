/**
 * server/src/middleware/requestLogger.js
 * Per-request structured logs with a request ID (SRS NFR-OBS-01).
 * The ID is echoed in the X-Request-Id response header and will be passed on to workers.
 */

const { randomUUID } = require('crypto');
const pinoHttp = require('pino-http');
const logger = require('../utils/logger');

const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

module.exports = pinoHttp({
  logger,
  genReqId(req, res) {
    const incoming = req.headers['x-request-id'];
    const id =
      typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customLogLevel(_req, res, err) {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  serializers: {
    // Method + path only: no headers, no bodies, no file names (NFR-PRV-03).
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
