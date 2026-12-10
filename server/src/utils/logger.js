/**
 * server/src/utils/logger.js
 * Structured JSON logging (SRS NFR-OBS-01). Pretty output in development, silent in tests.
 * Secrets, cookies and auth headers are redacted (NFR-PRV-03).
 */

const pino = require('pino');

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test' || Boolean(process.env.VITEST);
const isDevelopment = nodeEnv === 'development';

const logger = pino({
  level: process.env.LOG_LEVEL || (isTest ? 'silent' : 'info'),
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    censor: '[REDACTED]',
  },
  ...(isDevelopment
    ? {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss' },
        },
      }
    : {}),
});

module.exports = logger;
