/**
 * Phase 4 — task and history API (SRS FR-CORE-18…29, FR-PLN-01/02, FR-HIS-01…04, NFR-SEC-13).
 * The queue is a stand-in; the worker's engine runs in-process to finish tasks.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { purgeOldRecords, failStuckTasks } from '../src/services/expiryService.js';
import { processTask } from '../../worker/src/engine.js';
import { PROCESSORS, createProcessors } from '../../worker/src/processors/index.js';
import { makeDocx } from '../../worker/test/fixtures/makeDocx.mjs';
import { pdfWithFonts } from '../../worker/test/helpers.mjs';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';
import { createMemoryStorage } from './helpers/memoryStorage.mjs';
import { createFakeQueue } from './helpers/fakeQueue.mjs';

const config = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
};
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==',
  'base64'
);

async function makePdf(pages) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage([200 + i, 200]);
  return Buffer.from(await pdf.save());
}

describe.skipIf(!testDatabaseUrl)('tasks and history API', () => {
  let database;
  let storage;
  let queue;
  let app;
  let pdf1;
  let pdf2;
  const db = () => database.pool;

  const upload = async (agent, buffer, name = 'in.pdf', tool = 'merge-pdf') => {
    const res = await agent.post('/api/v1/files').field('tool', tool).attach('file', buffer, name);
    expect(res.status).toBe(201);
    return res.body.file.id;
  };
  const startMerge = (agent, fileIds, options) =>
    agent.post('/api/v1/tools/merge-pdf/tasks').send({ fileIds, options });
  const runWorker = (taskId) => processTask({ db: db(), storage, processors: PROCESSORS, taskId });

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = createMemoryStorage();
    queue = createFakeQueue();
    app = createApp({
      config,
      db: database.pool,
      storage,
      queue,
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
    pdf1 = await makePdf(2);
    pdf2 = await makePdf(1);
  }, 60000);

  afterAll(() => database?.destroy());

  describe('a guest merges two PDFs', () => {
    const guest = () => request.agent(app);
    let agent;
    let taskId;

    beforeAll(async () => {
      agent = guest();
    });

    // FR-CORE-18's 1-second target is measured in production, next to the database; here the
    // test database may be on another continent, so only the behaviour is checked.
    it('queues the task and answers 202 straight away (FR-CORE-18)', async () => {
      const ids = [await upload(agent, pdf1, 'first.pdf'), await upload(agent, pdf2, 'second.pdf')];
      const res = await startMerge(agent, ids);

      expect(res.status).toBe(202);
      expect(res.body.task).toMatchObject({
        tool: 'merge-pdf',
        status: 'queued',
        stage: 'queued',
        progress: 0,
        outputs: [],
        error: null,
        inputFiles: [
          { name: 'first.pdf', pages: 2 },
          { name: 'second.pdf', pages: 1 },
        ],
      });
      taskId = res.body.task.id;
      expect(queue.jobs.at(-1)).toEqual({ queueKey: 'light', taskId, priority: 10 });
    });

    it('reports success with the output once the worker has run', async () => {
      await runWorker(taskId);
      const res = await agent.get(`/api/v1/tasks/${taskId}`);
      expect(res.status).toBe(200);
      expect(res.body.task).toMatchObject({ status: 'success', stage: 'finished', progress: 100 });
      expect(res.body.task.outputs).toEqual([
        expect.objectContaining({ mimeType: 'application/pdf', pageCount: 3 }),
      ]);
      expect(new Date(res.body.task.expiresAt).getTime()).toBeGreaterThan(Date.now() + 119 * 60000);
    });

    it('downloads the merged PDF as an attachment', async () => {
      const res = await agent
        .get(`/api/v1/tasks/${taskId}/download`)
        .buffer(true)
        .parse((response, done) => {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toMatch(
        /^attachment; filename="omniconvert-merged-\d{8}-\d{4}\.pdf"/
      );
      expect(res.headers['cache-control']).toBe('private, no-store');
      const merged = await PDFDocument.load(res.body);
      expect(merged.getPageCount()).toBe(3);
    });

    it('is invisible to everyone else (NFR-SEC-13)', async () => {
      const stranger = guest();
      await upload(stranger, pdf2); // stranger has a session of their own
      for (const path of [`/api/v1/tasks/${taskId}`, `/api/v1/tasks/${taskId}/download`]) {
        expect((await stranger.get(path)).status).toBe(404);
        expect((await request(app).get(path)).status).toBe(404);
      }
      expect((await stranger.delete(`/api/v1/tasks/${taskId}`)).status).toBe(404);
    });

    it('"Delete now" removes every file and the download expires (FR-CORE-29)', async () => {
      const keys = (
        await db().query('SELECT object_key FROM files WHERE task_id = $1', [taskId])
      ).rows.map((row) => row.object_key);
      expect(keys).toHaveLength(3);

      expect((await agent.delete(`/api/v1/tasks/${taskId}`)).status).toBe(204);
      for (const key of keys) expect(storage.objects.has(key)).toBe(false);

      const download = await agent.get(`/api/v1/tasks/${taskId}/download`);
      expect(download.status).toBe(410);
      expect(download.body.error.code).toBe('TASK_EXPIRED');
      expect((await agent.get(`/api/v1/tasks/${taskId}`)).body.task.status).toBe('expired');
    });
  });

  describe('validation before queueing (FR-CORE-05, FR-T01-02)', () => {
    it('asks for at least 2 PDFs', async () => {
      const agent = request.agent(app);
      const res = await startMerge(agent, [await upload(agent, pdf1)]);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatchObject({
        code: 'TOO_FEW_FILES',
        message: 'Add at least 2 PDFs.',
      });
    });

    it("refuses someone else's file, a reused file and the wrong file type", async () => {
      const agent = request.agent(app);
      const other = request.agent(app);
      const mine = [await upload(agent, pdf1), await upload(agent, pdf2)];
      const theirs = await upload(other, pdf1);
      // A different visitor (another network): their file must stay theirs. Twin sessions from
      // one browser's simultaneous first uploads are tested in the race block below.
      await db().query(
        `UPDATE guest_sessions SET ip_hash = 'another-network'
         WHERE id = (SELECT owner_guest_session_id FROM files WHERE id = $1)`,
        [theirs]
      );

      const foreign = await startMerge(agent, [mine[0], theirs]);
      expect(foreign.status).toBe(404);
      expect(foreign.body.error.code).toBe('FILE_NOT_FOUND');
      expect(foreign.body.error.details).toEqual([
        { fileId: theirs, reason: 'Not found or already deleted.' },
      ]);

      expect((await startMerge(agent, mine)).status).toBe(202);
      const reused = await startMerge(agent, mine);
      expect(reused.status).toBe(400);
      expect(reused.body.error.code).toBe('FILES_NOT_USABLE');

      const image = await upload(agent, PNG, 'photo.png', 'image-to-pdf');
      const wrongType = await startMerge(agent, [await upload(agent, pdf1), image]);
      expect(wrongType.body.error.details).toEqual([
        { file: 'photo.png', reason: 'This tool cannot use this file type.' },
      ]);
    });

    it('rejects unknown tools, bad IDs and passwords in options', async () => {
      const agent = request.agent(app);
      const unknown = await agent.post('/api/v1/tools/make-coffee/tasks').send({ fileIds: [] });
      expect(unknown.body.error.code).toBe('TOOL_NOT_AVAILABLE');

      const badIds = await startMerge(agent, ['nope', 'nope2']);
      expect(badIds.body.error.code).toBe('VALIDATION_ERROR');

      const ids = [await upload(agent, pdf1), await upload(agent, pdf2)];
      const password = await startMerge(agent, ids, { password: 'hunter22' });
      expect(password.status).toBe(400);
      expect(password.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('plan limits (§3.9.1, FR-PLN-01/02)', () => {
    it('lets a guest run one task at a time', async () => {
      const agent = request.agent(app);
      const a = [await upload(agent, pdf1), await upload(agent, pdf2)];
      const b = [await upload(agent, pdf1), await upload(agent, pdf2)];
      expect((await startMerge(agent, a)).status).toBe(202);

      const second = await startMerge(agent, b);
      expect(second.status).toBe(429);
      expect(second.body.error).toMatchObject({
        code: 'PLAN_LIMIT_EXCEEDED',
        details: { limit: 'concurrentTasks', current: 1, allowed: 1 },
      });
    });

    it('stops a guest after 10 tasks in 24 hours and says when it resets', async () => {
      const agent = request.agent(app);
      const ids = [await upload(agent, pdf1), await upload(agent, pdf2)];
      const { rows } = await db().query(
        'SELECT owner_guest_session_id AS guest FROM files WHERE id = $1',
        [ids[0]]
      );
      await db().query(
        `INSERT INTO usage_events (guest_session_id, tool, created_at)
         SELECT $1, 'merge-pdf', now() - interval '1 hour' FROM generate_series(1, 10)`,
        [rows[0].guest]
      );

      const res = await startMerge(agent, ids);
      expect(res.status).toBe(429);
      // Every test guest shares one IP, so the per-IP count can be higher than 10.
      expect(res.body.error.details).toMatchObject({ limit: 'tasksPer24h', allowed: 10 });
      expect(res.body.error.details.current).toBeGreaterThanOrEqual(10);
      const resetsIn = new Date(res.body.error.details.resetsAt).getTime() - Date.now();
      expect(resetsIn).toBeGreaterThan(22.9 * 3600 * 1000); // oldest counted task + 24 h
      expect(resetsIn).toBeLessThanOrEqual(24 * 3600 * 1000);

      // Leave the shared test IP under its limit for the tests that follow.
      await db().query(`DELETE FROM usage_events WHERE created_at < now() - interval '30 minutes'`);
    });
  });

  it('undoes the task when the queue is down, so the files can be used again', async () => {
    const agent = request.agent(app);
    const ids = [await upload(agent, pdf1), await upload(agent, pdf2)];
    queue.failNextEnqueue = true;

    const failed = await startMerge(agent, ids);
    expect(failed.status).toBe(503);
    expect(failed.body.error.code).toBe('QUEUE_UNAVAILABLE');
    const { rows } = await db().query(
      `SELECT (SELECT count(*) FROM files WHERE id = ANY($1::uuid[]) AND task_id IS NULL)::int AS free,
              (SELECT count(*) FROM usage_events u JOIN files f
                 ON f.owner_guest_session_id = u.guest_session_id WHERE f.id = $2)::int AS used`,
      [ids, ids[0]]
    );
    expect(rows[0]).toEqual({ free: 2, used: 0 });

    expect((await startMerge(agent, ids)).status).toBe(202);
  });

  it('cancels a queued task on "Delete now" and refuses while it runs', async () => {
    const agent = request.agent(app);
    const ids = [await upload(agent, pdf1), await upload(agent, pdf2)];
    const { task } = (await startMerge(agent, ids)).body;

    queue.activeTaskIds.add(task.id);
    expect((await agent.delete(`/api/v1/tasks/${task.id}`)).status).toBe(409);
    queue.activeTaskIds.delete(task.id);

    expect((await agent.delete(`/api/v1/tasks/${task.id}`)).status).toBe(204);
    expect((await agent.get(`/api/v1/tasks/${task.id}`)).body.task.status).toBe('cancelled');
    expect(queue.jobs.some((job) => job.taskId === task.id)).toBe(false);
  });

  describe('simultaneous first uploads (guest-session race, Phase 9)', () => {
    const guestCookie = (res) =>
      (res.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith('oc_guest='));
    /** Two uploads from a browser with no cookie yet, sent at the same moment. */
    async function racedUploads() {
      const [first, second] = await Promise.all([
        request(app).post('/api/v1/files').field('tool', 'merge-pdf').attach('file', pdf1, 'a.pdf'),
        request(app).post('/api/v1/files').field('tool', 'merge-pdf').attach('file', pdf2, 'b.pdf'),
      ]);
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      const kept = guestCookie(second).split(';')[0]; // the browser keeps the last cookie
      const sessions = await db().query(
        'SELECT owner_guest_session_id AS id FROM files WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[first.body.file.id, second.body.file.id]]
      );
      expect(new Set(sessions.rows.map((row) => row.id)).size).toBe(2); // the race happened
      const twin = (
        await db().query('SELECT owner_guest_session_id AS id FROM files WHERE id = $1', [
          first.body.file.id,
        ])
      ).rows[0].id;
      return { ids: [first.body.file.id, second.body.file.id], kept, twin };
    }
    const startWith = (cookie, fileIds) =>
      request(app)
        .post('/api/v1/tools/merge-pdf/tasks')
        .set('Cookie', cookie)
        .send({ fileIds, options: {} });

    beforeAll(() => db().query('DELETE FROM usage_events WHERE guest_session_id IS NOT NULL'));

    it('lets the browser use both files: the twin session’s file moves over', async () => {
      const { ids, kept } = await racedUploads();
      const res = await startWith(kept, ids);
      expect(res.status).toBe(202);
      expect(res.body.task.inputFiles.map((file) => file.name)).toEqual(['a.pdf', 'b.pdf']);
    });

    it('does not adopt from a twin that already ran a task', async () => {
      const { ids, kept, twin } = await racedUploads();
      await db().query(`INSERT INTO history (guest_session_id, tool) VALUES ($1, 'merge-pdf')`, [
        twin,
      ]);
      const res = await startWith(kept, ids);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('FILE_NOT_FOUND');
    });

    it('does not adopt from another network or a session started much earlier', async () => {
      const other = await racedUploads();
      await db().query(`UPDATE guest_sessions SET ip_hash = 'someone-else' WHERE id = $1`, [
        other.twin,
      ]);
      expect((await startWith(other.kept, other.ids)).status).toBe(404);

      const old = await racedUploads();
      await db().query(
        `UPDATE guest_sessions SET created_at = now() - interval '2 minutes' WHERE id = $1`,
        [old.twin]
      );
      expect((await startWith(old.kept, old.ids)).status).toBe(404);
    });
  });

  describe('history (FR-HIS-01…04)', () => {
    let agent;

    beforeAll(async () => {
      agent = request.agent(app);
      await agent
        .post('/api/v1/auth/register')
        .send({ email: `history${Date.now()}@example.com`, password: 'violet-harbour-42' });
      for (let i = 0; i < 3; i += 1) {
        const ids = [await upload(agent, pdf1), await upload(agent, pdf2)];
        const { task } = (await startMerge(agent, ids)).body;
        await runWorker(task.id);
      }
    });

    it('lists the account’s tasks newest first with pagination', async () => {
      const page1 = await agent.get('/api/v1/history?limit=2');
      expect(page1.status).toBe(200);
      expect(page1.body).toMatchObject({
        success: true,
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.items[0].status).toBe('success');
      const times = page1.body.items.map((item) => new Date(item.createdAt).getTime());
      expect(times[0]).toBeGreaterThanOrEqual(times[1]);

      const page2 = await agent.get('/api/v1/history?limit=2&page=2');
      expect(page2.body.items).toHaveLength(1);

      const filtered = await agent.get('/api/v1/history?status=failed');
      expect(filtered.body.total).toBe(0);
      expect((await agent.get('/api/v1/history?limit=500')).status).toBe(400);
    });

    it('includes each row’s result file while it can still be downloaded', async () => {
      const [item] = (await agent.get('/api/v1/history?limit=1')).body.items;
      expect(item.outputs).toEqual([
        expect.objectContaining({ mimeType: 'application/pdf', pageCount: 3 }),
      ]);
      await db().query(
        `UPDATE files SET created_at = now() - interval '3 hours', expires_at = now() - interval '1 minute' WHERE task_id = $1`,
        [item.id]
      );
      const [again] = (await agent.get('/api/v1/history?limit=1')).body.items;
      expect(again.outputs).toEqual([]);
    });

    it('is for accounts only', async () => {
      expect((await request(app).get('/api/v1/history')).status).toBe(401);
    });

    it('deletes a row together with its files', async () => {
      const [item] = (await agent.get('/api/v1/history')).body.items;
      const keys = (
        await db().query('SELECT object_key FROM files WHERE task_id = $1', [item.id])
      ).rows.map((row) => row.object_key);

      expect((await agent.delete(`/api/v1/history/${item.id}`)).status).toBe(204);
      for (const key of keys) expect(storage.objects.has(key)).toBe(false);
      expect((await agent.get('/api/v1/history')).body.total).toBe(2);
    });
  });

  describe('Image to PDF and Word to PDF (T02, T12)', () => {
    const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const startTool = (agent, tool, fileIds, options) =>
      agent.post(`/api/v1/tools/${tool}/tasks`).send({ fileIds, options });
    const downloadOf = (agent, taskId) =>
      agent
        .get(`/api/v1/tasks/${taskId}/download`)
        .buffer(true)
        .parse((response, done) => {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        });

    let photo;

    beforeAll(async () => {
      photo = await sharp({
        create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 120, b: 200 } },
      })
        .png()
        .toBuffer();
      // All test guests share one IP; start this block with a fresh daily count.
      await db().query('DELETE FROM usage_events WHERE guest_session_id IS NOT NULL');
    });

    it('converts an image with the chosen options, filling in defaults', async () => {
      const agent = request.agent(app);
      const id = await upload(agent, photo, 'photo.png', 'image-to-pdf');
      const res = await startTool(agent, 'image-to-pdf', [id], { pageSize: 'letter' });
      expect(res.status).toBe(202);
      expect(res.body.task.options).toEqual({
        pageSize: 'letter',
        orientation: 'portrait',
        margin: 'none',
      });
      expect(queue.jobs.at(-1)).toMatchObject({ queueKey: 'light', taskId: res.body.task.id });

      await runWorker(res.body.task.id);
      const download = await downloadOf(agent, res.body.task.id);
      expect(download.status).toBe(200);
      expect(download.headers['content-disposition']).toMatch(/^attachment; filename="photo\.pdf"/);
      const pdf = await PDFDocument.load(download.body);
      expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
      const { rows } = await db().query('SELECT engine FROM history WHERE id = $1', [
        res.body.task.id,
      ]);
      expect(rows[0].engine).toBe('sharp+pdf-lib');
    });

    it('accepts one rotation per image and stores it only when used (FR-T02-04)', async () => {
      const agent = request.agent(app);
      const ids = [
        await upload(agent, photo, 'a.png', 'image-to-pdf'),
        await upload(agent, photo, 'b.png', 'image-to-pdf'),
      ];
      const wrongLength = await startTool(agent, 'image-to-pdf', ids, { rotations: [90] });
      expect(wrongLength.status).toBe(400);
      expect(wrongLength.body.error.details[0].field).toBe('options.rotations');
      const badAngle = await startTool(agent, 'image-to-pdf', ids, { rotations: [45, 0] });
      expect(badAngle.status).toBe(400);

      const ok = await startTool(agent, 'image-to-pdf', ids, { rotations: [90, 0] });
      expect(ok.status).toBe(202);
      expect(ok.body.task.options.rotations).toEqual([90, 0]);
      await runWorker(ok.body.task.id);
      const pdf = await PDFDocument.load((await downloadOf(agent, ok.body.task.id)).body);
      expect(pdf.getPageCount()).toBe(2);

      const plainIds = [await upload(agent, photo, 'c.png', 'image-to-pdf')];
      const plain = await startTool(agent, 'image-to-pdf', plainIds, { rotations: [0] });
      expect(plain.body.task.options).not.toHaveProperty('rotations');
    });

    it('refuses unknown options and values outside the list', async () => {
      const agent = request.agent(app);
      const id = await upload(agent, photo, 'photo.png', 'image-to-pdf');
      const badValue = await startTool(agent, 'image-to-pdf', [id], { pageSize: 'a3' });
      expect(badValue.status).toBe(400);
      expect(badValue.body.error.details).toEqual([
        { field: 'options.pageSize', message: 'Choose one of: a4, letter, fit.' },
      ]);
      const unknown = await startTool(agent, 'image-to-pdf', [id], { dpi: 300 });
      expect(unknown.body.error.details).toEqual([
        { field: 'options.dpi', message: 'Unknown option.' },
      ]);
    });

    it('converts one Word document at a time below Premium', async () => {
      const agent = request.agent(app);
      const docx = await makeDocx({ pages: 2 });
      const a = await upload(agent, docx, 'Report.docx', 'word-to-pdf');
      const b = await upload(agent, docx, 'Notes.docx', 'word-to-pdf');
      const both = await startTool(agent, 'word-to-pdf', [a, b]);
      expect(both.status).toBe(400);
      expect(both.body.error).toMatchObject({
        code: 'PLAN_LIMIT_EXCEEDED',
        details: { limit: 'maxFilesPerTask', allowed: 1 },
      });

      const one = await startTool(agent, 'word-to-pdf', [a]);
      expect(one.status).toBe(202);
      expect(queue.jobs.at(-1)).toMatchObject({ queueKey: 'office', taskId: one.body.task.id });

      // The worker converts through a stand-in Gotenberg that embeds LibreOffice's fonts.
      const converted = await pdfWithFonts(2, ['Carlito', 'Caladea-Bold']);
      const processors = createProcessors({
        gotenbergUrl: 'http://gotenberg.test',
        fetchImpl: async () => new Response(converted, { status: 200 }),
      });
      await processTask({ db: db(), storage, processors, taskId: one.body.task.id });

      const task = (await agent.get(`/api/v1/tasks/${one.body.task.id}`)).body.task;
      expect(task).toMatchObject({
        status: 'success',
        outputs: [{ name: 'Report.pdf', pageCount: 2 }],
      });
      expect(task.notes).toEqual([
        {
          code: 'FONTS_SUBSTITUTED',
          message: 'Some fonts were substituted with ones that have the same size and spacing.',
          fonts: [
            { requested: 'Calibri', replacement: 'Carlito' },
            { requested: 'Cambria', replacement: 'Caladea' },
          ],
        },
      ]);
      const { rows } = await db().query('SELECT engine, fidelity FROM history WHERE id = $1', [
        one.body.task.id,
      ]);
      expect(rows[0].engine).toBe('gotenberg-libreoffice');
      expect(rows[0].fidelity).toMatchObject({
        gate: 'pass',
        documents: [{ pages: { expected: 2, actual: 2, matches: true } }],
      });
      expect(DOCX_TYPE).toContain('wordprocessingml');
    });
  });

  describe('retention housekeeping', () => {
    it('fails tasks stuck for over 30 minutes (NFR-REL-02 safety net)', async () => {
      const { rows } = await db().query(
        `INSERT INTO guest_sessions (ip_hash) VALUES ('stuck') RETURNING id`
      );
      const task = await db().query(
        `INSERT INTO history (guest_session_id, tool, status, created_at)
         VALUES ($1, 'merge-pdf', 'processing', now() - interval '31 minutes') RETURNING id`,
        [rows[0].id]
      );
      const result = await failStuckTasks({ db: db() });
      expect(result.tasksFailed).toBeGreaterThanOrEqual(1);
      const after = await db().query('SELECT status, error_code FROM history WHERE id = $1', [
        task.rows[0].id,
      ]);
      expect(after.rows[0]).toEqual({ status: 'failed', error_code: 'WORKER_INTERRUPTED' });
    });

    it('purges old history, usage and long-expired guest sessions (FR-HIS-08, §7.3)', async () => {
      const user = await db().query(
        `INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`,
        [`purge${Date.now()}@example.com`]
      );
      const userId = user.rows[0].id;
      await db().query(
        `INSERT INTO history (user_id, tool, status, created_at) VALUES
           ($1, 'merge-pdf', 'success', now() - interval '31 days'),
           ($1, 'merge-pdf', 'success', now() - interval '29 days')`,
        [userId]
      );
      await db().query(
        `INSERT INTO usage_events (user_id, tool, created_at)
         VALUES ($1, 'merge-pdf', now() - interval '8 days')`,
        [userId]
      );
      const oldGuest = await db().query(
        `INSERT INTO guest_sessions (ip_hash, created_at, expires_at)
         VALUES ('old', now() - interval '9 days', now() - interval '8 days') RETURNING id`
      );

      await purgeOldRecords({ db: db() });
      const { rows } = await db().query(
        `SELECT (SELECT count(*) FROM history WHERE user_id = $1)::int AS history,
                (SELECT count(*) FROM usage_events WHERE user_id = $1)::int AS usage,
                (SELECT count(*) FROM guest_sessions WHERE id = $2)::int AS guest`,
        [userId, oldGuest.rows[0].id]
      );
      expect(rows[0]).toEqual({ history: 1, usage: 0, guest: 0 });
    });
  });
});
