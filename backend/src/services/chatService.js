import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { moderateChatMessage } from '../ai/moderation.js';
import { broadcastMatchEvent } from '../websocket/wsHub.js';

/**
 * In-memory per-user sliding window tracker for chat rate limiting
 * (default: max 5 messages per 10 seconds per user).
 */
const userTimestamps = new Map();

export function resetChatRateLimiter() {
  userTimestamps.clear();
}

export function checkChatRateLimit(userId, nowMs = Date.now()) {
  const windowMs = env.chatRateLimitWindowMs;
  const maxMsgs = env.chatRateLimitMax;
  const cutoff = nowMs - windowMs;

  const prev = (userTimestamps.get(userId) || []).filter((ts) => ts > cutoff);
  if (prev.length >= maxMsgs) {
    const oldest = prev[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    userTimestamps.set(userId, prev);
    return { allowed: false, retryAfterSec };
  }

  prev.push(nowMs);
  userTimestamps.set(userId, prev);
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Returns recent approved chat messages for a match without exposing private user data.
 */
export async function getRecentChatMessages(matchId, limit = 50) {
  const matchCheck = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
  if (matchCheck.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const res = await query(
    `SELECT id, match_id, author_name, text, moderation_status, moderation_source, created_at
     FROM chat_messages
     WHERE match_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [matchId, safeLimit]
  );

  return res.rows.reverse();
}

/**
 * Validates rate limit, moderates message with AI (or documented fallback),
 * persists to PostgreSQL, and broadcasts to WebSocket subscribers.
 */
export async function postChatMessage({ matchId, user, text }) {
  const matchCheck = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
  if (matchCheck.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }

  const cleanText = String(text || '').trim();
  if (!cleanText) {
    throw new AppError('Message text cannot be empty.', 400, 'EMPTY_MESSAGE');
  }
  if (cleanText.length > 400) {
    throw new AppError('Message text must be 400 characters or fewer.', 400, 'MESSAGE_TOO_LONG');
  }

  // Rate limit: max 5 messages per 10 seconds per user
  const rate = checkChatRateLimit(user.id);
  if (!rate.allowed) {
    throw new AppError(
      `Rate limit exceeded. Maximum ${env.chatRateLimitMax} messages per ${Math.round(
        env.chatRateLimitWindowMs / 1000
      )} seconds. Please wait ${rate.retryAfterSec}s.`,
      429,
      'CHAT_RATE_LIMITED',
      { retryAfterSec: rate.retryAfterSec }
    );
  }

  // Moderate BEFORE saving to PostgreSQL
  const modResult = await moderateChatMessage(cleanText);
  if (!modResult.allowed) {
    throw new AppError(
      modResult.reason || 'Message blocked by content moderation.',
      422,
      'MESSAGE_BLOCKED',
      { moderationSource: modResult.source }
    );
  }

  const insertRes = await query(
    `INSERT INTO chat_messages (match_id, user_id, author_name, text, moderation_status, moderation_source)
     VALUES ($1, $2, $3, $4, 'approved', $5)
     RETURNING id, match_id, author_name, text, moderation_status, moderation_source, created_at`,
    [matchId, user.id, user.name, cleanText, modResult.source]
  );

  const message = insertRes.rows[0];

  // Broadcast live chat frame to all match subscribers (never leaks email/password)
  broadcastMatchEvent(matchId, {
    type: 'chat',
    matchId,
    data: {
      id: Number(message.id),
      match_id: message.match_id,
      author_name: message.author_name,
      text: message.text,
      moderation_source: message.moderation_source,
      created_at:
        message.created_at instanceof Date
          ? message.created_at.toISOString()
          : message.created_at,
    },
  });

  return message;
}
