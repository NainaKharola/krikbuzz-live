import dotenv from 'dotenv';

dotenv.config();

const parseIntEnv = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const parseBoolEnv = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port: parseIntEnv(process.env.PORT, 5000),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',

  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/krikbuzz_live',
  databaseSsl: parseBoolEnv(process.env.DATABASE_SSL, false),

  jwtSecret:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'dev-only-krikbuzz-secret-change-in-production-min-32'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Secure env-based admin bootstrap (never exposed via public signup)
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'Krikbuzz Admin',

  // Simulator
  simulatorEnabled: parseBoolEnv(process.env.SIMULATOR_ENABLED, true),
  simulatorIntervalMs: Math.max(1000, parseIntEnv(process.env.SIMULATOR_INTERVAL_MS, 2800)),
  simulatorDemoMatchId: process.env.SIMULATOR_DEMO_MATCH_ID || 'demo',
  simulatorLoopPauseMs: parseIntEnv(process.env.SIMULATOR_LOOP_PAUSE_MS, 6000),

  // AI provider: 'groq' | 'gemini' | 'none'
  aiProvider: (process.env.AI_PROVIDER || 'none').trim().toLowerCase(),
  aiTimeoutMs: Math.max(1000, parseIntEnv(process.env.AI_TIMEOUT_MS, 6000)),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.0-flash').trim(),

  // Chat rate limit: 5 messages per 10 seconds per user
  chatRateLimitMax: parseIntEnv(process.env.CHAT_RATE_LIMIT_MAX, 5),
  chatRateLimitWindowMs: parseIntEnv(process.env.CHAT_RATE_LIMIT_WINDOW_MS, 10000),
};

export function validateEnv() {
  if (env.isProd && (!env.jwtSecret || env.jwtSecret.length < 32)) {
    throw new Error('JWT_SECRET must be set to a string of at least 32 characters in production.');
  }
  if (env.isProd && !process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set in production.');
  }
}
