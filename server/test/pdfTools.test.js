/**
 * Phases 11–12 — Office and PDF tools through the API (SRS T03–T08, T13, T14): option checks
 * before queueing, the heavy and office queues, and passwords that never reach the database.
 * The queue is a stand-in; the worker's engine runs in-process to finish tasks.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { open as openSealed } from '../src/utils/secretBox.js';
import { processTask } from '../../worker/src/engine.js';
import { PROCESSORS } from '../../worker/src/processors/index.js';
import { openPdf } from '../../worker/src/processors/pdfFile.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';
import { createMemoryStorage } from './helpers/memoryStorage.mjs';
import { createFakeQueue } from './helpers/fakeQueue.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const TASK_SECRET_KEY = 'k'.repeat(48);
const baseConfig = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
};

async function makePdf(pages) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage([200 + i, 200]);
  return Buffer.from(await pdf.save());
}

describe.skipIf(!testDatabaseUrl)('Office and PDF tools API (Phases 11–12)', () => {
  let database;
  let storage;
  let queue;
  let app;
  let fivePages;

  const makeApp = (config) =>
    createApp({
      config,
      db: database.pool,
      storage,
      queue,
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
  const upload = async (agent, tool, buffer = fivePages, name = 'doc.pdf') => {
    const res = await agent.post('/api/v1/files').field('tool', tool).attach('file', buffer, name);
    expect(res.status).toBe(201);
    return res.body.file.id;
  };
  const start = (agent, tool, fileIds, options) =>
    agent.post(`/api/v1/tools/${tool}/tasks`).send({ fileIds, options });

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = createMemoryStorage();
    queue = createFakeQueue();
    app = makeApp({ ...baseConfig, taskSecretKey: TASK_SECRET_KEY });
    fivePages = await makePdf(5);
  }, 60000);
  afterAll(() => database?.destroy());

  it('Protect PDF: seals the password into the job and never stores it', async () => {
    const agent = request.agent(app);
    const id = await upload(agent, 'protect-pdf');
    const res = await start(agent, 'protect-pdf', [id], { password: 'tulip-river-9' });
    expect(res.status).toBe(202);
    const taskId = res.body.task.id;

    const job = queue.jobs.at(-1);
    expect(job).toMatchObject({ queueKey: 'light', taskId });
    expect(job.sealedSecrets).toMatch(/^v1\./);
    expect(job.sealedSecrets).not.toContain('tulip');
    expect(openSealed(job.sealedSecrets, TASK_SECRET_KEY)).toEqual({ password: 'tulip-river-9' });

    const row = await database.pool.query('SELECT options FROM history WHERE id = $1', [taskId]);
    expect(JSON.stringify(row.rows[0].options)).not.toContain('tulip');
    expect(res.body.task.options).not.toHaveProperty('password');

    // The worker opens the sealed password and protects the file with it.
    const secrets = openSealed(job.sealedSecrets, TASK_SECRET_KEY);
    const result = await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId,
      secrets,
    });
    expect(result.status).toBe('success');
    const download = await agent.get(`/api/v1/tasks/${taskId}/download`).buffer(true);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'protect-api-'));
    try {
      const file = path.join(dir, 'out.pdf');
      await fs.writeFile(file, download.body);
      await expect(openPdf({ path: file, name: 'out.pdf' })).rejects.toMatchObject({
        code: 'PDF_ENCRYPTED',
      });
      expect(
        await openPdf({ path: file, name: 'out.pdf' }, { password: 'tulip-river-9' })
      ).toMatchObject({ pages: 5, encrypted: true });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('refuses short passwords, and password tools when no task key is set', async () => {
    const agent = request.agent(app);
    const id = await upload(agent, 'protect-pdf');
    const short = await start(agent, 'protect-pdf', [id], { password: 'abc' });
    expect(short.status).toBe(400);
    expect(short.body.error.details).toEqual([
      expect.objectContaining({ field: 'options.password' }),
    ]);

    const keyless = request.agent(makeApp({ ...baseConfig, taskSecretKey: null }));
    const other = await upload(keyless, 'protect-pdf');
    const res = await start(keyless, 'protect-pdf', [other], { password: 'long-enough' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SECRETS_NOT_CONFIGURED');
  });

  it('Split PDF: checks ranges against the page count and stores them tidied', async () => {
    const agent = request.agent(app);
    const id = await upload(agent, 'split-pdf');
    const outside = await start(agent, 'split-pdf', [id], { mode: 'ranges', ranges: '2-7' });
    expect(outside.status).toBe(400);
    expect(outside.body.error.details[0].message).toBe('This PDF has 5 pages. Use pages 1 to 5.');

    const ok = await start(agent, 'split-pdf', [id], { mode: 'ranges', ranges: ' 1-2 , 4- ' });
    expect(ok.status).toBe(202);
    expect(ok.body.task.options).toMatchObject({ mode: 'ranges', ranges: '1-2,4-', merge: 'no' });
    const result = await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId: ok.body.task.id,
    });
    expect(result.status).toBe('success');
    const task = (await agent.get(`/api/v1/tasks/${ok.body.task.id}`)).body.task;
    expect(task.outputs[0]).toMatchObject({ name: 'doc-split.zip', mimeType: 'application/zip' });
  }, 60000);

  it('Rotate PDF: refuses a task where nothing is turned', async () => {
    const agent = request.agent(app);
    const id = await upload(agent, 'rotate-pdf');
    const none = await start(agent, 'rotate-pdf', [id], { rotations: [0] });
    expect(none.status).toBe(400);
    expect(none.body.error.details[0].message).toBe('Turn at least one file before rotating.');
    const turned = await start(agent, 'rotate-pdf', [id], { rotations: [90] });
    expect(turned.status).toBe(202);
  });

  it('sends Compress and PDF → JPG to the heavy queue', async () => {
    const agent = request.agent(app);
    const compress = await start(agent, 'compress-pdf', [await upload(agent, 'compress-pdf')], {
      level: 'extreme',
    });
    expect(compress.status).toBe(202);
    expect(queue.jobs.at(-1).queueKey).toBe('heavy');
    // A guest runs one task at a time: let the first finish before the next.
    await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId: compress.body.task.id,
    });

    const jpg = await start(agent, 'pdf-to-jpg', [await upload(agent, 'pdf-to-jpg')], {});
    expect(jpg.status).toBe(202);
    expect(queue.jobs.at(-1).queueKey).toBe('heavy');
  });

  it('Organize PDF: checks pages exist before queueing, then shows the tool’s report', async () => {
    const agent = request.agent(app);
    const id = await upload(agent, 'organize-pdf');
    const outside = await start(agent, 'organize-pdf', [id], { pages: [{ source: 9 }] });
    expect(outside.status).toBe(400);
    expect(outside.body.error.details[0]).toEqual({
      field: 'options.pages',
      message: 'This PDF has 5 pages; page 9 does not exist.',
    });

    const res = await start(agent, 'organize-pdf', [id], {
      pages: [{ source: 5, rotate: 90 }, { source: 1 }],
    });
    expect(res.status).toBe(202);
    expect(queue.jobs.at(-1).queueKey).toBe('light');
    await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId: res.body.task.id,
    });
    const done = await agent.get(`/api/v1/tasks/${res.body.task.id}`);
    expect(done.body.task.status).toBe('success');
    expect(done.body.task.notes).toEqual([
      { code: 'TOOL_REPORT', message: '2 pages in the new file, 3 removed.' },
    ]);
  });

  it('PDF → Word: always says the conversion is best effort (FR-T18-03)', async () => {
    const agent = request.agent(app);
    const res = await start(agent, 'pdf-to-word', [await upload(agent, 'pdf-to-word')], {});
    expect(res.status).toBe(202);
    expect(queue.jobs.at(-1).queueKey).toBe('heavy');
    await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId: res.body.task.id,
    });
    const done = await agent.get(`/api/v1/tasks/${res.body.task.id}`);
    expect(done.body.task.status).toBe('success');
    expect(done.body.task.notes[0]).toMatchObject({
      code: 'BEST_EFFORT',
      message: expect.stringMatching(/^This is a best-effort conversion/),
    });
  });

  it('OCR: its "pages" choice is not mistaken for a page list (Premium)', async () => {
    const agent = request.agent(app);
    const email = `ocr-${Date.now()}@example.test`;
    const registered = await agent
      .post('/api/v1/auth/register')
      .set('Origin', baseConfig.clientUrl)
      .send({ email, password: 'ocr-test-Passw0rd!' });
    expect(registered.status).toBe(201);
    await database.pool.query(`UPDATE users SET plan = 'premium' WHERE email = $1`, [email]);
    const res = await start(agent, 'ocr-pdf', [await upload(agent, 'ocr-pdf')], { pages: 'all' });
    expect(res.status).toBe(202);
  });

  it('Repair PDF: accepts a damaged file that other tools refuse', async () => {
    const agent = request.agent(app);
    const damaged = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >>\ntrailer << >>\n%%EOF');
    const refused = await agent
      .post('/api/v1/files')
      .field('tool', 'split-pdf')
      .attach('file', damaged, 'broken.pdf');
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('FILE_DAMAGED');
    await upload(agent, 'repair-pdf', damaged, 'broken.pdf');
  });
});
