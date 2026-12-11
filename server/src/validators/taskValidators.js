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
  // Per-tool options, checked in detail against the tool's config (taskService). A password
  // (Protect/Unlock) is accepted only where the tool declares one: it is moved into the sealed
  // queue job and never stored (the history table refuses it as well).
  // A list holds one value per file (e.g. rotations); the tool's config checks each value.
  // Settings made in the website's editors (areas, placed text, page order, form answers,
  // workflow steps) are lists or objects: their exact shape is checked by config/structured.js.
  options: z
    .record(
      z.string().max(40),
      z.union([
        z.string().max(2000),
        z.number(),
        z.boolean(),
        z.array(z.unknown()).max(10000),
        z.record(z.string(), z.unknown()),
      ])
    )
    .refine((value) => Object.keys(value).length <= 20, 'Too many options.')
    .default({}),
});

const historyQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  tool: z.string().max(50).optional(),
  status: z.enum(TASK_STATUSES).optional(),
});

module.exports = { createTaskSchema, historyQuerySchema, TASK_STATUSES };
