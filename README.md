# Krikbuzz Live

A production-oriented, full-stack **real-time cricket broadcasting platform** built with React, Node.js, Express, native WebSockets (`ws`), PostgreSQL (`pg`), and grounded AI (Groq or Gemini with honest deterministic fallbacks).

Every ball is atomically persisted to PostgreSQL with a strictly monotonic sequence number **before** being broadcast over WebSockets, ensuring zero missing balls, zero duplicates, and seamless client reconnection replay.

---

## Features

- **Always-Live Cricket Simulator**: Generates a realistic delivery every 3 seconds (`demo` match) and loops forever while keeping sequence numbers strictly increasing across restarts.
- **Accurate Cricket Scoring Engine**: Tracks legal vs illegal deliveries (wides, no-balls, byes, leg-byes, `noball+bye`, `noball+legbye`), overs, run rate, batter figures, bowler figures, extras, and wickets.
- **Real-Time WebSocket Hub (`/ws`)**: Native `ws` server with buffer-then-replay protocol (`?matchId=demo&since=<seq>`), strict deduplication, ping/pong heartbeats, and automatic frontend reconnection.
- **Authentication & Authorization**: JWT Bearer authentication, `bcryptjs` password hashing, `fan` and `admin` roles. Public signup **always** creates `fan` accounts; admin accounts are bootstrapped strictly via environment variables.
- **Over Predictions & Leaderboard**: Predict `0-5`, `6-10`, or `11+` runs for the next over. Automatically locks when the over starts, prevents duplicates via a PostgreSQL `UNIQUE` constraint, awards **10 pts** (exact) / **3 pts** (adjacent) / **0 pts** (miss), and updates the persisted leaderboard.
- **Live Fan Chat**: Authenticated, persistent, real-time chat with a sliding-window rate limit (**5 messages / 10 seconds / user**, HTTP `429`) and pre-storage AI/fallback moderation blocking abusive content with HTTP `422`.
- **Grounded AI Features**:
  - **Asynchronous Ball Commentary**: Runs off the critical path after persistence and broadcast, never inventing match history.
  - **Ask the Match (`POST /api/matches/:id/ask`)**: Runs deterministic PostgreSQL queries first, then formats answers strictly from retrieved facts (and explicitly declines out-of-scope questions like weather or career stats).
  - **AI Moderation**: Supports Groq or Gemini with timeouts and a clearly labeled `fallback` source whenever external AI is unavailable.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, Vite, JavaScript (ES Modules), Tailwind CSS, React Router, Axios, Lucide React |
| **Backend** | Node.js 20+, Express 4, ES Modules, `pg`, `ws`, `jsonwebtoken`, `bcryptjs`, `zod`, `helmet`, `express-rate-limit`, `cors` |
| **Database** | PostgreSQL (local or Neon free tier) |
| **AI** | Groq API or Gemini API (optional, configurable via env) |
| **Testing** | Node.js built-in test runner (`node:test`), `node:assert`, `supertest`, `ws` |
| **Deployment** | Frontend: Vercel · Backend: Render · Database: Neon |

---

## Project Structure

```text
krikbuzz-live/
├── backend/
│   ├── prisma/README.md
│   ├── src/
│   │   ├── ai/                  # aiProvider, commentary, moderation, askTheMatch
│   │   ├── config/              # env.js, db.js
│   │   ├── controllers/         # REST controllers
│   │   ├── middleware/          # auth, validate, errorHandler, rateLimiter
│   │   ├── migrations/          # 001_init.sql, runMigrations.js, seed.js
│   │   ├── routes/              # health, auth, match routes
│   │   ├── services/            # authService, matchService, scoringEngine, predictionService, chatService
│   │   ├── simulator/           # roster.js, matchSimulator.js
│   │   ├── utils/               # logger.js, errors.js
│   │   ├── websocket/           # wsHub.js (replay + buffer + EventEmitter bus)
│   │   ├── app.js               # Testable Express app factory
│   │   └── server.js            # HTTP + WS server bootstrap
│   ├── tests/
│   │   ├── helpers/inMemoryPg.js
│   │   ├── unit/                # scoringEngine.test.js, aiAndChat.test.js
│   │   └── integration/         # apiAndWs.test.js
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/          # BallBadge, CommentaryFeed, ConnectionStatus, ScoreboardCard, States, StatsPanel
│   │   ├── context/             # AuthContext.jsx
│   │   ├── hooks/               # useMatchStream.jsx
│   │   ├── layouts/             # AppLayout.jsx
│   │   ├── pages/               # Landing, Auth, MatchCentre, Predictions, Leaderboard, Chat, AskMatch
│   │   ├── services/            # api.js
│   │   ├── styles/              # index.css
│   │   ├── utils/               # cricket.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── vercel.json
│   └── vite.config.js
├── ARCHITECTURE.md
├── README.md
├── render.yaml
└── .gitignore
```

---

## Local Setup & Installation

### 1. Prerequisites
- **Node.js 20+**
- **PostgreSQL 14+** (local service or a free [Neon](https://neon.tech) database)

### 2. Install Dependencies
```bash
npm install --prefix backend
npm install --prefix frontend
```

### 3. Configure Environment Variables

Copy the examples and fill in your database URL and secrets:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Key **backend** variables (`backend/.env`):

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP & WebSocket port | `5000` |
| `NODE_ENV` | `development` / `production` / `test` | `development` |
| `CLIENT_ORIGIN` | Allowed CORS origin(s), comma-separated | `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection string (Neon or local) | `postgresql://postgres:postgres@localhost:5432/krikbuzz_live` |
| `DATABASE_SSL` | Set `true` for Neon / SSL PostgreSQL | `false` |
| `JWT_SECRET` | Long random secret (≥ 32 chars in prod) | dev fallback only |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `ADMIN_EMAIL` | Optional env-bootstrapped admin email | empty |
| `ADMIN_PASSWORD` | Optional env-bootstrapped admin password | empty |
| `SIMULATOR_ENABLED` | Run always-live demo simulator | `true` |
| `SIMULATOR_INTERVAL_MS` | Milliseconds between deliveries | `2800` |
| `AI_PROVIDER` | `groq`, `gemini`, or `none` | `none` |
| `AI_TIMEOUT_MS` | Timeout for AI API calls | `6000` |
| `GROQ_API_KEY` / `GROQ_MODEL` | Groq API credentials & model (backend-only, never expose to frontend) | `openai/gpt-oss-20b` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Gemini API credentials & model | `gemini-2.0-flash` |
| `CHAT_RATE_LIMIT_MAX` | Max chat messages per window | `5` |
| `CHAT_RATE_LIMIT_WINDOW_MS` | Chat rate-limit window in ms | `10000` |

Key **frontend** variables (`frontend/.env`):
- `VITE_API_URL=http://localhost:5000/api`
- `VITE_WS_URL=ws://localhost:5000/ws`

### 4. Database Setup
Ensure PostgreSQL is running and the database exists (e.g., `CREATE DATABASE krikbuzz_live;`), then run:

```bash
npm run migrate --prefix backend
npm run seed --prefix backend
```

*(The backend also automatically runs idempotent migrations and seeds the `demo` match on startup.)*

### 5. Run Locally

In two terminals:
```bash
# Terminal 1 — Backend (http://localhost:5000)
npm run dev --prefix backend

# Terminal 2 — Frontend (http://localhost:5173)
npm run dev --prefix frontend
```

---

## API Reference

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Health check → `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | Register fan account (`role` always forced to `fan`) → `{ token, user }` |
| `POST /api/auth/login` | Public | Authenticate user → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Current authenticated user profile |
| `GET /api/matches` | Public | List matches including always-live `demo` match |
| `GET /api/matches/:id` | Public | Detailed match scoreboard, batting/bowling cards & extras |
| `GET /api/matches/:id/balls?since=<seq>` | Public | All balls with `seq > since` ordered ascending → `{ balls }` |
| `WS /ws?matchId=demo&since=0` | Public | Replay missed balls + live `{ type: "ball", seq, data }` stream |
| `POST /api/matches/:id/predictions` | Bearer | Submit `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/predictions/me` | Bearer | Current user's predictions & earned points |
| `GET /api/matches/:id/leaderboard` | Public | Persisted match leaderboard rankings |
| `GET /api/matches/:id/chat` | Public | Recent approved fan chat messages (no private info) |
| `POST /api/matches/:id/chat` | Bearer | Moderated fan chat message (422 if blocked, 429 if rate-limited) |
| `POST /api/matches/:id/ask` | Public | SQL-grounded Ask the Match → `{ answer, source, grounded }` |
| `POST /api/matches/:id/simulate` | Admin | Manually simulate next ball (supports optional outcome body) |

All errors follow a consistent JSON envelope:
```json
{
  "error": {
    "code": "PREDICTION_LOCKED",
    "message": "Over 2 has already started and predictions for it are locked."
  }
}
```

---

## Testing

```bash
# Run all unit & API/WebSocket integration tests
npm test --prefix backend

# Run only unit tests
npm run test:unit --prefix backend

# Run only integration tests
npm run test:integration --prefix backend

# Build frontend production bundle
npm run build --prefix frontend
```

> Note: Automated integration tests use `tests/helpers/inMemoryPg.js` so they execute reproducibly without requiring a pre-installed local PostgreSQL service, while exercising the real Express routes, JWT/bcrypt auth, Zod validation, transactions, scoring engine, moderation, rate limiting, and live `ws` replay server.

---

## Deployment (Free Tier)

### 1. Database — Neon PostgreSQL
1. Create a free project on [Neon](https://neon.tech).
2. Copy the pooled connection string (`postgresql://...?sslmode=require`).

### 2. Backend — Render
1. Push this repository to GitHub.
2. Create a new **Web Service** on [Render](https://render.com) (or import `render.yaml`).
3. Root directory: `backend`, Build: `npm install`, Start: `npm start`.
4. Set environment variables: `DATABASE_URL`, `DATABASE_SSL=true`, `JWT_SECRET`, `CLIENT_ORIGIN=https://<your-vercel-app>.vercel.app`, and optionally `AI_PROVIDER=groq`, `GROQ_API_KEY` (secret, backend-only), `GROQ_MODEL=openai/gpt-oss-20b`, `AI_TIMEOUT_MS=6000`, and `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

### AI Behavior: Real AI vs Deterministic Fallback

When `AI_PROVIDER=groq` and a valid `GROQ_API_KEY` is configured on Render (never in `frontend/`):

| Feature | With Groq Configured & Healthy | On Missing/Invalid Key, Timeout, or HTTP 429 |
| --- | --- | --- |
| **Ball Commentary** | Runs asynchronously after DB commit & WS broadcast; updates Postgres and emits `commentary_update` (`commentary_source: "ai"`). Uses `reasoning_effort: "low"` and `include_reasoning: false` for `openai/gpt-oss-20b`. | Deterministic fact-only line (`commentary_source: "fallback"`). Simulator and WS stream are never blocked. |
| **Ask the Match** | Runs SQL aggregation first, then formats answer strictly from retrieved facts (`source: "ai"`). Out-of-scope questions are refused before calling Groq. | Deterministic SQL-grounded answer (`source: "database"`). |
| **Chat Moderation** | Pre-screens obvious abuse/URLs/spam locally (`source: "fallback"`), then calls Groq JSON mode (`response_format: { type: "json_object" }`) before saving (`moderation_source: "ai"`, blocks with HTTP `422`). Rate limit (`5 / 10s / user`, HTTP `429`) runs first. | Uses documented blocklist (`moderation_source: "fallback"`). Never reports `ai` when the provider failed. |

On HTTP `429`, `aiProvider.js` enters a bounded cooldown (honoring `Retry-After` up to 60s, default 10s) so the live simulator never hammers Groq while rate-limited.

### 3. Frontend — Vercel
1. Import the repository on [Vercel](https://vercel.com) with Root Directory `frontend`.
2. Framework Preset: **Vite** (`frontend/vercel.json` handles SPA routing).
3. Set environment variables:
   - `VITE_API_URL=https://<your-render-service>.onrender.com/api`
   - `VITE_WS_URL=wss://<your-render-service>.onrender.com/ws`
4. Redeploy if needed and verify `GET /api/health` + live WebSocket updates on `/live`.
