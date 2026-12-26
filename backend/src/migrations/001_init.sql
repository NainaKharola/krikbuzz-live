-- Krikbuzz Live — Normalized PostgreSQL Schema (Migration 001)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Users table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

-- 2. Matches table
-- Using VARCHAR primary key so the always-live demo match uses exact id 'demo'
CREATE TABLE IF NOT EXISTS matches (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  venue VARCHAR(160) NOT NULL DEFAULT 'Krikbuzz Stadium',
  team_a VARCHAR(80) NOT NULL,
  team_b VARCHAR(80) NOT NULL,
  team_a_short VARCHAR(8) NOT NULL,
  team_b_short VARCHAR(8) NOT NULL,
  overs_limit INTEGER NOT NULL DEFAULT 20 CHECK (overs_limit > 0 AND overs_limit <= 50),
  status VARCHAR(20) NOT NULL DEFAULT 'live' CHECK (status IN ('upcoming', 'live', 'completed')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  current_innings SMALLINT NOT NULL DEFAULT 1 CHECK (current_innings IN (1, 2)),
  -- Current innings quick-read summary (authoritatively updated inside ball transaction)
  total_runs INTEGER NOT NULL DEFAULT 0,
  wickets SMALLINT NOT NULL DEFAULT 0 CHECK (wickets >= 0 AND wickets <= 10),
  legal_balls INTEGER NOT NULL DEFAULT 0,
  extras_total INTEGER NOT NULL DEFAULT 0,
  -- Per-innings snapshots so scoreboard & Ask the Match have full match context
  inning1_runs INTEGER NOT NULL DEFAULT 0,
  inning1_wickets SMALLINT NOT NULL DEFAULT 0,
  inning1_legal_balls INTEGER NOT NULL DEFAULT 0,
  inning2_runs INTEGER NOT NULL DEFAULT 0,
  inning2_wickets SMALLINT NOT NULL DEFAULT 0,
  inning2_legal_balls INTEGER NOT NULL DEFAULT 0,
  -- Strictly monotonic sequence counter for this match (never resets, even across demo loops)
  next_seq INTEGER NOT NULL DEFAULT 1,
  striker VARCHAR(80),
  non_striker VARCHAR(80),
  bowler VARCHAR(80),
  last_result_summary VARCHAR(240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Balls table (append-only event log per match)
CREATE TABLE IF NOT EXISTS balls (
  id BIGSERIAL PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq > 0),
  cycle_number INTEGER NOT NULL DEFAULT 1,
  innings SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  over_number INTEGER NOT NULL CHECK (over_number >= 0),
  ball_number INTEGER NOT NULL CHECK (ball_number >= 0 AND ball_number <= 6),
  batter VARCHAR(80) NOT NULL,
  bowler VARCHAR(80) NOT NULL,
  runs_scored SMALLINT NOT NULL DEFAULT 0 CHECK (runs_scored >= 0),
  extras SMALLINT NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type VARCHAR(24) NOT NULL DEFAULT 'none'
    CHECK (extra_type IN ('none', 'wide', 'noball', 'bye', 'legbye', 'noball+bye', 'noball+legbye')),
  total_runs SMALLINT NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type VARCHAR(32),
  wicket_player VARCHAR(80),
  delivery_type VARCHAR(24) NOT NULL,
  legal_delivery BOOLEAN NOT NULL DEFAULT TRUE,
  commentary TEXT NOT NULL DEFAULT '',
  commentary_source VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (commentary_source IN ('pending', 'ai', 'fallback')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Guarantees strictly unique sequence numbers per match
  CONSTRAINT uq_balls_match_seq UNIQUE (match_id, seq)
);

-- Fast WebSocket replay index: WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC
CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq ASC);
-- Fast over aggregation & prediction scoring index
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_over
  ON balls (match_id, cycle_number, innings, over_number);

-- 4. Predictions table (one prediction per user per match cycle, innings & over)
CREATE TABLE IF NOT EXISTS predictions (
  id BIGSERIAL PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  innings SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  over_number INTEGER NOT NULL CHECK (over_number >= 0),
  bucket VARCHAR(8) NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scored', 'void')),
  actual_runs INTEGER,
  actual_bucket VARCHAR(8) CHECK (actual_bucket IS NULL OR actual_bucket IN ('0-5', '6-10', '11+')),
  points_awarded INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scored_at TIMESTAMPTZ,
  -- Prevents duplicate predictions for the same user, match cycle, innings & over
  CONSTRAINT uq_predictions_user_over UNIQUE (match_id, user_id, cycle_number, innings, over_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_lookup
  ON predictions (match_id, cycle_number, innings, over_number, status);
CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard
  ON predictions (match_id, user_id, points_awarded);

-- 5. Fan chat messages table
CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name VARCHAR(100) NOT NULL,
  text VARCHAR(400) NOT NULL,
  moderation_status VARCHAR(16) NOT NULL DEFAULT 'approved'
    CHECK (moderation_status IN ('approved')),
  moderation_source VARCHAR(16) NOT NULL DEFAULT 'fallback'
    CHECK (moderation_source IN ('ai', 'fallback')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages (match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_user_created ON chat_messages (user_id, created_at DESC);
