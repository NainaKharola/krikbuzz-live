# Krikbuzz Live — Architecture & Technical Interview Guide

This document explains how **Krikbuzz Live** works end-to-end, why key engineering decisions were made, and how the architecture scales from a single free-tier instance to 100,000 concurrent fans.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite Frontend (Vercel)"]
    UI["Pages: Match Centre, Predictions, Leaderboard, Chat, Ask AI"]
    Stream["MatchStreamContext (REST hydrate + WS replay/reconnect)"]
    UI --> Stream
  end

  subgraph Backend["Node.js + Express + ws (Render)"]
    API["REST API (Express + Zod + Helmet + Rate Limit)"]
    Sim["Single-Instance MatchSimulator (3s loop)"]
    Score["Pure Cricket Scoring Engine"]
    WS["WebSocket Hub (/ws?matchId&since)"]
    Bus["MatchEventBus (EventEmitter → Redis Pub/Sub ready)"]
    AI["AI Layer (Groq/Gemini + Deterministic Fallbacks)"]
  end

  subgraph DB["PostgreSQL (Neon)"]
    PG[("users · matches · balls · predictions · chat_messages")]
  end

  Stream -- "HTTPS / Bearer JWT" --> API
  Stream <-- "WSS /ws (replay + live)" --> WS
  Sim --> Score
  Sim -- "TX: FOR UPDATE + INSERT + Score Predictions" --> PG
  Sim -- "Publish AFTER commit" --> Bus
  API --> PG
  API --> AI
  API -- "Chat & manual sim events" --> Bus
  Bus --> WS
  WS -- "Replay WHERE seq > since" --> PG
  Sim -. "Async non-blocking commentary" .-> AI
```

### Core Architectural Principle: **Persist First, Broadcast Second**
A delivery is **never** broadcast over WebSockets until the PostgreSQL transaction committing that ball has returned `COMMIT`. This guarantees that if any client disconnects mid-broadcast or the backend restarts, the database is always the single source of truth and replay recovers every single event.

---

## 2. Database Design

The schema (`backend/src/migrations/001_init.sql`) uses normalized tables with explicit foreign keys, check constraints, and read-path indexes:

- **`users`**: `id (UUID)`, `email (UNIQUE)`, `name`, `password_hash`, `role ('fan' | 'admin')`.
- **`matches`**: `id (VARCHAR PK, e.g. 'demo')`, team metadata, current innings summary, per-innings snapshots, `cycle_number`, and strictly monotonic `next_seq`.
- **`balls`**: append-only event log with `UNIQUE (match_id, seq)` and composite index `(match_id, seq ASC)` for fast WebSocket replay, plus `(match_id, cycle_number, innings, over_number)` for fast over aggregation.
- **`predictions`**: `UNIQUE (match_id, user_id, cycle_number, innings, over_number)` prevents duplicate submissions at the database level even under concurrent HTTP requests.
- **`chat_messages`**: approved match messages storing only `author_name` (never exposing user email or password hash).

We use raw parameterized SQL with `pg` (no ORM) for full control over `SELECT ... FOR UPDATE` row locks, transactions, and clear SQL aggregations.

---

## 3. Ball Simulation & Strictly Increasing Sequence Numbers

To prevent race conditions (for example, the 3-second background simulator firing at the exact same millisecond as an admin `POST /api/matches/:id/simulate` call):

1. `simulateNextBall()` starts a PostgreSQL transaction (`BEGIN`).
2. Locks the match row with `SELECT * FROM matches WHERE id = $1 FOR UPDATE`.
3. Reads `seq = match.next_seq`, applies the delivery via the pure scoring engine (`scoringEngine.js`), and inserts the ball with `UNIQUE (match_id, seq)`.
4. Updates `matches.next_seq = seq + 1`, innings totals, striker/non-striker, bowler, and checks over completion / innings transition.
5. Commits (`COMMIT`).
6. Publishes the event asynchronously to `matchEventBus` via `setImmediate()` so WebSocket fan-out **never blocks** the simulator.

When the always-live `demo` match finishes both innings, it increments `cycle_number`, resets live innings counters, and **keeps `next_seq` incrementing forever** so existing reconnecting clients never see colliding sequence numbers.

### Cricket Scoring Accuracy
- **Legal deliveries**: Normal runs, dots, wickets, byes, and leg-byes increment `legal_balls`.
- **Illegal deliveries**: Wides, no-balls, `noball+bye`, and `noball+legbye` do **not** increment `legal_balls`.
- **Overs**: Computed solely from `legal_balls` (`Math.floor(legalBalls / 6)` + `.` + `legalBalls % 6`).
- **Batter balls faced**: Wides are excluded from batter balls faced.
- **Bowler runs conceded**: Byes and leg-byes are excluded from runs conceded; run-outs are excluded from bowler wickets.

---

## 4. WebSocket Replay & Reconnection Protocol

Reconnecting clients connect to:
```text
ws://host:5000/ws?matchId=demo&since=<lastProcessedSeq>
```

Race-free 6-step handshake in `backend/src/websocket/wsHub.js`:
1. **Accept & validate** `matchId` (regex + DB existence check) and non-negative integer `since`.
2. **Subscribe immediately** to `matchEventBus` with `replaying = true` and push any arriving live frames into a per-connection `buffer[]`.
3. **Query PostgreSQL** for missed history: `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`.
4. **Replay history** in ascending `seq` order, updating `lastSentSeq`.
5. **Flush buffer** sorted by `seq`, skipping any event where `seq <= lastSentSeq` (strict deduplication!).
6. **Switch to live mode** (`replaying = false`), still enforcing `seq > lastSentSeq` on every outgoing ball frame.

**Why buffer BEFORE querying PostgreSQL?**  
If you queried the DB first and subscribed second, a ball committed in the tiny gap between the query completing and subscribing would be missed forever. Subscribing first and deduplicating by `seq` mathematically guarantees **zero gaps and zero duplicates**.

---

## 5. Predictions & Leaderboard Scoring

- **Buckets**: `0-5`, `6-10`, `11+`.
- **Locking**: A prediction for `(innings, over)` is rejected with HTTP `409` if `match.current_innings > innings`, `match.status !== 'live'`, or `match.legal_balls >= over * 6`.
- **Deduplication**: Enforced by PostgreSQL `UNIQUE (match_id, user_id, cycle_number, innings, over_number)`.
- **Scoring**: Inside the same transaction that persists the 6th legal ball of an over, `scoreOverPredictions()` sums `total_runs` from `balls`, computes the actual bucket, and awards:
  - Exact bucket match → **10 points**
  - Adjacent bucket (`0-5 ↔ 6-10` or `6-10 ↔ 11+`) → **3 points**
  - Opposite bucket (`0-5 ↔ 11+`) → **0 points**
- **Incomplete overs**: When an innings ends early (all out or target chased), `voidRemainingInningsPredictions()` marks remaining pending predictions as `void` with `0` points.

---

## 6. AI Grounding & Honest Fallbacks

- **Ball Commentary** (`src/ai/commentary.js`): Runs in `setImmediate()` *after* persistence and broadcast. Prompt supplies only that single ball's JSON fields. If AI is disabled or times out, deterministic commentary is already persisted with `commentary_source = 'fallback'`.
- **Ask the Match** (`src/ai/askTheMatch.js`): Uses a strict **Retrieve-Then-Phrase** pipeline:
  1. Rejects obvious out-of-scope topics (weather, career history, toss, crowd attendance).
  2. Executes deterministic PostgreSQL queries to assemble verified match facts (`fetchGroundedMatchFacts`).
  3. Passes *only* those exact facts to the LLM with `temperature = 0` — or formats the answer directly from PostgreSQL when AI is disabled/unavailable.
- **Chat Moderation** (`src/ai/moderation.js`): Runs *before* database insertion. Abusive content returns HTTP `422`. Stores `moderation_source = 'ai'` **only** when the external AI provider actually replied, and `'fallback'` when deterministic safety rules ran.

---

## 7. Scaling from 50 Fans to 100,000 Concurrent Fans

Our current single-instance design comfortably handles **50+ simultaneous WebSocket clients** with sub-100ms delivery latency. To scale to **100,000 concurrent fans**:

| Bottleneck | At 100k Fans | Solution |
| --- | --- | --- |
| **Single WebSocket server memory & FDs** | ~100k open sockets exhaust one Node process | Run 10–20 stateless WS gateway pods behind a Layer-7 load balancer (ALB / Cloudflare / NGINX) with sticky health checks. |
| **In-process EventEmitter bus** | Broadcasts only reach clients on the same pod | Swap `LocalMatchEventBus` in `wsHub.js` for **Redis Pub/Sub** (or NATS/Kafka) on channel `match:{id}`. Only one simulator worker writes to DB and publishes once. |
| **Simulator duplication** | Multiple pods starting their own simulator would duplicate balls | Isolate the simulator into a dedicated singleton worker service (or acquire a PostgreSQL advisory lock / Redis leader lease). |
| **Reconnect replay storm** | Thousands reconnecting at once after a deploy hit `balls` table | Serve recent replay windows from a **Redis Stream / Sorted Set** hot cache (last ~500 balls), falling back to PostgreSQL read replicas only for older `since` values. |
| **Per-user chat rate limiting** | In-memory `Map` isn't shared across pods | Move `checkChatRateLimit` to a Redis sliding-window Lua script / `INCR` + `EXPIRE`. |
| **Match summary reads** | Heavy `GET /api/matches/:id` aggregation queries | Cache serialized match snapshots in Redis with a 1–2s TTL or update the cache on every committed ball event. |
| **Slow client backpressure** | One stalled mobile socket consuming buffers | Monitor `ws.bufferedAmount`; drop/disconnect slow consumers above a safe threshold so they reconnect cleanly with `?since=<lastSeq>`. |

---

## 8. Security Highlights

- Passwords hashed with `bcryptjs` (never returned in API responses).
- Public signup strictly strips/ignores any `role` field and always assigns `'fan'`.
- Admin privileges enforced via server-side JWT verification + `requireAdmin` middleware; admins are provisioned only through environment variables (`ADMIN_EMAIL` / `ADMIN_PASSWORD`).
- Zod validates every request body and route parameter before hitting services.
- Helmet security headers, strict CORS origins in production, parameterized SQL queries (zero SQL injection), React auto-escaping (zero XSS in chat), and layered rate limiting (`express-rate-limit` + per-user chat sliding window).
