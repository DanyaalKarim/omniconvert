/**
 * server/src/utils/transaction.js
 * Runs `fn(client)` inside BEGIN … COMMIT on one pooled client; rolls back on any error.
 */

async function withTransaction(db, fn) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { withTransaction };
