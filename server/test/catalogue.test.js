/**
 * Phase 5 — tool catalogue (SRS FR-SYS-06) and plan access for tools.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { CATALOGUE, planAllows } from '../src/config/catalogue.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';

const config = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
};

describe('catalogue data', () => {
  it('lists all 32 SRS tools once, in order T01…T32', () => {
    expect(CATALOGUE).toHaveLength(32);
    expect(CATALOGUE.map((tool) => tool.id)).toEqual(
      Array.from({ length: 32 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`)
    );
    expect(new Set(CATALOGUE.map((tool) => tool.slug)).size).toBe(32);
  });

  it('ranks plans guest < free < premium, and never offers a tool with no plan', () => {
    expect(planAllows('guest', 'guest')).toBe(true);
    expect(planAllows('free', 'guest')).toBe(false);
    expect(planAllows('free', 'premium')).toBe(true);
    expect(planAllows('premium', 'free')).toBe(false);
    expect(planAllows(null, 'premium')).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)('GET /api/v1/tools', () => {
  let database;
  let app;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = createApp({
      config,
      db: database.pool,
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
  }, 120000);
  afterAll(() => database?.destroy());

  it('returns the catalogue with what a guest can use today', async () => {
    const res = await request(app).get('/api/v1/tools');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, max-age=300');
    expect(res.body).toMatchObject({ success: true, plan: 'guest' });
    expect(res.body.categories.map((c) => c.key)).toContain('convert-to-pdf');
    expect(res.body.tools).toHaveLength(32);

    const available = res.body.tools.filter((tool) => tool.status === 'available');
    expect(available.map((tool) => tool.slug).sort()).toEqual(
      [
        'merge-pdf',
        'image-to-pdf',
        'word-to-pdf',
        'excel-to-pdf',
        'powerpoint-to-pdf',
        'split-pdf',
        'compress-pdf',
        'pdf-to-jpg',
        'rotate-pdf',
        'protect-pdf',
        'unlock-pdf',
        // v1, Phase 19
        'organize-pdf',
        'page-numbers',
        'watermark-pdf',
        'html-to-pdf',
        'repair-pdf',
        'crop-pdf',
        // v2, Phases 16–18
        'pdf-to-word',
        'pdf-to-powerpoint',
        'pdf-to-excel',
        'ocr-pdf',
        'pdf-to-pdfa',
        'edit-pdf',
        'compare-pdf',
        'redact-pdf',
        'pdf-forms',
        'scan-to-pdf',
        'pdf-to-markdown',
        'workflows',
        // formerly Future (T30–T32)
        'sign-pdf',
        'ai-summarizer',
        'translate-pdf',
      ].sort()
    );
    // Tools for accounts (free) and Premium are listed, but a guest cannot use them.
    const needsPlan = available.filter((tool) => !tool.canUse).map((tool) => tool.slug);
    expect(needsPlan.sort()).toEqual(
      [
        'html-to-pdf',
        'edit-pdf',
        'pdf-forms',
        'ocr-pdf',
        'pdf-to-pdfa',
        'compare-pdf',
        'redact-pdf',
        'workflows',
        'sign-pdf',
        'ai-summarizer',
        'translate-pdf',
      ].sort()
    );

    const word = res.body.tools.find((tool) => tool.slug === 'word-to-pdf');
    expect(word).toMatchObject({
      id: 'T12',
      release: 'MVP',
      minPlan: 'guest',
      limits: { minFiles: 1, maxFiles: 1, maxFileBytes: 25 * 1024 * 1024 },
    });
    expect(word.accepts.map((type) => type.type)).toEqual(['docx', 'doc', 'odt', 'rtf']);

    const image = res.body.tools.find((tool) => tool.slug === 'image-to-pdf');
    expect(image.limits.maxFiles).toBe(30);
    expect(image.options).toEqual([
      {
        key: 'pageSize',
        type: 'choice',
        label: 'Page size',
        values: ['a4', 'letter', 'fit'],
        default: 'a4',
      },
      {
        key: 'orientation',
        type: 'choice',
        label: 'Orientation',
        values: ['portrait', 'landscape'],
        default: 'portrait',
      },
      {
        key: 'margin',
        type: 'choice',
        label: 'Margin',
        values: ['none', 'small', 'large'],
        default: 'none',
      },
    ]);

    const split = res.body.tools.find((tool) => tool.slug === 'split-pdf');
    expect(split.limits.maxFiles).toBe(1);
    expect(split.options.find((option) => option.key === 'ranges')).toMatchObject({
      type: 'text',
      required: false,
      requiredWhen: { option: 'mode', value: 'ranges' },
    });

    const protect = res.body.tools.find((tool) => tool.slug === 'protect-pdf');
    expect(protect.options).toEqual([
      {
        key: 'password',
        type: 'secret',
        label: 'Password',
        minLength: 4,
        maxLength: 128,
        required: true,
      },
    ]);

    const rotate = res.body.tools.find((tool) => tool.slug === 'rotate-pdf');
    expect(rotate.requireChange).toMatchObject({ option: 'rotations' });

    const excel = res.body.tools.find((tool) => tool.slug === 'excel-to-pdf');
    expect(excel.accepts.map((type) => type.type)).toEqual(['xlsx', 'xls', 'ods']);

    const redact = res.body.tools.find((tool) => tool.slug === 'redact-pdf');
    expect(redact.options[0]).toEqual({
      key: 'regions',
      type: 'structured',
      label: 'Areas to remove',
      editor: 'redact',
      required: false,
    });
    expect(redact.requireAny.options).toEqual(['regions', 'terms']);

    const workflows = res.body.tools.find((tool) => tool.slug === 'workflows');
    expect(workflows.workflowSteps.find((step) => step.slug === 'merge-pdf')).toMatchObject({
      name: 'Merge PDF',
      position: 'first',
    });
    expect(workflows.workflowSteps.map((step) => step.slug)).not.toContain('protect-pdf');

    const html = res.body.tools.find((tool) => tool.slug === 'html-to-pdf');
    expect(html.accepts.map((type) => type.type)).toEqual(['html']);
    // T30–T32: all 32 tools are offered now.
    expect(res.body.tools.every((tool) => tool.minPlan !== null)).toBe(true);
    const sign = res.body.tools.find((tool) => tool.slug === 'sign-pdf');
    expect(sign).toMatchObject({ minPlan: 'free', canUse: false });
    // The signature is sealed, never stored: the API describes it like any editor option.
    expect(sign.options[0]).toEqual({
      key: 'signature',
      type: 'structured',
      label: 'Signature',
      editor: 'sign',
      required: true,
    });
    const translate = res.body.tools.find((tool) => tool.slug === 'translate-pdf');
    expect(translate).toMatchObject({ minPlan: 'premium' });
    expect(translate.options.find((option) => option.key === 'language').values).toContain('ur');
  });

  it('shows the limits of the caller’s own plan', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/v1/auth/register')
      .send({ email: `cat${Date.now()}@example.com`, password: 'violet-harbour-42' });
    const res = await agent.get('/api/v1/tools/merge-pdf');
    expect(res.status).toBe(200);
    expect(res.body.plan).toBe('free');
    expect(res.body.tool.limits).toMatchObject({ maxFiles: 30, maxFileBytes: 50 * 1024 * 1024 });
  });

  it('answers 404 for an unknown tool', async () => {
    const res = await request(app).get('/api/v1/tools/make-coffee');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('TOOL_NOT_FOUND');
  });
});
