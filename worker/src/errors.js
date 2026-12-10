/**
 * worker/src/errors.js
 * A processing failure the user can act on (SRS FR-CORE-23): a stable code and a
 * plain-language message, stored on the task and shown on the result page.
 */

class ProcessingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProcessingError';
    this.code = code;
  }
}

module.exports = { ProcessingError };
