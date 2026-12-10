/**
 * The task engine end to end, without Redis: a real (throwaway) database, in-memory storage.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { processTask } from '../src/engine.js';
import { PROCESSORS } from '../src/processors/index.js';
import { makePdf, pageWidths } from './helpers.mjs';
import { createTestDatabase, testDatabaseUrl } from '../../server/test/helpers/testDatabase.mjs';
import { createMemoryStorage } from '../../server/test/helpers/memoryStorage.mjs';

describe.skipIf(!testDatabaseUrl)('task engine', () => {
  let database;
  let storage;
  let guestId;
  const db = () => database.pool;

  /** Stores inputs and creates a queued task the way the API does. */
  async function queuedTask(tool, buffers) {
    const inputFiles = [];
    const task = await db().query(
      `INSERT INTO history (guest_session_id, tool) VALUES ($1, $2) RETURNING id`,
      [guestId, tool]
    );
    for (const [index, buffer] of buffers.entries()) {
      const key = `uploads/test-${task.rows[0].id}-${index}`;
      storage.objects.set(key, { body: buffer, lastModified: new Date() });
      const file = await db().query(
        `INSERT INTO files (owner_guest_session_id, task_id, role, object_key, original_name,
                            mime_type, size_bytes)
         VALUES ($1, $2, 'input', $3, $4, 'application/pdf', $5) RETURNING id`,
        [guestId, task.rows[0].id, key, `file-${index}.pdf`, buffer.length]
      );
      inputFiles.push({ id: file.rows[0].id, name: `file-${index}.pdf`, size_kb: 1, pages: 1 });
    }
    await db().query('UPDATE history SET input_files = $2 WHERE id = $1', [
      task.rows[0].id,
      JSON.stringify(inputFiles),
    ]);
    return task.rows[0].id;
  }

  const taskRow = async (id) =>
    (await db().query('SELECT * FROM history WHERE id = $1', [id])).rows[0];
  const leftoverTempFolders = async () =>
    (await fs.readdir(os.tmpdir())).filter((name) => name.startsWith('omniconvert-task-')).length;

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = createMemoryStorage();
    guestId = (await db().query(`INSERT INTO guest_sessions (ip_hash) VALUES ('h') RETURNING id`))
      .rows[0].id;
  }, 60000);

  afterAll(() => database?.destroy());

  it('merges, stores the output for 2 hours and records success', async () => {
    const before = await leftoverTempFolders();
    const id = await queuedTask('merge-pdf', [await makePdf([111]), await makePdf([222, 223])]);

    const result = await processTask({ db: db(), storage, processors: PROCESSORS, taskId: id });
    expect(result).toEqual({ status: 'success' });

    const task = await taskRow(id);
    expect(task).toMatchObject({ status: 'success', progress: 100, output_count: 1 });
    expect(task.output_filename).toMatch(/^omniconvert-merged-\d{8}-\d{4}\.pdf$/);
    expect(task.started_at).not.toBeNull();
    expect(task.finished_at).not.toBeNull();

    const { rows } = await db().query(
      `SELECT object_key, page_count, expires_at - created_at AS lifetime, owner_guest_session_id
       FROM files WHERE task_id = $1 AND role = 'output'`,
      [id]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].object_key).toMatch(/^outputs\/[0-9a-f-]{36}$/);
    expect(rows[0].page_count).toBe(3);
    expect(rows[0].lifetime).toMatchObject({ hours: 2 });
    expect(rows[0].owner_guest_session_id).toBe(guestId);
    expect(await pageWidths(storage.objects.get(rows[0].object_key).body)).toEqual([111, 222, 223]);
    expect(await leftoverTempFolders()).toBe(before); // FR-STO-08
  });

  it('records a plain-language failure and stores nothing', async () => {
    const id = await queuedTask('merge-pdf', [await makePdf([100]), Buffer.from('%PDF-1 junk')]);
    const result = await processTask({ db: db(), storage, processors: PROCESSORS, taskId: id });

    expect(result).toEqual({ status: 'failed', code: 'PDF_CORRUPT' });
    const task = await taskRow(id);
    expect(task).toMatchObject({
      status: 'failed',
      error_code: 'PDF_CORRUPT',
      error_message: '"file-1.pdf" appears to be damaged.',
    });
    const outputs = await db().query(`SELECT 1 FROM files WHERE task_id = $1 AND role = 'output'`, [
      id,
    ]);
    expect(outputs.rowCount).toBe(0);
  });

  it('fails tasks that run past the time limit (FR-CORE-22)', async () => {
    const id = await queuedTask('merge-pdf', [await makePdf([100])]);
    const slow = { 'merge-pdf': () => new Promise((resolve) => setTimeout(resolve, 2000)) };
    const result = await processTask({
      db: db(),
      storage,
      processors: slow,
      taskId: id,
      timeoutMs: 50,
    });
    expect(result).toEqual({ status: 'failed', code: 'PROCESSING_TIMEOUT' });
  });

  it('hides unexpected errors behind a generic message', async () => {
    const id = await queuedTask('merge-pdf', [await makePdf([100])]);
    const broken = {
      'merge-pdf': () => {
        throw new Error('internal detail: /var/secret/path');
      },
    };
    await processTask({ db: db(), storage, processors: broken, taskId: id });
    const task = await taskRow(id);
    expect(task.error_code).toBe('PROCESSING_FAILED');
    expect(task.error_message).not.toContain('secret');
  });

  it('skips tasks that were cancelled or already finished', async () => {
    const id = await queuedTask('merge-pdf', [await makePdf([100]), await makePdf([100])]);
    await db().query(`UPDATE history SET status = 'cancelled' WHERE id = $1`, [id]);
    const result = await processTask({ db: db(), storage, processors: PROCESSORS, taskId: id });
    expect(result).toEqual({ status: 'skipped' });
  });
});
