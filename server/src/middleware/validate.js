/**
 * server/src/middleware/validate.js
 * Validates req.body against a zod schema and replaces it with the parsed value.
 * Failures become 400 VALIDATION_ERROR with field-level details (EIR-API-3).
 */

const { HttpError } = require('../utils/httpError');

function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || null,
        message: issue.message,
      }));
      return next(new HttpError(400, 'VALIDATION_ERROR', 'Some fields need attention.', details));
    }
    req.body = result.data;
    return next();
  };
}

module.exports = { validateBody };
