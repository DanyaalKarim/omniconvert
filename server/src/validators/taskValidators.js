/**
 * server/src/validators/taskValidators.js
 * Schemas for task creation and history queries (SRS NFR-SEC-05, EIR-API-5).
 */

const { z } = require('zod');

const TASK_STATUSES = ['queued', 'processing', 'success', 'failed', 'cancelled', 'expired'];

const createTaskSchema = z.object({
  fileIds: z
    .array(z.uuid('Each file ID must be a valid ID.'), 'fileIds must be a list of file IDs.')
    .min(1, 'Add at least one file.')
    .max(200, 'Too many files.'),
  // Per-tool options; Merge PDF has none in the MVP. Passwords never belong here.
  // A list holds one value per file (e.g. rotations); the tool's config checks each value.
  options: z
    .record(
      z.string(),
      z.union([
        z.string().max(200),
        z.number(),
        z.boolean(),
        z.array(z.union([z.string().max(200), z.number()])).max(200),
      ])
    )
    .refine((value) => Object.keys(value).length <= 20, 'Too many options.')
    .refine((value) => !Object.hasOwn(value, 'password'), 'Passwords are not accepted here.')
    .default({}),
});

const historyQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  tool: z.string().max(50).optional(),
  status: z.enum(TASK_STATUSES).optional(),
});

module.exports = { createTaskSchema, historyQuerySchema, TASK_STATUSES };
