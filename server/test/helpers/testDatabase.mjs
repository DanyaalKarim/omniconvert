/**
 * Throwaway database for API tests: a random schema with every migration applied, and a
 * pool whose connections use that schema. TEST_DATABASE_URL must be a direct connection
 * (not a transaction-mode pooler), because the schema is selected per connection.
 */
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runner } from 'node-pg-migrate';

export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

export async function createTestDatabase() {
  const schema = `api_test_${randomBytes(4).toString('hex')}`;
  await runner({
    databaseUrl: testDatabaseUrl,
    dir: path.join(import.meta.dirname, '..', '..', 'migrations'),
    direction: 'up',
    count: Infinity,
    schema,
    createSchema: true,
    migrationsSchema: schema,
    createMigrationsSchema: true,
    migrationsTable: 'pgmigrations',
    noLock: true, // each test file has its own schema, so files may migrate in parallel
    log: () => {},
  });

  const pool = new pg.Pool({ connectionString: testDatabaseUrl, max: 4 });
  pool.on('connect', (client) => client.query(`SET search_path TO ${schema}`));

  return {
    pool,
    async destroy() {
      await pool.end();
      const admin = new pg.Client({ connectionString: testDatabaseUrl });
      await admin.connect();
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    },
  };
}
