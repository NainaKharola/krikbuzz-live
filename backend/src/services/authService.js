import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const BCRYPT_ROUNDS = env.isTest ? 6 : 10;

export function sanitizeUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    created_at: row.created_at,
  };
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret);
}

/**
 * Registers a new user. Role is ALWAYS hardcoded to 'fan' — never trusted from client input.
 */
export async function signupUser({ email, password, name }) {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = name.trim();

  const existing = await query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
  if (existing.rowCount > 0) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const userId = crypto.randomUUID();

  let result;
  try {
    result = await query(
      `INSERT INTO users (id, email, name, password_hash, role)
       VALUES ($1, $2, $3, $4, 'fan')
       RETURNING id, email, name, role, created_at`,
      [userId, normalizedEmail, cleanName, passwordHash]
    );
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }
    throw err;
  }

  const user = sanitizeUser(result.rows[0]);
  const token = signToken(user);
  return { token, user };
}

/**
 * Authenticates an existing user using bcrypt constant-time comparison.
 */
export async function loginUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const result = await query(
    `SELECT id, email, name, role, password_hash, created_at
     FROM users
     WHERE email = $1`,
    [normalizedEmail]
  );

  if (result.rowCount === 0) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const row = result.rows[0];
  const valid = await bcrypt.compare(password, row.password_hash);
  if (!valid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const user = sanitizeUser(row);
  const token = signToken(user);
  return { token, user };
}
