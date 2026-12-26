import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool } from '../config/db.js';
import { logger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Runs all .sql migration files in alphabetical order inside transactions.
 * Tracks applied versions in schema_migrations so migrations are idempotent.
 */
export async function runMigrations() {
  const pool = getPool();
  const files = (await fs.readdir(__dirname))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const file of files) {
    const { rowCount } = await pool.query(
      'SELECT 1 FROM schema_migrations WHERE version = $1',
      [file]
    );
    if (rowCount > 0) {
      logger.debug(`Migration already applied: ${file}`);
      continue;
    }

    const sql = await fs.readFile(path.join(__dirname, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1)',
        [file]
      );
      await client.query('COMMIT');
      logger.info(`Applied migration: ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      logger.error(`Migration failed: ${file}`, { message: err.message });
      throw err;
    } finally {
      client.release();
    }
  }
}

// Allow running directly via `npm run migrate`
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runMigrations()
    .then(async () => {
      logger.info('All migrations completed successfully.');
      await closePool();
    })
    .catch(async (err) => {
      logger.error('Migration runner exited with error', { message: err.message });
      await closePool();
      process.exit(1);
    });
}
