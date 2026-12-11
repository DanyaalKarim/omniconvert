/**
 * Phase 1 — database migrations (OC-SRS-001 v1.1 §7.2, CR-07).
 *
 * Runs every migration up, checks the data rules, runs them all down, then up again.
 * Everything happens inside a throwaway schema, so the real tables are never touched.
 * Needs TEST_DATABASE_URL (CI provides a PostgreSQL service); skipped when it is unset.
 */
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { runner } from 'node-pg-migrate';

const databaseUrl = process.env.TEST_DATABASE_URL;
const schema = `mig_test_${randomBytes(4).toString('hex')}`;
const dir = path.join(import.meta.dirname, '..', 'migrations');

const migrate = (direction, count) =>
  runner({
    databaseUrl,
    dir,
    direction,
    count,
    schema,
    createSchema: true,
    migrationsSchema: schema,
    createMigrationsSchema: true,
    migrationsTable: 'pgmigrations',
    noLock: true, // each test file has its own schema, so files may migrate in parallel
    checkOrder: true,
    log: () => {},
  });

describe.skipIf(!databaseUrl)('database migrations', () => {
  let client;

  const query = (text, values) => client.query(text, values);
  const tables = async () =>
    (
      await query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY 1`,
        [schema]
      )
    ).rows.map((r) => r.table_name);
  /** Runs a statement inside a savepoint and returns the error code it raised, if any. */
  const errorCodeOf = async (text, values) => {
    await query('SAVEPOINT attempt');
    try {
      await query(text, values);
      return null;
    } catch (err) {
      return err.code;
    } finally {
      await query('ROLLBACK TO SAVEPOINT attempt');
    }
  };

  beforeAll(async () => {
    client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    await migrate('up', Infinity);
    await query(`SET search_path TO ${schema}`);
  }, 60000);

  afterAll(async () => {
    if (!client) return;
    await query('ROLLBACK').catch(() => {});
    await query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await client.end();
  });

  it('creates every table in the data model', async () => {
    expect(await tables()).toEqual([
      'billing_events',
      'files',
      'guest_sessions',
      'history',
      'pgmigrations',
      'share_links',
      'subscriptions',
      'usage_events',
      'users',
    ]);
  });

  describe('data rules', () => {
    let userId;
    let guestId;

    beforeAll(async () => {
      await query('BEGIN');
      userId = (
        await query(`INSERT INTO users (name, email, password_hash)
                     VALUES ('Ada', 'ada@example.com', 'x') RETURNING id`)
      ).rows[0].id;
      guestId = (await query(`INSERT INTO guest_sessions (ip_hash) VALUES ('h') RETURNING id`))
        .rows[0].id;
    });

    afterAll(() => query('ROLLBACK'));

    it('gives users the free plan and system theme by default', async () => {
      const { rows } = await query('SELECT plan, theme_preference FROM users WHERE id = $1', [
        userId,
      ]);
      expect(rows[0]).toEqual({ plan: 'free', theme_preference: 'system' });
    });

    it('stores emails in lower case only, so uniqueness ignores capitals', async () => {
      expect(
        await errorCodeOf(
          `INSERT INTO users (email, password_hash) VALUES ('Bob@Example.com', 'x')`
        )
      ).toBe('23514');
    });

    it('rejects an unknown plan', async () => {
      expect(await errorCodeOf(`UPDATE users SET plan = 'gold' WHERE id = $1`, [userId])).toBe(
        '23514'
      );
    });

    it('refreshes updated_at on every update', async () => {
      const id = (
        await query(`INSERT INTO users (email, password_hash, updated_at)
                     VALUES ('old@example.com', 'x', now() - interval '1 day') RETURNING id`)
      ).rows[0].id;
      await query(`UPDATE users SET plan = 'premium' WHERE id = $1`, [id]);
      const { rows } = await query(
        'SELECT updated_at = now() AS refreshed FROM users WHERE id = $1',
        [id]
      );
      expect(rows[0].refreshed).toBe(true);
    });

    it('queues tasks for a user or a guest, defaulting to status queued', async () => {
      const ok = await query(
        `INSERT INTO history (guest_session_id, tool) VALUES ($1, 'image-to-pdf')
         RETURNING status, progress, options, input_files`,
        [guestId]
      );
      expect(ok.rows[0]).toEqual({ status: 'queued', progress: 0, options: {}, input_files: [] });
    });

    it('requires exactly one task owner', async () => {
      expect(
        await errorCodeOf(
          `INSERT INTO history (user_id, guest_session_id, tool) VALUES ($1, $2, 'merge-pdf')`,
          [userId, guestId]
        )
      ).toBe('23514');
      expect(await errorCodeOf(`INSERT INTO history (tool) VALUES ('merge-pdf')`)).toBe('23514');
    });

    it('accepts only the 32 catalogue tool slugs', async () => {
      expect(
        await errorCodeOf(`INSERT INTO history (user_id, tool) VALUES ($1, 'pdf-to-anything')`, [
          userId,
        ])
      ).toBe('23514');
    });

    it('rejects unknown statuses, out-of-range progress and stored passwords', async () => {
      const insert = (columns, values) =>
        errorCodeOf(
          `INSERT INTO history (user_id, tool, ${columns}) VALUES ($1, 'protect-pdf', ${values})`,
          [userId]
        );
      expect(await insert('status', `'done'`)).toBe('23514');
      expect(await insert('progress', '101')).toBe('23514');
      expect(await insert('options', `'{"password":"secret"}'`)).toBe('23514');
    });

    it('requires output files to belong to a task and keeps object keys unique', async () => {
      const file = (role, key) =>
        errorCodeOf(
          `INSERT INTO files (owner_guest_session_id, role, object_key, original_name, mime_type, size_bytes)
           VALUES ($1, $2, $3, 'a.pdf', 'application/pdf', 10)`,
          [guestId, role, key]
        );
      expect(await file('output', 'k-out')).toBe('23514');
      await query(
        `INSERT INTO files (owner_guest_session_id, role, object_key, original_name, mime_type, size_bytes)
         VALUES ($1, 'input', 'k-in', 'a.pdf', 'application/pdf', 10)`,
        [guestId]
      );
      expect(await file('input', 'k-in')).toBe('23505');
    });

    it('expires files two hours after upload', async () => {
      const { rows } = await query(
        `SELECT expires_at - created_at AS lifetime FROM files WHERE object_key = 'k-in'`
      );
      expect(rows[0].lifetime).toMatchObject({ hours: 2 });
    });

    it('records usage events for exactly one owner', async () => {
      await query(
        `INSERT INTO usage_events (user_id, tool, bytes_in) VALUES ($1, 'merge-pdf', 5)`,
        [userId]
      );
      expect(await errorCodeOf(`INSERT INTO usage_events (tool) VALUES ('merge-pdf')`)).toBe(
        '23514'
      );
    });

    it('removes a guest’s tasks, files and usage when the guest session is deleted', async () => {
      await query(`INSERT INTO usage_events (guest_session_id, tool) VALUES ($1, 'merge-pdf')`, [
        guestId,
      ]);
      await query('DELETE FROM guest_sessions WHERE id = $1', [guestId]);
      const { rows } = await query(
        `SELECT (SELECT count(*) FROM history WHERE guest_session_id = $1)::int AS tasks,
                (SELECT count(*) FROM files WHERE owner_guest_session_id = $1)::int AS files,
                (SELECT count(*) FROM usage_events WHERE guest_session_id = $1)::int AS usage`,
        [guestId]
      );
      expect(rows[0]).toEqual({ tasks: 0, files: 0, usage: 0 });
    });

    it('needs a password or a Google identity for every account (Phase 13)', async () => {
      expect(await errorCodeOf(`INSERT INTO users (email) VALUES ('nobody@example.com')`)).toBe(
        '23514'
      );
      expect(
        await errorCodeOf(
          `INSERT INTO users (email, google_sub) VALUES ('g@example.com', 'google-123')`
        )
      ).toBeNull();
    });

    it('stores only token hashes for share links, and subscriptions with known statuses', async () => {
      const taskId = (
        await query(`INSERT INTO history (user_id, tool) VALUES ($1, 'merge-pdf') RETURNING id`, [
          userId,
        ])
      ).rows[0].id;
      const share = (hash) =>
        errorCodeOf(
          `INSERT INTO share_links (token_hash, task_id, created_by, expires_at)
           VALUES ($1, $2, $3, now() + interval '1 hour')`,
          [hash, taskId, userId]
        );
      expect(await share('plain-token-not-a-hash')).toBe('23514');
      expect(await share('a'.repeat(64))).toBeNull();

      const subscription = (status) =>
        errorCodeOf(
          `INSERT INTO subscriptions (user_id, provider, provider_customer_id,
                                      provider_subscription_id, status, last_event_at)
           VALUES ($1, 'paddle', 'ctm_1', 'sub_1', $2, now())`,
          [userId, status]
        );
      expect(await subscription('free-forever')).toBe('23514');
      expect(await subscription('active')).toBeNull();
    });
  });

  it('can be fully undone and re-applied', async () => {
    await migrate('down', Infinity);
    expect(await tables()).toEqual(['pgmigrations']);
    await migrate('up', Infinity);
    expect(await tables()).toContain('usage_events');
  }, 60000);
});
