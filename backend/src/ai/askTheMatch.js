import { query } from '../config/db.js';
import { aggregateInningsStats, formatOvers } from '../services/scoringEngine.js';
import { generateAiText, isAiConfigured } from './aiProvider.js';
import { AppError } from '../utils/errors.js';

/**
 * Checks whether a question asks about data NOT stored in our match database
 * (e.g., weather, career stats, toss, umpires, crowd size, predictions of future winners).
 */
const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|pitch report|forecast)\b/i,
  /\b(career|world cup|ipl history|test match|odi|lifetime|all[- ]time)\b/i,
  /\b(toss|umpire|referee|stadium capacity|attendance|crowd size|ticket)\b/i,
  /\b(salary|net worth|age|birthday|wife|coach|owner|sponsor)\b/i,
  /\b(who will win|predict|guarantee|bet|odds)\b/i,
];

/**
 * Retrieves authoritative, deterministic match facts directly from PostgreSQL.
 */
export async function fetchGroundedMatchFacts(matchId) {
  const matchRes = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
  if (matchRes.rowCount === 0) {
    throw new AppError(`Match '${matchId}' not found.`, 404, 'MATCH_NOT_FOUND');
  }
  const match = matchRes.rows[0];

  const ballsRes = await query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND cycle_number = $2
     ORDER BY seq ASC`,
    [matchId, match.cycle_number]
  );

  const allBalls = ballsRes.rows;
  const inn1Balls = allBalls.filter((b) => Number(b.innings) === 1);
  const inn2Balls = allBalls.filter((b) => Number(b.innings) === 2);

  const inn1Stats = aggregateInningsStats(inn1Balls);
  const inn2Stats = aggregateInningsStats(inn2Balls);
  const currentStats = match.current_innings === 2 ? inn2Stats : inn1Stats;

  const allBatters = [
    ...inn1Stats.batters.map((b) => ({ ...b, innings: 1 })),
    ...inn2Stats.batters.map((b) => ({ ...b, innings: 2 })),
  ].sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const allBowlers = [
    ...inn1Stats.bowlers.map((bw) => ({ ...bw, innings: 1 })),
    ...inn2Stats.bowlers.map((bw) => ({ ...bw, innings: 2 })),
  ].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  const currentOverSummaries = currentStats.overSummaries;
  const lastCompletedOver =
    currentStats.legalBalls >= 6
      ? currentOverSummaries.find(
          (o) => o.over === Math.floor((currentStats.legalBalls - 1) / 6) && currentStats.legalBalls % 6 === 0
        ) || currentOverSummaries[currentOverSummaries.length - 2] || currentOverSummaries[currentOverSummaries.length - 1]
      : currentOverSummaries[currentOverSummaries.length - 1] || null;

  return {
    match: {
      id: match.id,
      title: match.title,
      venue: match.venue,
      teamA: match.team_a,
      teamB: match.team_b,
      status: match.status,
      oversLimit: match.overs_limit,
      currentInnings: match.current_innings,
      battingTeam: match.current_innings === 1 ? match.team_a : match.team_b,
      bowlingTeam: match.current_innings === 1 ? match.team_b : match.team_a,
      striker: match.striker,
      nonStriker: match.non_striker,
      bowler: match.bowler,
    },
    totalBallsRecorded: allBalls.length,
    currentInnings: {
      innings: match.current_innings,
      runs: currentStats.totalRuns,
      wickets: currentStats.wickets,
      overs: formatOvers(currentStats.legalBalls),
      runRate: currentStats.runRate,
      fours: currentStats.fours,
      sixes: currentStats.sixes,
      extras: currentStats.extras,
      lastOver: lastCompletedOver,
      oversBreakdown: currentOverSummaries,
    },
    matchTotals: {
      totalRuns: inn1Stats.totalRuns + inn2Stats.totalRuns,
      totalWickets: inn1Stats.wickets + inn2Stats.wickets,
      totalFours: inn1Stats.fours + inn2Stats.fours,
      totalSixes: inn1Stats.sixes + inn2Stats.sixes,
      totalExtras: inn1Stats.extras.total + inn2Stats.extras.total,
    },
    innings1Summary: {
      team: match.team_a,
      runs: inn1Stats.totalRuns,
      wickets: inn1Stats.wickets,
      overs: inn1Stats.overs,
      runRate: inn1Stats.runRate,
    },
    innings2Summary: {
      team: match.team_b,
      runs: inn2Stats.totalRuns,
      wickets: inn2Stats.wickets,
      overs: inn2Stats.overs,
      runRate: inn2Stats.runRate,
    },
    topScorer: allBatters[0] || null,
    topBowler: allBowlers[0] || null,
    batters: allBatters.slice(0, 8),
    bowlers: allBowlers.slice(0, 8),
  };
}

/**
 * Produces a strictly grounded deterministic answer directly from PostgreSQL facts.
 * Also serves as the fallback when no LLM provider is configured or if the LLM fails.
 */
export function buildDeterministicAnswer(question, facts) {
  const q = String(question || '').trim().toLowerCase();

  if (OUT_OF_SCOPE_PATTERNS.some((pattern) => pattern.test(q))) {
    return 'The available match data does not contain that information. I can only answer questions about recorded scores, wickets, overs, run rates, boundaries, extras, batters, and bowlers in this match.';
  }

  if (facts.totalBallsRecorded === 0) {
    return `No deliveries have been bowled yet in ${facts.match.title}, so those statistics are not available yet.`;
  }

  if (q.includes('top scorer') || q.includes('highest scorer') || q.includes('most runs') || q.includes('leading run')) {
    if (!facts.topScorer) return 'The available match data does not contain batting scores yet.';
    const t = facts.topScorer;
    return `The top scorer so far is ${t.name} with ${t.runs} run${t.runs === 1 ? '' : 's'} off ${t.balls} ball${t.balls === 1 ? '' : 's'} (${t.fours} fours, ${t.sixes} sixes, SR ${t.strikeRate}).`;
  }

  if (q.includes('top bowler') || q.includes('most wickets') || q.includes('best bowler') || q.includes('leading wicket')) {
    if (!facts.topBowler) return 'The available match data does not contain bowling figures yet.';
    const b = facts.topBowler;
    return `The leading bowler so far is ${b.name} with ${b.wickets} wicket${b.wickets === 1 ? '' : 's'} for ${b.runsConceded} runs in ${b.overs} overs (economy ${b.economy}).`;
  }

  if (q.includes('last over') || q.includes('previous over') || q.includes('recent over')) {
    const last = facts.currentInnings.lastOver;
    if (!last) return 'The available match data does not contain a recorded over yet.';
    return `Over ${last.over + 1} (0-based index ${last.over}) produced ${last.runs} run${last.runs === 1 ? '' : 's'} (bucket ${last.bucket}).`;
  }

  if (q.includes('six')) {
    return `In the current innings, ${facts.currentInnings.sixes} six${facts.currentInnings.sixes === 1 ? ' has' : 'es have'} been hit. Across the match so far, there have been ${facts.matchTotals.totalSixes} six${facts.matchTotals.totalSixes === 1 ? '' : 'es'}.`;
  }

  if (q.includes('four') || q.includes('boundar')) {
    return `In the current innings, ${facts.currentInnings.fours} four${facts.currentInnings.fours === 1 ? '' : 's'} and ${facts.currentInnings.sixes} six${facts.currentInnings.sixes === 1 ? '' : 'es'} have been hit (${facts.matchTotals.totalFours} fours and ${facts.matchTotals.totalSixes} sixes overall).`;
  }

  if (q.includes('wicket')) {
    return `${facts.currentInnings.wickets} wicket${facts.currentInnings.wickets === 1 ? ' has' : 's have'} fallen in innings ${facts.currentInnings.innings} (${facts.match.battingTeam}: ${facts.currentInnings.runs}/${facts.currentInnings.wickets} in ${facts.currentInnings.overs} overs). Total wickets in the match: ${facts.matchTotals.totalWickets}.`;
  }

  if (q.includes('run rate') || q.includes('crr') || q.includes('rpo')) {
    return `The current run rate for ${facts.match.battingTeam} is ${facts.currentInnings.runRate} runs per over (${facts.currentInnings.runs}/${facts.currentInnings.wickets} in ${facts.currentInnings.overs} overs).`;
  }

  if (q.includes('extra') || q.includes('wide') || q.includes('no ball') || q.includes('no-ball') || q.includes('bye')) {
    const ex = facts.currentInnings.extras;
    return `Current innings extras total ${ex.total} (wides: ${ex.wides}, no-balls: ${ex.noBalls}, byes: ${ex.byes}, leg-byes: ${ex.legByes}).`;
  }

  if (q.includes('score') || q.includes('summary') || q.includes('status') || q.includes('over')) {
    return `${facts.match.battingTeam} is ${facts.currentInnings.runs}/${facts.currentInnings.wickets} in ${facts.currentInnings.overs} overs (RR ${facts.currentInnings.runRate}). Striker: ${facts.match.striker || 'N/A'}, Bowler: ${facts.match.bowler || 'N/A'}.`;
  }

  if (q.includes('striker') || q.includes('batting') || q.includes('batter') || q.includes('bowler')) {
    return `Currently at the crease: ${facts.match.striker || 'N/A'} (striker) and ${facts.match.nonStriker || 'N/A'} (non-striker), facing ${facts.match.bowler || 'N/A'}.`;
  }

  return 'The available match data does not contain a specific answer for that question. Try asking about the top scorer, top bowler, wickets fallen, current run rate, last over runs, extras, sixes, or current score.';
}

/**
 * Answers a fan's question using ONLY PostgreSQL-grounded match facts.
 * Returns { answer, source: 'ai' | 'database', facts }.
 */
export async function answerMatchQuestion(matchId, question) {
  const facts = await fetchGroundedMatchFacts(matchId);
  const cleanedQuestion = String(question || '').trim();

  if (OUT_OF_SCOPE_PATTERNS.some((pattern) => pattern.test(cleanedQuestion))) {
    return {
      answer:
        'The available match data does not contain that information. I can only answer questions using recorded scores, wickets, overs, run rates, boundaries, extras, batters, and bowlers from this match.',
      source: 'database',
      grounded: true,
    };
  }

  const deterministicAnswer = buildDeterministicAnswer(cleanedQuestion, facts);

  if (!isAiConfigured()) {
    return {
      answer: deterministicAnswer,
      source: 'database',
      grounded: true,
    };
  }

  const aiAnswer = await generateAiText({
    systemPrompt: [
      'You are Krikbuzz Live "Ask the Match" assistant.',
      'Answer the user question using ONLY the JSON match facts supplied.',
      'RULES:',
      '1. NEVER invent, guess, or extrapolate any statistic, player name, score, over, wicket, or event.',
      '2. If the supplied JSON does not contain the answer, reply exactly: "The available match data does not contain the answer to that question."',
      '3. Keep the answer concise (1-2 sentences) and accurate.',
    ].join('\n'),
    userPrompt: `Question: ${cleanedQuestion}\n\nVerified PostgreSQL Match Facts:\n${JSON.stringify(facts)}`,
    temperature: 0,
    maxTokens: 140,
  });

  if (!aiAnswer) {
    return {
      answer: deterministicAnswer,
      source: 'database',
      grounded: true,
    };
  }

  return {
    answer: aiAnswer,
    source: 'ai',
    grounded: true,
  };
}
