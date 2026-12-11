/**
 * worker/src/processors/workflows.js
 * T29 Workflows (SRS FR-T29-01…03): several tools run one after another as a single task, e.g.
 * Merge → Compress → Page numbers → PDF/A. Each step works on every PDF the step before it
 * produced (Merge, when used, is the first step and turns all files into one). Steps in the
 * middle must give PDFs; the last step may give anything (JPGs, Word, Markdown…).
 *
 * Which tools may be used, and in which position, is checked by the API before the task is
 * queued (server/src/config/workflows.js); the checks here guard the worker on its own.
 */

const fs = require('fs/promises');
const path = require('path');
const { ProcessingError } = require('../errors');
const { stamp } = require('../naming');
const { oneOrZip } = require('../zipOutputs');

/** @param {() => Record<string, Function>} processorsFor the worker's processor table */
function createWorkflowRunner(processorsFor) {
  return async function workflows({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    const steps = Array.isArray(options.steps) ? options.steps : [];
    if (steps.length === 0) throw new ProcessingError('WORKFLOW_EMPTY', 'Add at least one step.');
    const processors = processorsFor();
    let current = inputs;
    const notes = [];
    const engines = [];

    for (const [index, step] of steps.entries()) {
      const processor = processors[step.tool];
      if (!processor || step.tool === 'workflows') {
        throw new ProcessingError(
          'TOOL_NOT_AVAILABLE',
          `Step ${index + 1} uses a tool that is not available.`
        );
      }
      const last = index === steps.length - 1;
      const stepDir = path.join(workDir, `step-${index + 1}`);
      await fs.mkdir(stepDir);
      const report = (p) =>
        onProgress?.(10 + Math.round(((index + Math.min(1, p / 100)) / steps.length) * 75));

      // Merge takes every file at once; other tools work on one file at a time.
      const batches = step.tool === 'merge-pdf' ? [current] : current.map((file) => [file]);
      const produced = [];
      for (const [b, batch] of batches.entries()) {
        const batchDir = path.join(stepDir, String(b));
        await fs.mkdir(batchDir);
        const result = await processor({
          inputs: batch,
          options: step.options ?? {},
          workDir: batchDir,
          onProgress: report,
          signal,
          now,
        });
        const outputs = Array.isArray(result) ? result : result.outputs;
        if (result.engine) engines.push(result.engine);
        for (const note of result.fidelity?.notes ?? []) notes.push(`Step ${index + 1}: ${note}`);
        if (!last && outputs.some((output) => output.mimeType !== 'application/pdf')) {
          throw new ProcessingError(
            'WORKFLOW_STEP_INVALID',
            `Step ${index + 1} does not produce a PDF, so it can only be the last step.`
          );
        }
        produced.push(...outputs);
      }
      current = produced.map((output) => ({ ...output }));
    }

    return {
      engine: ['workflow', ...new Set(engines)].join(':').slice(0, 60),
      fidelity: notes.length ? { gate: 'report', notes } : null,
      outputs: await oneOrZip(current, {
        workDir,
        zipName: `omniconvert-workflow-${stamp(now)}.zip`,
      }),
    };
  };
}

module.exports = { createWorkflowRunner };
