/**
 * Phase 3 — upload API and two-hour retention against a throwaway schema and in-memory storage
 * (SRS FR-CORE-05, FR-STO-02…04, 10, NFR-SEC-07, 13, FR-GST-02).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { expireDueFiles, sweepOrphans } from '../src/services/expiryService.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';
import { createMemoryStorage } from './helpers/memoryStorage.mjs';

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
  for (let i = 0; i < pages; i += 1) pdf.addPage([200, 200]);
  return Buffer.from(await pdf.save());
}

describe.skipIf(!testDatabaseUrl)('files API and retention', () => {
  let database;
  let storage;
  let app;
  let threePagePdf;
  const db = () => database.pool;

  const upload = (agent, tool, buffer, filename) =>
    agent.post('/api/v1/files').field('tool', tool).attach('file', buffer, filename);

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = createMemoryStorage();
    app = createApp({
      config,
      db: database.pool,
      storage,
      rateLimits: { authPerMinute: 10_000, uploadsPerMinute: 10_000, globalPerMinute: 10_000 },
    });
    threePagePdf = await makePdf(3);
  }, 60000);

  afterAll(() => database?.destroy());

  describe('POST /files', () => {
    it('stores a guest upload privately and gives the guest a session', async () => {
      const agent = request.agent(app);
      const res = await upload(agent, 'merge-pdf', threePagePdf, 'Quarterly Report.pdf');

      expect(res.status).toBe(201);
      expect(res.headers['set-cookie'].join()).toMatch(/oc_guest=/);
      expect(res.body.file).toMatchObject({
        name: 'Quarterly Report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: threePagePdf.length,
        pageCount: 3,
        encrypted: false,
      });
      const lifetime = new Date(res.body.file.expiresAt).getTime() - Date.now();
      expect(lifetime).toBeGreaterThan(119 * 60 * 1000);
      // The database sets the expiry with its own clock; allow it to run up to 2 s ahead of this one.
      expect(lifetime).toBeLessThanOrEqual(120 * 60 * 1000 + 2000);

      const { rows } = await db().query(
        'SELECT object_key, sha256, owner_guest_session_id, role FROM files WHERE id = $1',
        [res.body.file.id]
      );
      expect(rows[0].role).toBe('input');
      expect(rows[0].owner_guest_session_id).not.toBeNull();
      expect(rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
      // FR-STO-10: random key, no file name and no owner ID in it.
      expect(rows[0].object_key).toMatch(/^uploads\/[0-9a-f-]{36}$/);
      expect(rows[0].object_key).not.toContain(rows[0].owner_guest_session_id);
      expect(storage.objects.get(rows[0].object_key).body.equals(threePagePdf)).toBe(true);
    });

    it('records uploads from signed-in users under their account', async () => {
      const agent = request.agent(app);
      const { user } = (
        await agent
          .post('/api/v1/auth/register')
          .send({ email: `files${Date.now()}@example.com`, password: 'violet-harbour-42' })
      ).body;
      const res = await upload(agent, 'image-to-pdf', PNG, 'photo.png');
      expect(res.status).toBe(201);
      expect(res.body.file).toMatchObject({ mimeType: 'image/png', pageCount: 1 });

      const { rows } = await db().query('SELECT owner_user_id FROM files WHERE id = $1', [
        res.body.file.id,
      ]);
      expect(rows[0].owner_user_id).toBe(user.id);
    });

    it('judges files by their content, not their name', async () => {
      const agent = request.agent(app);
      const disguised = await upload(agent, 'merge-pdf', Buffer.from('MZ fake program'), 'x.pdf');
      expect(disguised.status).toBe(400);
      expect(disguised.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
      expect(disguised.body.error.details).toEqual([
        {
          file: 'x.pdf',
          reason: 'This tool accepts PDF files only. This file is not one of them.',
        },
      ]);

      const wrongTool = await upload(agent, 'word-to-pdf', threePagePdf, 'doc.docx');
      expect(wrongTool.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    });

    it('rejects damaged PDFs, empty files and unknown tools', async () => {
      const agent = request.agent(app);
      const damaged = await upload(agent, 'merge-pdf', Buffer.from('%PDF-1.7\ngarbage'), 'a.pdf');
      expect(damaged.status).toBe(400);
      expect(damaged.body.error.code).toBe('FILE_DAMAGED');

      const empty = await upload(agent, 'merge-pdf', Buffer.alloc(0), 'empty.pdf');
      expect(empty.body.error.code).toBe('FILE_EMPTY');

      const unknown = await upload(agent, 'make-coffee', threePagePdf, 'a.pdf');
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.code).toBe('TOOL_NOT_AVAILABLE');
    });

    it('enforces the plan size limit: 25 MB for guests (§3.9.1)', async () => {
      const big = Buffer.concat([threePagePdf, Buffer.alloc(25 * 1024 * 1024)]);
      const res = await upload(request.agent(app), 'merge-pdf', big, 'big.pdf');
      expect(res.status).toBe(413);
      expect(res.body.error).toMatchObject({
        code: 'FILE_TOO_LARGE',
        message: 'Files can be up to 25 MB on your plan.',
      });
    }, 30000);

    it('keeps nothing when an upload is rejected', async () => {
      const before = storage.objects.size;
      await upload(request.agent(app), 'merge-pdf', Buffer.from('not a pdf'), 'n.pdf');
      expect(storage.objects.size).toBe(before);
    });

    it('answers 503 when storage is not configured', async () => {
      const noStorage = createApp({ config, db: db() });
      const res = await upload(request.agent(noStorage), 'merge-pdf', threePagePdf, 'a.pdf');
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('STORAGE_NOT_CONFIGURED');
    });
  });

  describe('DELETE /files/:id', () => {
    it('lets only the owner remove a file; others get 404 (NFR-SEC-13)', async () => {
      const owner = request.agent(app);
      const stranger = request.agent(app);
      const { file } = (await upload(owner, 'merge-pdf', threePagePdf, 'mine.pdf')).body;
      await stranger.get('/api/v1/health');
      await upload(stranger, 'merge-pdf', threePagePdf, 'theirs.pdf'); // gives them a session

      expect((await stranger.delete(`/api/v1/files/${file.id}`)).status).toBe(404);
      expect((await request(app).delete(`/api/v1/files/${file.id}`)).status).toBe(404);
      expect((await owner.delete('/api/v1/files/not-a-uuid')).status).toBe(404);

      const { rows } = await db().query('SELECT object_key FROM files WHERE id = $1', [file.id]);
      expect(storage.objects.has(rows[0].object_key)).toBe(true);

      expect((await owner.delete(`/api/v1/files/${file.id}`)).status).toBe(204);
      expect(storage.objects.has(rows[0].object_key)).toBe(false);
      expect((await owner.delete(`/api/v1/files/${file.id}`)).status).toBe(404);
    });
  });

  describe('two-hour retention (FR-STO-02…04)', () => {
    it('deletes expired objects, marks rows deleted and finished tasks expired', async () => {
      const agent = request.agent(app);
      const { file } = (await upload(agent, 'merge-pdf', threePagePdf, 'old.pdf')).body;
      const { rows } = await db().query(
        `UPDATE files SET created_at = now() - interval '3 hours',
                          expires_at = now() - interval '1 hour'
         WHERE id = $1 RETURNING object_key, owner_guest_session_id`,
        [file.id]
      );
      const task = await db().query(
        `INSERT INTO history (guest_session_id, tool, status, expires_at)
         VALUES ($1, 'merge-pdf', 'success', now() - interval '1 minute') RETURNING id`,
        [rows[0].owner_guest_session_id]
      );

      const result = await expireDueFiles({ db: db(), storage });
      expect(result.filesDeleted).toBeGreaterThanOrEqual(1);
      expect(storage.objects.has(rows[0].object_key)).toBe(false);

      const after = await db().query(
        `SELECT (SELECT deleted_at IS NOT NULL FROM files WHERE id = $1) AS file_deleted,
                (SELECT status FROM history WHERE id = $2) AS task_status`,
        [file.id, task.rows[0].id]
      );
      expect(after.rows[0]).toEqual({ file_deleted: true, task_status: 'expired' });

      // The download is gone for its owner too.
      expect((await agent.delete(`/api/v1/files/${file.id}`)).status).toBe(404);
    });

    it('leaves files that have not expired yet', async () => {
      const { file } = (await upload(request.agent(app), 'merge-pdf', threePagePdf, 'new.pdf'))
        .body;
      await expireDueFiles({ db: db(), storage });
      const { rows } = await db().query('SELECT deleted_at, object_key FROM files WHERE id = $1', [
        file.id,
      ]);
      expect(rows[0].deleted_at).toBeNull();
      expect(storage.objects.has(rows[0].object_key)).toBe(true);
    });

    it('sweeps objects older than 3 hours that the database missed', async () => {
      storage.objects.set('uploads/orphan', {
        body: Buffer.from('x'),
        lastModified: new Date(Date.now() - 4 * 60 * 60 * 1000),
      });
      storage.objects.set('uploads/recent-orphan', {
        body: Buffer.from('x'),
        lastModified: new Date(),
      });
      const result = await sweepOrphans({ db: db(), storage });
      expect(result.objectsSwept).toBe(1);
      expect(storage.objects.has('uploads/orphan')).toBe(false);
      expect(storage.objects.has('uploads/recent-orphan')).toBe(true);
    });
  });
});
