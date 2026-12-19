/**
 * Phases 16–19 on the API side, without a database: option checks for the new tools (incl.
 * the "structured" settings drawn in the website's editors and workflow steps), HTML detection,
 * plan limits per tool.
 */
import { describe, it, expect } from 'vitest';
import { normalizeOptions } from '../src/services/taskService.js';
import { detectFromBytes } from '../src/utils/fileType.js';
import { TASK_TOOLS, UPLOAD_TOOLS } from '../src/config/tools.js';
import { PLAN_LIMITS } from '../src/config/plans.js';
import { MAX_STRUCTURED_BYTES, MAX_EDITS_BYTES } from '../src/config/structured.js';

const ok = (tool, options, files = 1) => normalizeOptions(tool, options, files).options;
function problems(tool, options, files = 1) {
  try {
    normalizeOptions(tool, options, files);
  } catch (err) {
    expect(err.code).toBe('VALIDATION_ERROR');
    return err.details;
  }
  throw new Error('expected a validation error');
}

describe('new tools are wired end to end', () => {
  it('has an upload rule and a queue for every task tool', () => {
    expect(Object.keys(TASK_TOOLS)).toHaveLength(32);
    for (const [slug, config] of Object.entries(TASK_TOOLS)) {
      expect(UPLOAD_TOOLS[slug], slug).toBeDefined();
      expect(['light', 'heavy', 'office'], slug).toContain(config.queue);
    }
  });

  it('takes one document for tools whose settings belong to that document', () => {
    for (const plan of ['guest', 'free', 'premium']) {
      const byTool = PLAN_LIMITS[plan].maxFilesPerTaskByTool;
      for (const slug of ['edit-pdf', 'redact-pdf', 'organize-pdf', 'crop-pdf', 'pdf-forms']) {
        expect(byTool[slug], `${plan} ${slug}`).toBe(1);
      }
      expect(byTool['compare-pdf']).toBe(2);
    }
  });
});

describe('structured options', () => {
  it('fills defaults in placed text and boxes', () => {
    // Sealed: edits can carry pictures, so they travel like passwords and are never stored.
    const { options, secrets } = normalizeOptions(
      'edit-pdf',
      {
        edits: [
          { type: 'text', page: 1, x: 0.1, y: 0.2, text: 'Hi', size: 12 },
          { type: 'rect', page: 2, x: 0, y: 0, w: 0.5, h: 0.1, fill: '#FFFFFF' },
        ],
      },
      1
    );
    expect(options).not.toHaveProperty('edits');
    const { edits } = secrets;
    expect(edits[0]).toMatchObject({ color: '#000000', font: 'sans', bold: false });
    expect(edits[1]).toMatchObject({ stroke: null, opacity: 1 });
  });

  it('accepts changed text, pictures and pen lines in Edit PDF, within limits', () => {
    const at = { page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 };
    const image = `data:image/png;base64,${'A'.repeat(190_000)}`;
    const replace = { ...at, type: 'replace', baseline: 0.15, text: '', size: 11.04 };
    const draw = {
      type: 'draw',
      page: 1,
      points: [
        [0, 0],
        [1, 1],
      ],
    };
    const { secrets } = normalizeOptions(
      'edit-pdf',
      { edits: [replace, draw, { ...at, type: 'image', image }, { ...at, type: 'image', image }] },
      1
    );
    expect(secrets.edits[0]).toMatchObject({ background: '#ffffff', color: '#000000' });
    expect(secrets.edits[1].width).toBe(2);

    const svg = 'data:image/svg+xml;base64,AAAA';
    expect(
      problems('edit-pdf', { edits: [{ ...at, type: 'image', image: svg }] })[0].message
    ).toMatch(/JPG or PNG/);
    const many = Array.from({ length: Math.ceil(MAX_EDITS_BYTES / 190_000) }, () => ({
      ...at,
      type: 'image',
      image,
    }));
    expect(problems('edit-pdf', { edits: many })[0].message).toMatch(/too large/);
  });

  it('refuses boxes that leave the page, unknown fields and empty edit lists', () => {
    expect(
      problems('redact-pdf', { regions: [{ page: 1, x: 0.8, y: 0, w: 0.5, h: 0.1 }] })[0].message
    ).toMatch(/inside the page/);
    expect(
      problems('edit-pdf', {
        edits: [{ type: 'text', page: 1, x: 0, y: 0, text: 'a', size: 12, script: 'x' }],
      })
    ).toHaveLength(1);
    expect(problems('edit-pdf', { edits: [] })[0].message).toBe('Add at least one change.');
    expect(problems('edit-pdf', {})[0]).toEqual({
      field: 'options.edits',
      message: 'Changes is required.',
    });
  });

  it('refuses settings over the size cap', () => {
    const huge = { fields: { notes: 'x'.repeat(4000) } };
    for (let i = 0; i < Math.ceil(MAX_STRUCTURED_BYTES / 4000) + 1; i += 1)
      huge.fields[`f${i}`] = 'x'.repeat(4000);
    expect(problems('pdf-forms', huge)[0].message).toMatch(/too large|Too many/);
  });

  it('needs areas or words for Redact, and keeps the spaces in search words', () => {
    expect(problems('redact-pdf', {})[0].message).toBe(
      'Mark at least one area or enter a word to find.'
    );
    expect(problems('redact-pdf', { regions: [] })[0].message).toMatch(/Mark at least one area/);
    expect(ok('redact-pdf', { terms: '  Jane  Doe, 4111 ' }).terms).toBe('Jane  Doe, 4111');
  });

  it('checks the crop area is big enough and the page order is sane', () => {
    expect(problems('crop-pdf', { area: { x: 0, y: 0, w: 0.01, h: 0.5 } })[0].message).toMatch(
      /too small/
    );
    expect(ok('organize-pdf', { pages: [{ source: 2 }, { source: 1, rotate: 90 }] }).pages).toEqual(
      [
        { source: 2, rotate: 0 },
        { source: 1, rotate: 90 },
      ]
    );
    expect(problems('organize-pdf', { pages: [{ source: 1, rotate: 45 }] })).toHaveLength(1);
  });
});

describe('workflow steps (T29)', () => {
  it('checks each step as its own tool and fills its defaults', () => {
    const { steps } = ok(
      'workflows',
      {
        steps: [
          { tool: 'merge-pdf' },
          { tool: 'compress-pdf', options: { level: 'extreme' } },
          { tool: 'pdf-to-word' },
        ],
      },
      3
    );
    expect(steps).toEqual([
      { tool: 'merge-pdf', options: {} },
      { tool: 'compress-pdf', options: { level: 'extreme' } },
      { tool: 'pdf-to-word', options: { mode: 'editable' } },
    ]);
  });

  it('explains position, option and tool problems per step', () => {
    const details = problems('workflows', {
      steps: [
        { tool: 'pdf-to-jpg' },
        { tool: 'compress-pdf', options: { level: 'huge' } },
        { tool: 'protect-pdf' },
      ],
    });
    expect(details.map((d) => d.field)).toEqual([
      'options.steps.0',
      'options.steps.1.level',
      'options.steps.2',
    ]);
    expect(details[0].message).toMatch(/must be the last step/);
    expect(details[2].message).toMatch(/cannot be used in a workflow/);
  });

  it('needs 2 files to start with Merge, and Merge only first', () => {
    expect(problems('workflows', { steps: [{ tool: 'merge-pdf' }] }, 1)[0].message).toMatch(
      /at least 2 PDFs/
    );
    expect(
      problems('workflows', { steps: [{ tool: 'compress-pdf' }, { tool: 'merge-pdf' }] }, 2)[0]
        .message
    ).toMatch(/only be the first step/);
  });

  it('refuses more than 8 steps', () => {
    const steps = Array.from({ length: 9 }, () => ({ tool: 'compress-pdf' }));
    expect(problems('workflows', { steps })[0].message).toMatch(/at most 8 steps/);
  });
});

describe('other new options', () => {
  it('needs watermark text, and checks page-number start', () => {
    expect(problems('watermark-pdf', {})[0].field).toBe('options.text');
    expect(problems('page-numbers', { start: 'abc' })[0].field).toBe('options.start');
    expect(ok('page-numbers', { start: '5' }).start).toBe('5');
  });

  it('offers only the PDF/A levels Gotenberg makes', () => {
    expect(ok('pdf-to-pdfa', {}).conformance).toBe('2b');
    expect(problems('pdf-to-pdfa', { conformance: '4' })).toHaveLength(1);
  });
});

describe('HTML uploads (T15) are recognised by content', () => {
  const html = (value) => detectFromBytes(Buffer.from(value), Buffer.alloc(0));
  it.each([
    ['<!DOCTYPE html><html><body>Hi</body></html>', 'html'],
    ['\uFEFF  <!-- generated -->\n<html lang="en">', 'html'],
    ['<head><title>x</title></head>', 'html'],
    ['hello <html>', null],
    ['<script>alert(1)</script>', null],
  ])('%j → %s', (value, expected) => expect(html(value)).toBe(expected));

  it('never treats binary data as HTML', () => {
    expect(
      detectFromBytes(
        Buffer.concat([Buffer.from('<html>'), Buffer.from([0, 1, 2])]),
        Buffer.alloc(0)
      )
    ).toBeNull();
  });
});
