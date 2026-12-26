import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { query, closePool } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { TEAM_A, TEAM_B } from '../simulator/roster.js';
import { runMigrations } from './runMigrations.js';

/**
 * Seeds the always-live 'demo' match and optionally bootstraps an admin account
 * strictly from server environment variables (ADMIN_EMAIL + ADMIN_PASSWORD).
 */
export async function seedDatabase() {
  // Idempotent demo match insert — never resets existing sequence numbers on restart
  await query(
    `INSERT INTO matches (
       id, title, venue, team_a, team_b, team_a_short, team_b_short,
       overs_limit, status, is_demo, cycle_number, current_innings,
       striker, non_striker, bowler
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'live', TRUE, 1, 1, $9, $10, $11)
     ON CONFLICT (id) DO UPDATE
       SET status = 'live',
           is_demo = TRUE`,
    [
      env.simulatorDemoMatchId,
      `${TEAM_A.name} vs ${TEAM_B.name} — Live Demo T20`,
      'Krikbuzz Live Arena, Bengaluru',
      TEAM_A.name,
      TEAM_B.name,
      TEAM_A.short,
      TEAM_B.short,
      20,
      TEAM_A.batters[0],
      TEAM_A.batters[1],
      TEAM_B.bowlers[0],
    ]
  );

  // Sync next_seq defensively in case balls exist from prior runs
  await query(
    `UPDATE matches m
     SET next_seq = GREATEST(
       m.next_seq,
       COALESCE((SELECT MAX(seq) + 1 FROM balls b WHERE b.match_id = m.id), 1)
     )
     WHERE m.id = $1`,
    [env.simulatorDemoMatchId]
  );

  // Secure env-based admin bootstrap (public signup NEVER grants admin)
  if (env.adminEmail && env.adminPassword) {
    const normalizedEmail = env.adminEmail.trim().toLowerCase();
    const existing = await query('SELECT id, role FROM users WHERE email = $1', [
      normalizedEmail,
    ]);
    if (existing.rowCount === 0) {
      const passwordHash = await bcrypt.hash(env.adminPassword, 12);
      await query(
        `INSERT INTO users (id, email, name, password_hash, role)
         VALUES ($1, $2, $3, $4, 'admin')`,
        [crypto.randomUUID(), normalizedEmail, env.adminName, passwordHash]
      );
      logger.info('Bootstrapped admin account from environment variables', {
        email: normalizedEmail,
      });
    } else if (existing.rows[0].role !== 'admin') {
      logger.warn(
        'ADMIN_EMAIL matches an existing non-admin account; role was not auto-elevated.',
        { email: normalizedEmail }
      );
    }
  }

  logger.info('Database seed complete.');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runMigrations()
    .then(() => seedDatabase())
    .then(async () => {
      await closePool();
    })
    .catch(async (err) => {
      logger.error('Seed script failed', { message: err.message });
      await closePool();
      process.exit(1);
    });
}
