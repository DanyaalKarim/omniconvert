/**
 * Sign PDF, AI Summarizer and Translate PDF through the API (SRS T30–T32): plan rules, the
 * signature sealed like a password (never stored), page checks before queueing, and the worker
 * finishing the tasks in-process.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { open as openSealed } from '../src/utils/secretBox.js';
import { processTask } from '../../worker/src/engine.js';
import { PROCESSORS } from '../../worker/src/processors/index.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';
import { createMemoryStorage } from './helpers/memoryStorage.mjs';
import { createFakeQueue } from './helpers/fakeQueue.mjs';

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

async function textPdf(pages) {
  const { StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) {
    const page = pdf.addPage([595, 842]);
    page.drawText(
      `Page ${i + 1} explains how solar panels on homes produce electricity and lower bills.`,
      { x: 40, y: 780, size: 11, font }
    );
    page.drawText('Homes with solar panels save money every sunny month of the year.', {
      x: 40,
      y: 760,
      size: 11,
      font,
    });
  }
  return Buffer.from(await pdf.save());
}

describe.skipIf(!testDatabaseUrl)('Sign, AI Summarizer and Translate API (T30–T32)', () => {
  let database;
  let storage;
  let queue;
  let app;
  let twoPages;
  let signature;

  const upload = async (agent, tool, buffer = twoPages, name = 'doc.pdf') => {
    const res = await agent.post('/api/v1/files').field('tool', tool).attach('file', buffer, name);
    expect(res.status).toBe(201);
    return res.body.file.id;
  };
  const start = (agent, tool, fileIds, options) =>
    agent.post(`/api/v1/tools/${tool}/tasks`).send({ fileIds, options });
  const signedIn = async (plan = 'free') => {
    const agent = request.agent(app);
    const email = `future-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
    const res = await agent
      .post('/api/v1/auth/register')
      .set('Origin', baseConfig.clientUrl)
      .send({ email, password: 'future-tools-Passw0rd!' });
    expect(res.status).toBe(201);
    if (plan !== 'free') {
      await database.pool.query('UPDATE users SET plan = $1 WHERE email = $2', [plan, email]);
    }
    return agent;
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = createMemoryStorage();
    queue = createFakeQueue();
    app = createApp({
      config: { ...baseConfig, taskSecretKey: TASK_SECRET_KEY },
      db: database.pool,
      storage,
      queue,
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
    twoPages = await textPdf(2);
    const png = await sharp({
      create: { width: 300, height: 100, channels: 4, background: { r: 0, g: 0, b: 90, alpha: 1 } },
    })
      .png()
      .toBuffer();
    signature = `data:image/png;base64,${png.toString('base64')}`;
  }, 60000);
  afterAll(() => database?.destroy());

  it('Sign PDF: needs an account', async () => {
    const guest = request.agent(app);
    const id = await upload(guest, 'sign-pdf');
    const res = await start(guest, 'sign-pdf', [id], {
      signature: { image: signature, placements: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }] },
    });
    // Like the other account tools, a guest is asked to sign in.
    expect(res.status).toBe(401);
  });

  it('Sign PDF: seals the signature, never stores it, and signs the file', async () => {
    const agent = await signedIn();
    const id = await upload(agent, 'sign-pdf');
    const res = await start(agent, 'sign-pdf', [id], {
      signature: { image: signature, placements: [{ page: 2, x: 0.6, y: 0.8, w: 0.3, h: 0.1 }] },
      name: 'Ada Lovelace',
    });
    expect(res.status).toBe(202);
    const taskId = res.body.task.id;

    const job = queue.jobs.at(-1);
    expect(job.queueKey).toBe('light');
    expect(job.sealedSecrets).not.toContain('base64');
    const secrets = openSealed(job.sealedSecrets, TASK_SECRET_KEY);
    expect(secrets.signature.image).toBe(signature);
    const row = await database.pool.query('SELECT options FROM history WHERE id = $1', [taskId]);
    expect(row.rows[0].options).toEqual({ digital: 'yes', name: 'Ada Lovelace' });

    const result = await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId,
      secrets,
    });
    expect(result.status).toBe('success');
    const done = await agent.get(`/api/v1/tasks/${taskId}`);
    expect(done.body.task.outputs[0].name).toBe('doc-signed.pdf');
    expect(done.body.task.notes.map((note) => note.message).join(' ')).toMatch(/Digitally signed/);
    const download = await agent.get(`/api/v1/tasks/${taskId}/download`).buffer(true);
    expect(download.body.toString('latin1')).toMatch(/\/ByteRange\s*\[/);
  });

  it('Sign PDF: checks the signature and its pages before queueing', async () => {
    const agent = await signedIn();
    const id = await upload(agent, 'sign-pdf');
    const missing = await start(agent, 'sign-pdf', [id], {});
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0].field).toBe('options.signature');

    const badImage = await start(agent, 'sign-pdf', [id], {
      signature: {
        image: 'https://example.com/me.png',
        placements: [{ page: 1, x: 0, y: 0, w: 0.2, h: 0.1 }],
      },
    });
    expect(badImage.status).toBe(400);

    const offPage = await start(agent, 'sign-pdf', [id], {
      signature: { image: signature, placements: [{ page: 7, x: 0, y: 0, w: 0.2, h: 0.1 }] },
    });
    expect(offPage.status).toBe(400);
    expect(offPage.body.error.details[0].message).toMatch(/page 7 does not exist/);
  });

  it('Sign PDF: refuses without the task key, before recording anything', async () => {
    const noKey = createApp({
      config: { ...baseConfig, taskSecretKey: null },
      db: database.pool,
      storage,
      queue,
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
    const agent = request.agent(noKey);
    await agent
      .post('/api/v1/auth/register')
      .set('Origin', baseConfig.clientUrl)
      .send({ email: `nokey-${Date.now()}@example.test`, password: 'future-tools-Passw0rd!' });
    const id = await upload(agent, 'sign-pdf');
    const res = await start(agent, 'sign-pdf', [id], {
      signature: { image: signature, placements: [{ page: 1, x: 0, y: 0, w: 0.2, h: 0.1 }] },
    });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SECRETS_NOT_CONFIGURED');
  });

  it('AI Summarizer: Premium only; without an AI service it gives a labelled basic summary', async () => {
    const free = await signedIn();
    const refused = await start(free, 'ai-summarizer', [await upload(free, 'ai-summarizer')], {});
    expect(refused.status).toBe(403);

    const agent = await signedIn('premium');
    const res = await start(agent, 'ai-summarizer', [await upload(agent, 'ai-summarizer')], {
      length: 'short',
      format: 'markdown',
    });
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
    expect(done.body.task.outputs[0]).toMatchObject({
      name: 'doc-summary.md',
      mimeType: 'text/markdown',
    });
    expect(done.body.task.notes[0].message).toMatch(/Basic summary/);
  });

  it('Translate PDF: checks the language, and fails clearly with no translation service', async () => {
    const agent = await signedIn('premium');
    const id = await upload(agent, 'translate-pdf');
    const unknown = await start(agent, 'translate-pdf', [id], { language: 'xx' });
    expect(unknown.status).toBe(400);

    const res = await start(agent, 'translate-pdf', [id], { language: 'ur' });
    expect(res.status).toBe(202);
    await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId: res.body.task.id,
    });
    const done = await agent.get(`/api/v1/tasks/${res.body.task.id}`);
    expect(done.body.task).toMatchObject({
      status: 'failed',
      error: { code: 'TRANSLATION_UNAVAILABLE' },
    });
  });
});
