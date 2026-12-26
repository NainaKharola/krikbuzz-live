import { generateAiText, isAiConfigured } from './aiProvider.js';

/**
 * Documented deterministic safety blocklist used when AI moderation is
 * unconfigured, times out, or returns an unparseable response.
 * Also runs as a fast pre-screen against obvious abuse/spam.
 */
const BLOCKED_PATTERNS = [
  /\b(fuck|shit|bitch|bastard|asshole|dickhead|motherfucker|cunt)\b/i,
  /\b(kill yourself|kys|i will kill you|die you)\b/i,
  /\b(idiot|moron|stupid loser|retard)\b/i,
  /(.)\1{10,}/i, // Extreme character spam (e.g., "aaaaaaaaaaaa")
];

const SPAM_URL_REGEX = /(https?:\/\/|www\.|bit\.ly\/|t\.me\/)/i;

export function runFallbackModeration(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty.', source: 'fallback' };
  }
  if (cleaned.length > 400) {
    return { allowed: false, reason: 'Message exceeds 400 character limit.', source: 'fallback' };
  }
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        allowed: false,
        reason: 'Message blocked by safety filter (abusive language or spam).',
        source: 'fallback',
      };
    }
  }
  if (SPAM_URL_REGEX.test(cleaned)) {
    return {
      allowed: false,
      reason: 'Links are not permitted in live fan chat.',
      source: 'fallback',
    };
  }
  return { allowed: true, reason: null, source: 'fallback' };
}

/**
 * Moderates a fan chat message before database persistence.
 * Explicitly returns `source: 'ai'` ONLY when an external AI provider answered,
 * and `source: 'fallback'` whenever deterministic fallback rules made the decision.
 */
export async function moderateChatMessage(text) {
  const fallbackResult = runFallbackModeration(text);
  if (!fallbackResult.allowed) {
    return fallbackResult;
  }

  if (!isAiConfigured()) {
    return fallbackResult; // source: 'fallback' (never claims AI ran)
  }

  const aiResponse = await generateAiText({
    systemPrompt:
      'You are a strict content moderator for a live cricket fan chat. Reply ONLY with JSON: {"allowed":true,"reason":""} or {"allowed":false,"reason":"short reason"}. Block harassment, slurs, profanity, threats, hate speech, sexual content, and spam. Allow friendly sports banter and cheering.',
    userPrompt: `Moderate this fan message: ${JSON.stringify(String(text))}`,
    temperature: 0,
    maxTokens: 80,
    responseFormat: { type: 'json_object' },
  });

  if (!aiResponse) {
    // AI timed out or errored — clearly report fallback source
    return fallbackResult;
  }

  try {
    const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : aiResponse);
    if (typeof parsed.allowed === 'boolean') {
      return {
        allowed: parsed.allowed,
        reason: parsed.allowed ? null : parsed.reason || 'Message flagged by AI moderation.',
        source: 'ai',
      };
    }
  } catch {
    // Unparseable AI reply — fall back honestly
  }

  return fallbackResult;
}
