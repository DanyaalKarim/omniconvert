/**
 * server/src/utils/httpError.js
 * Error type that maps to the SRS error envelope:
 *   { success: false, error: { code, message, details? } }   (FR-SYS-02, EIR-API-3)
 */

class HttpError extends Error {
  /**
   * @param {number} status   HTTP status code
   * @param {string} code     Stable machine code, e.g. 'VALIDATION_ERROR'
   * @param {string} message  Human-readable, safe to show to users
   * @param {object} [details] Optional field- or file-level problems
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }
}

module.exports = { HttpError };
