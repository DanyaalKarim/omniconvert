/**
 * Phase 13 — share links (SRS FR-SHR-01…04) and clear-all history.
 * Storage and queue are stand-ins; the worker's engine finishes the task in-process.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { processTask } from '../../worker/src/engine.js';
import { PROCESSORS } from '../../worker/src/processors/index.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';
import { createMemoryStorage } from './helpers/memoryStorage.mjs';
import { createFakeQueue } from './helpers/fakeQueue.mjs';

const config = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:3000',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
};
const PASSWORD = 'violet-harbour-42';

async function makePdf(pages) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage([200, 200]);
  return Buffer.from(await pdf.save());
}

describe.skipIf(!testDatabaseUrl)('share links and clearing history (Phase 13)', () => {
  let database;
  let storage;
  let app;
  let pdf;
  let counter = 0;

  async function finishedMerge(agent) {
    const ids = [];
    for (let i = 0; i < 2; i += 1) {
      const res = await agent
        .post('/api/v1/files')
        .field('tool', 'merge-pdf')
        .attach('file', pdf, `part${i}.pdf`);
      expect(res.status).toBe(201);
      ids.push(res.body.file.id);
    }
    const task = await agent.post('/api/v1/tools/merge-pdf/tasks').send({ fileIds: ids });
    expect(task.status).toBe(202);
    await processTask({
      db: database.pool,
      storage,
      processors: PROCESSORS,
      taskId: task.body.task.id,
    });
    return task.body.task.id;
  }
  async function signedIn() {
    const agent = request.agent(app);
    await agent
      .post('/api/v1/auth/register')
      .send({ email: `share${Date.now()}${counter++}@example.com`, password: PASSWORD });
    return agent;
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = createMemoryStorage();
    app = createApp({
      config,
      db: database.pool,
      storage,
      queue: createFakeQueue(),
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
    pdf = await makePdf(2);
  }, 60000);
  afterAll(() => database?.destroy());

  it('creates a 128-bit link anyone can open without seeing the owner', async () => {
    const owner = await signedIn();
    const taskId = await finishedMerge(owner);
    const created = await owner.post(`/api/v1/tasks/${taskId}/share`);
    expect(created.status).toBe(201);
    const { token, url, expiresAt } = created.body.share;
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/); // 16 random bytes
    expect(url).toBe(`http://localhost:3000/s/${token}`);
    expect(new Date(expiresAt) <= new Date(Date.now() + 2 * 3600_000 + 5000)).toBe(true);

    // Only the hash is stored.
    const { rows } = await database.pool.query('SELECT token_hash FROM share_links');
    expect(rows.every((r) => r.token_hash !== token && /^[0-9a-f]{64}$/.test(r.token_hash))).toBe(
      true
    );

    const page = await request(app).get(`/api/v1/shares/${token}`);
    expect(page.status).toBe(200);
    expect(page.headers['referrer-policy']).toBe('no-referrer');
    expect(page.headers['x-robots-tag']).toMatch(/noindex/);
    expect(page.body.share.file).toMatchObject({ mimeType: 'application/pdf', pageCount: 4 });
    expect(JSON.stringify(page.body)).not.toMatch(/@example\.com|user|owner/i);

    const download = await request(app).get(`/api/v1/shares/${token}/download`).buffer(true);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect((await PDFDocument.load(download.body)).getPageCount()).toBe(4);
    const count = await database.pool.query('SELECT download_count FROM share_links');
    expect(count.rows.some((r) => r.download_count === 1)).toBe(true);
  });

  it('answers unknown, malformed and revoked tokens the same way', async () => {
    const owner = await signedIn();
    const taskId = await finishedMerge(owner);
    const first = (await owner.post(`/api/v1/tasks/${taskId}/share`)).body.share.token;
    const second = (await owner.post(`/api/v1/tasks/${taskId}/share`)).body.share.token;

    for (const token of [first, 'A'.repeat(22), 'not-a-token']) {
      const res = await request(app).get(`/api/v1/shares/${token}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('SHARE_NOT_FOUND');
    }
    expect((await request(app).get(`/api/v1/shares/${second}`)).status).toBe(200);

    // Someone else cannot revoke it; the owner can.
    const stranger = await signedIn();
    expect((await stranger.delete(`/api/v1/shares/${second}`)).status).toBe(404);
    expect((await owner.delete(`/api/v1/shares/${second}`)).status).toBe(204);
    expect((await request(app).get(`/api/v1/shares/${second}/download`)).status).toBe(404);
  });

  it('is for signed-in owners of finished tasks only', async () => {
    const guest = request.agent(app);
    const guestTask = await finishedMerge(guest);
    expect((await guest.post(`/api/v1/tasks/${guestTask}/share`)).status).toBe(401);

    const owner = await signedIn();
    const taskId = await finishedMerge(owner);
    const stranger = await signedIn();
    expect((await stranger.post(`/api/v1/tasks/${taskId}/share`)).status).toBe(404);
  });

  it('deleting the account deletes its stored files at once (FR-AUTH-14)', async () => {
    const email = `gone${Date.now()}@example.com`;
    const owner = request.agent(app);
    await owner.post('/api/v1/auth/register').send({ email, password: PASSWORD });
    await finishedMerge(owner);
    const { rows } = await database.pool.query(
      `SELECT f.object_key FROM files f JOIN users u ON u.id = f.owner_user_id WHERE u.email = $1`,
      [email]
    );
    expect(rows.length).toBe(3); // two uploads and the result
    expect(rows.every((row) => storage.objects.has(row.object_key))).toBe(true);

    expect((await owner.delete('/api/v1/account').send({ confirmEmail: email })).status).toBe(204);
    expect(rows.some((row) => storage.objects.has(row.object_key))).toBe(false);
  });

  it('stops working after "Delete now" and after clearing history', async () => {
    const owner = await signedIn();
    const taskId = await finishedMerge(owner);
    const token = (await owner.post(`/api/v1/tasks/${taskId}/share`)).body.share.token;
    expect((await owner.delete(`/api/v1/tasks/${taskId}`)).status).toBe(204);
    expect((await request(app).get(`/api/v1/shares/${token}`)).status).toBe(404);

    const again = await finishedMerge(owner);
    const other = (await owner.post(`/api/v1/tasks/${again}/share`)).body.share.token;
    const cleared = await owner.delete('/api/v1/history');
    expect(cleared.status).toBe(200);
    expect(cleared.body.removed).toBe(2);
    expect((await owner.get('/api/v1/history')).body.items).toEqual([]);
    expect((await request(app).get(`/api/v1/shares/${other}`)).status).toBe(404);
  });
});
