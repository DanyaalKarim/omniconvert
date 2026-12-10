/**
 * server/src/controllers/toolController.js
 * The tool catalogue (SRS FR-SYS-06): every tool with its release status, the plan it needs,
 * what it accepts and the limits that apply to the caller.
 */

const { CATALOGUE, CATEGORIES, planAllows } = require('../config/catalogue');
const { TASK_TOOLS, UPLOAD_TOOLS, FILE_TYPES } = require('../config/tools');
const { limitsFor } = require('../config/plans');
const { HttpError } = require('../utils/httpError');
const { sendSuccess } = require('../utils/respond');

/** What the website needs to draw one option (choice, text or secret). */
function describeOption(key, spec) {
  const base = { key, type: spec.type, label: spec.label };
  if (spec.type === 'choice') return { ...base, values: spec.values, default: spec.default };
  if (spec.type === 'text') {
    return {
      ...base,
      pattern: spec.pattern.source,
      maxLength: spec.maxLength,
      hint: spec.hint,
      required: spec.required,
      requiredWhen: spec.requiredWhen,
    };
  }
  return {
    ...base,
    minLength: spec.minLength,
    maxLength: spec.maxLength,
    required: spec.required,
  };
}

function describeTool(entry, tier) {
  const task = TASK_TOOLS[entry.slug];
  const available = Boolean(task);
  const limits = limitsFor(tier);
  return {
    id: entry.id,
    slug: entry.slug,
    name: entry.name,
    summary: entry.summary,
    category: entry.category,
    release: entry.release,
    priority: entry.priority,
    minPlan: entry.minPlan,
    status: available ? 'available' : 'coming_soon',
    canUse: available && planAllows(entry.minPlan, tier),
    accepts: available
      ? UPLOAD_TOOLS[entry.slug].accepts.map((key) => ({
          type: key,
          label: FILE_TYPES[key].label,
          mimeType: FILE_TYPES[key].mimeType,
          extensions: FILE_TYPES[key].extensions,
        }))
      : [],
    fileOptions: available
      ? Object.entries(task.fileOptions ?? {}).map(([key, spec]) => ({
          key,
          label: spec.label,
          values: spec.values,
          default: spec.default,
        }))
      : [],
    options: available
      ? Object.entries(task.options).map(([key, spec]) => describeOption(key, spec))
      : [],
    requireChange: available && task.requireChange ? { ...task.requireChange } : null,
    limits: available
      ? {
          minFiles: task.minFiles,
          maxFiles: limits.maxFilesPerTaskByTool[entry.slug] ?? limits.maxFilesPerTask,
          maxFileBytes: limits.maxFileBytes,
          maxTaskBytes: limits.maxTaskBytes,
        }
      : null,
  };
}

const tierOf = (req) => (req.user ? req.user.plan : 'guest');

function list(req, res) {
  const tier = tierOf(req);
  res.set('Cache-Control', 'private, max-age=300');
  sendSuccess(res, {
    plan: tier,
    categories: CATEGORIES,
    tools: CATALOGUE.map((entry) => describeTool(entry, tier)),
  });
}

function show(req, res) {
  const entry = CATALOGUE.find((tool) => tool.slug === req.params.slug);
  if (!entry) throw new HttpError(404, 'TOOL_NOT_FOUND', 'Tool not found.');
  res.set('Cache-Control', 'private, max-age=300');
  sendSuccess(res, { plan: tierOf(req), tool: describeTool(entry, tierOf(req)) });
}

module.exports = { list, show, describeTool };
