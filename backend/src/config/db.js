import pg from 'pg';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

const { Pool } = pg;

let pool = null;

/**
 * Returns the singleton PostgreSQL connection pool.
 * Supports Neon / managed PostgreSQL SSL via DATABASE_SSL=true or sslmode=require.
 */
export function getPool() {
  if (!pool) {
    const needsSsl =
      env.databaseSsl || env.databaseUrl.includes('sslmode=require') || env.databaseUrl.includes('neon.tech');

    pool = new Pool({
      connectionString: env.databaseUrl,
      ssl: needsSsl ? { rejectUnauthorized: false } : false,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    pool.on('error', (err) => {
      logger.error('Unexpected PostgreSQL pool error', { message: err.message });
    });
  }
  return pool;
}

/**
 * Allows tests to inject a custom pool (or reset after shutdown).
 */
export function setPool(customPool) {
  pool = customPool;
}

export async function query(text, params) {
  return getPool().query(text, params);
}

/**
 * Executes a callback inside an explicit PostgreSQL transaction.
 * Automatically commits on success and rolls back on any thrown error.
 */
export async function withTransaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
