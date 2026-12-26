import { generateAiText, isAiConfigured } from './aiProvider.js';
import { query } from '../config/db.js';
import { logger } from '../utils/logger.js';

/**
 * Deterministic, fact-only fallback commentary derived strictly from the delivery data.
 * Never invents player stats, crowd reactions, or previous match history.
 */
export function buildFallbackCommentary(ball) {
  const bowler = ball.bowler;
  const batter = ball.batter;
  const runs = Number(ball.runs_scored ?? ball.runsScored ?? 0);
  const extras = Number(ball.extras ?? 0);
  const extraType = ball.extra_type ?? ball.extraType ?? 'none';

  if (ball.wicket) {
    const how = ball.wicket_type || ball.wicketType || 'out';
    return `WICKET! ${bowler} dismisses ${batter} (${how}).`;
  }
  if (extraType === 'wide') {
    return extras > 1
      ? `Wide ball from ${bowler}, ${extras} extra runs added.`
      : `Wide ball from ${bowler} to ${batter}, 1 extra run.`;
  }
  if (extraType === 'noball+bye' || extraType === 'noball+legbye') {
    const kind = extraType.endsWith('legbye') ? 'leg-byes' : 'byes';
    return `No-ball by ${bowler}! Plus ${extras - 1} ${kind} (${extras} extras total).`;
  }
  if (extraType === 'noball') {
    return runs > 0
      ? `No-ball from ${bowler}! ${batter} hits ${runs} run${runs === 1 ? '' : 's'} off the bat.`
      : `No-ball from ${bowler} to ${batter}, 1 extra run.`;
  }
  if (extraType === 'bye') {
    return `${extras} bye${extras === 1 ? '' : 's'} taken off ${bowler}'s delivery.`;
  }
  if (extraType === 'legbye') {
    return `${extras} leg-bye${extras === 1 ? '' : 's'} off ${bowler} to ${batter}.`;
  }
  if (runs === 6) return `SIX! ${batter} clears the rope off ${bowler}!`;
  if (runs === 4) return `FOUR! ${batter} finds the boundary off ${bowler}.`;
  if (runs === 3) return `${batter} places it into the gap and runs three off ${bowler}.`;
  if (runs === 2) return `Good running! ${batter} takes two off ${bowler}.`;
  if (runs === 1) return `${batter} works a single off ${bowler}.`;
  return `Dot ball — ${bowler} keeps ${batter} quiet.`;
}

/**
 * Generates one concise commentary sentence using ONLY this delivery's structured fields.
 */
export async function generateBallCommentary(ball) {
  const fallback = buildFallbackCommentary(ball);
  if (!isAiConfigured()) {
    return { commentary: fallback, source: 'fallback' };
  }

  const factPayload = {
    over: ball.over_number ?? ball.overNumber,
    ball: ball.ball_number ?? ball.ballNumber,
    batter: ball.batter,
    bowler: ball.bowler,
    deliveryType: ball.delivery_type ?? ball.deliveryType ?? null,
    runsOffBat: ball.runs_scored ?? ball.runsScored ?? 0,
    extras: ball.extras ?? 0,
    extraType: ball.extra_type ?? ball.extraType ?? 'none',
    totalRuns: ball.total_runs ?? ball.totalRuns ?? 0,
    wicket: Boolean(ball.wicket),
    wicketType: ball.wicket_type ?? ball.wicketType ?? null,
    wicketPlayer: ball.wicket_player ?? ball.wicketPlayer ?? null,
    legalDelivery: Boolean(ball.legal_delivery ?? ball.legalDelivery),
  };

  const aiLine = await generateAiText({
    systemPrompt:
      'You are a crisp cricket commentator. Write exactly ONE short sentence (max 18 words) describing ONLY the supplied delivery JSON. NEVER invent stats, scores, overs, milestones, or events not in the JSON.',
    userPrompt: `Delivery data: ${JSON.stringify(factPayload)}`,
    temperature: 0.3,
    maxTokens: 60,
  });

  if (!aiLine) {
    return { commentary: fallback, source: 'fallback' };
  }

  const normalized = aiLine
    .replace(/\s+/g, ' ')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();

  if (!normalized) {
    return { commentary: fallback, source: 'fallback' };
  }

  // Enforce a single concise line (max 220 chars) without cutting player initials like "R. Sharma"
  const sentenceEnd = normalized.search(/(?<!\b[A-Z])[.!?](?:\s|$)/);
  const firstSentence =
    sentenceEnd >= 0 ? normalized.slice(0, sentenceEnd + 1) : normalized;
  const finalLine = firstSentence.slice(0, 220).trim();

  return {
    commentary: finalLine || fallback,
    source: finalLine ? 'ai' : 'fallback',
  };
}

/**
 * Runs commentary generation asynchronously AFTER ball persistence & broadcast.
 * Persists the upgraded commentary and triggers an optional commentary update callback.
 */
export function scheduleCommentaryEnrichment(ball, onUpdated) {
  setImmediate(async () => {
    try {
      const { commentary, source } = await generateBallCommentary(ball);
      if (commentary === ball.commentary && source === ball.commentary_source) return;

      await query(
        `UPDATE balls
         SET commentary = $1, commentary_source = $2
         WHERE match_id = $3 AND seq = $4`,
        [commentary, source, ball.match_id, ball.seq]
      );

      if (typeof onUpdated === 'function') {
        onUpdated({
          matchId: ball.match_id,
          seq: ball.seq,
          commentary,
          commentary_source: source,
        });
      }
    } catch (err) {
      logger.warn('Async commentary update failed', {
        matchId: ball.match_id,
        seq: ball.seq,
        message: err.message,
      });
    }
  });
}
