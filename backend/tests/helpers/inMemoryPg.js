import { TEAM_A, TEAM_B } from '../../src/simulator/roster.js';

/**
 * Lightweight, faithful in-memory PostgreSQL pool adapter for running full
 * HTTP + WebSocket integration tests in CI or machines without a running DB.
 * Mirrors exact schema constraints: unique email, unique (match_id, seq),
 * unique (match_id, user_id, cycle_number, innings, over_number), transactions.
 */
export function createInMemoryPgPool() {
  const users = new Map(); // id -> row
  const matches = new Map(); // id -> row
  const balls = []; // array of ball rows
  const predictions = []; // array of prediction rows
  const chatMessages = []; // array of chat rows

  let ballIdSeq = 1;
  let predIdSeq = 1;
  let chatIdSeq = 1;

  // Seed default 'demo' match
  matches.set('demo', {
    id: 'demo',
    title: `${TEAM_A.name} vs ${TEAM_B.name} — Live Demo T20`,
    venue: 'Krikbuzz Live Arena, Bengaluru',
    team_a: TEAM_A.name,
    team_b: TEAM_B.name,
    team_a_short: TEAM_A.short,
    team_b_short: TEAM_B.short,
    overs_limit: 20,
    status: 'live',
    is_demo: true,
    cycle_number: 1,
    current_innings: 1,
    total_runs: 0,
    wickets: 0,
    legal_balls: 0,
    extras_total: 0,
    inning1_runs: 0,
    inning1_wickets: 0,
    inning1_legal_balls: 0,
    inning2_runs: 0,
    inning2_wickets: 0,
    inning2_legal_balls: 0,
    next_seq: 1,
    striker: TEAM_A.batters[0],
    non_striker: TEAM_A.batters[1],
    bowler: TEAM_B.bowlers[0],
    last_result_summary: null,
    created_at: new Date(),
    updated_at: new Date(),
  });

  const duplicateError = (constraint) => {
    const err = new Error(`duplicate key value violates unique constraint "${constraint}"`);
    err.code = '23505';
    return err;
  };

  async function executeQuery(rawSql, params = []) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql)) {
      return { rows: [], rowCount: 0 };
    }

    // USERS
    if (sql.startsWith('SELECT id FROM users WHERE email = $1')) {
      const found = Array.from(users.values()).filter((u) => u.email === params[0]);
      return { rows: found.map((u) => ({ id: u.id })), rowCount: found.length };
    }

    if (sql.startsWith('SELECT id, email, name, role, password_hash, created_at FROM users WHERE email = $1')) {
      const found = Array.from(users.values()).filter((u) => u.email === params[0]);
      return { rows: found.map((u) => ({ ...u })), rowCount: found.length };
    }

    if (sql.startsWith('INSERT INTO users (id, email, name, password_hash, role)')) {
      const [id, email, name, password_hash] = params;
      if (Array.from(users.values()).some((u) => u.email === email)) {
        throw duplicateError('users_email_key');
      }
      const role = sql.includes("'admin'") ? 'admin' : 'fan';
      const row = { id, email, name, password_hash, role, created_at: new Date() };
      users.set(id, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }

    // MATCHES
    if (sql.startsWith('SELECT * FROM matches ORDER BY')) {
      return {
        rows: Array.from(matches.values()).map((m) => ({ ...m })),
        rowCount: matches.size,
      };
    }

    if (sql.startsWith('SELECT * FROM matches WHERE id = $1')) {
      const m = matches.get(params[0]);
      return { rows: m ? [{ ...m }] : [], rowCount: m ? 1 : 0 };
    }

    if (sql.startsWith('SELECT id FROM matches WHERE id = $1')) {
      const m = matches.get(params[0]);
      return { rows: m ? [{ id: m.id }] : [], rowCount: m ? 1 : 0 };
    }

    if (sql.startsWith('SELECT cycle_number FROM matches WHERE id = $1')) {
      const m = matches.get(params[0]);
      return { rows: m ? [{ cycle_number: m.cycle_number }] : [], rowCount: m ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE matches SET status = $1,')) {
      const [
        status, cycle_number, current_innings, total_runs, wickets, legal_balls,
        extras_total, inning1_runs, inning1_wickets, inning1_legal_balls,
        inning2_runs, inning2_wickets, inning2_legal_balls, next_seq,
        striker, non_striker, bowler, last_result_summary, id,
      ] = params;
      const m = matches.get(id);
      if (!m) return { rows: [], rowCount: 0 };
      Object.assign(m, {
        status, cycle_number, current_innings, total_runs, wickets, legal_balls,
        extras_total, inning1_runs, inning1_wickets, inning1_legal_balls,
        inning2_runs, inning2_wickets, inning2_legal_balls, next_seq,
        striker, non_striker, bowler, last_result_summary, updated_at: new Date(),
      });
      return { rows: [{ ...m }], rowCount: 1 };
    }

    // BALLS
    if (sql.startsWith('INSERT INTO balls (')) {
      const [
        match_id, seq, cycle_number, innings, over_number, ball_number,
        batter, bowler, runs_scored, extras, extra_type, total_runs,
        wicket, wicket_type, wicket_player, delivery_type, legal_delivery,
        commentary,
      ] = params;
      if (balls.some((b) => b.match_id === match_id && b.seq === seq)) {
        throw duplicateError('uq_balls_match_seq');
      }
      const row = {
        id: ballIdSeq++,
        match_id, seq, cycle_number, innings, over_number, ball_number,
        batter, bowler, runs_scored, extras, extra_type, total_runs,
        wicket, wicket_type, wicket_player, delivery_type, legal_delivery,
        commentary, commentary_source: 'fallback', created_at: new Date(),
      };
      balls.push(row);
      return { rows: [{ ...row }], rowCount: 1 };
    }

    if (sql.includes('COALESCE(SUM(total_runs), 0)::INT AS over_runs')) {
      const [matchId, cycle, inn, overNum] = params;
      const sum = balls
        .filter(
          (b) =>
            b.match_id === matchId &&
            b.cycle_number === cycle &&
            b.innings === inn &&
            b.over_number === overNum
        )
        .reduce((acc, b) => acc + Number(b.total_runs), 0);
      return { rows: [{ over_runs: sum }], rowCount: 1 };
    }

    if (sql.includes('FROM balls WHERE match_id = $1 AND seq > $2')) {
      const [matchId, sinceSeq] = params;
      const filtered = balls
        .filter((b) => b.match_id === matchId && b.seq > Number(sinceSeq))
        .sort((a, b) => a.seq - b.seq);
      return { rows: filtered.map((b) => ({ ...b })), rowCount: filtered.length };
    }

    if (sql.includes('FROM balls WHERE match_id = $1 AND cycle_number = $2 AND innings = $3')) {
      const [matchId, cycle, inn] = params;
      const filtered = balls
        .filter((b) => b.match_id === matchId && b.cycle_number === cycle && b.innings === inn)
        .sort((a, b) => a.seq - b.seq);
      return { rows: filtered.map((b) => ({ ...b })), rowCount: filtered.length };
    }

    if (sql.includes('FROM balls WHERE match_id = $1 AND cycle_number = $2 ORDER BY seq ASC')) {
      const [matchId, cycle] = params;
      const filtered = balls
        .filter((b) => b.match_id === matchId && b.cycle_number === cycle)
        .sort((a, b) => a.seq - b.seq);
      return { rows: filtered.map((b) => ({ ...b })), rowCount: filtered.length };
    }

    if (sql.startsWith('UPDATE balls SET commentary = $1')) {
      const [commentary, source, matchId, seq] = params;
      const b = balls.find((x) => x.match_id === matchId && x.seq === seq);
      if (b) {
        b.commentary = commentary;
        b.commentary_source = source;
      }
      return { rows: [], rowCount: b ? 1 : 0 };
    }

    // PREDICTIONS
    if (sql.startsWith('INSERT INTO predictions (')) {
      const [match_id, user_id, cycle_number, innings, over_number, bucket] = params;
      if (
        predictions.some(
          (p) =>
            p.match_id === match_id &&
            p.user_id === user_id &&
            p.cycle_number === cycle_number &&
            p.innings === innings &&
            p.over_number === over_number
        )
      ) {
        throw duplicateError('uq_predictions_user_over');
      }
      const row = {
        id: predIdSeq++,
        match_id, user_id, cycle_number, innings, over_number, bucket,
        status: 'pending', actual_runs: null, actual_bucket: null,
        points_awarded: 0, created_at: new Date(), scored_at: null,
      };
      predictions.push(row);
      return { rows: [{ ...row }], rowCount: 1 };
    }

    if (sql.includes('FROM predictions WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND over_number = $4')) {
      const [matchId, cycle, inn, overNum] = params;
      const pending = predictions.filter(
        (p) =>
          p.match_id === matchId &&
          p.cycle_number === cycle &&
          p.innings === inn &&
          p.over_number === overNum &&
          p.status === 'pending'
      );
      return { rows: pending.map((p) => ({ ...p })), rowCount: pending.length };
    }

    if (sql.startsWith("UPDATE predictions SET status = 'scored'")) {
      const [actualRuns, actualBucket, points, id] = params;
      const p = predictions.find((x) => x.id === id);
      if (p) {
        p.status = 'scored';
        p.actual_runs = actualRuns;
        p.actual_bucket = actualBucket;
        p.points_awarded = points;
        p.scored_at = new Date();
      }
      return { rows: [], rowCount: p ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE predictions SET status = 'void'")) {
      const [matchId, cycle, inn] = params;
      let count = 0;
      for (const p of predictions) {
        if (p.match_id === matchId && p.cycle_number === cycle && p.innings === inn && p.status === 'pending') {
          p.status = 'void';
          p.points_awarded = 0;
          p.scored_at = new Date();
          count += 1;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (sql.includes('FROM predictions p INNER JOIN users u ON u.id = p.user_id')) {
      const [matchId] = params;
      const agg = new Map();
      for (const p of predictions) {
        if (p.match_id !== matchId || p.status !== 'scored') continue;
        const u = users.get(p.user_id);
        if (!u) continue;
        if (!agg.has(u.id)) {
          agg.set(u.id, {
            user_id: u.id,
            name: u.name,
            total_points: 0,
            predictions_scored: 0,
            exact_hits: 0,
            adjacent_hits: 0,
          });
        }
        const entry = agg.get(u.id);
        entry.total_points += p.points_awarded;
        entry.predictions_scored += 1;
        if (p.points_awarded === 10) entry.exact_hits += 1;
        if (p.points_awarded === 3) entry.adjacent_hits += 1;
      }
      const sorted = Array.from(agg.values()).sort(
        (a, b) => b.total_points - a.total_points || b.exact_hits - a.exact_hits || a.name.localeCompare(b.name)
      );
      return { rows: sorted, rowCount: sorted.length };
    }

    if (sql.includes('FROM predictions WHERE match_id = $1 AND user_id = $2 AND cycle_number = $3')) {
      const [matchId, userId, cycle] = params;
      const rows = predictions
        .filter((p) => p.match_id === matchId && p.user_id === userId && p.cycle_number === cycle)
        .sort((a, b) => b.innings - a.innings || b.over_number - a.over_number);
      return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
    }

    // CHAT
    if (sql.startsWith('INSERT INTO chat_messages (')) {
      const [match_id, user_id, author_name, text, moderation_source] = params;
      const row = {
        id: chatIdSeq++,
        match_id, user_id, author_name, text,
        moderation_status: 'approved',
        moderation_source,
        created_at: new Date(),
      };
      chatMessages.push(row);
      return { rows: [{ ...row }], rowCount: 1 };
    }

    if (sql.includes('FROM chat_messages WHERE match_id = $1')) {
      const [matchId, limit] = params;
      const rows = chatMessages
        .filter((c) => c.match_id === matchId)
        .slice(-Number(limit))
        .reverse();
      return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
    }

    throw new Error(`Unhandled mock SQL: ${sql}`);
  }

  return {
    query: executeQuery,
    async connect() {
      return {
        query: executeQuery,
        release() {},
      };
    },
    async end() {},
    // Test helpers
    __seedAdmin({ id, email, name, password_hash }) {
      users.set(id, { id, email, name, password_hash, role: 'admin', created_at: new Date() });
    },
    __getUserByEmail(email) {
      return Array.from(users.values()).find((u) => u.email === email);
    },
  };
}
