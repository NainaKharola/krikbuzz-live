import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 10_000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 60_000;

let rateLimitedUntilMs = 0;

/**
 * Resets provider cooldown state (used in tests).
 */
export function resetAiProviderState() {
  rateLimitedUntilMs = 0;
}

/**
 * Returns remaining rate-limit cooldown in milliseconds (0 when ready).
 */
export function getRateLimitCooldownMs(nowMs = Date.now()) {
  return Math.max(0, rateLimitedUntilMs - nowMs);
}

/**
 * Returns true if the configured Groq model is a reasoning model that uses
 * internal reasoning tokens within `max_completion_tokens`.
 */
export function isGroqReasoningModel(modelName) {
  return /^(openai\/gpt-oss|deepseek-r1|qwen\/qwen3)/i.test(String(modelName || '').trim());
}

/**
 * Parses Retry-After header (seconds) into a bounded cooldown duration in ms.
 */
function parseRetryAfterMs(headerValue) {
  if (!headerValue) return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  const seconds = Number.parseFloat(String(headerValue).trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  }
  return Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.max(1000, Math.ceil(seconds * 1000)));
}

/**
 * Strips any accidental inline `<think>...</think>` tags from model output.
 */
function sanitizeModelOutput(raw) {
  if (typeof raw !== 'string') return null;
  const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  return stripped || null;
}

/**
 * Returns true if an external AI provider (Groq or Gemini) is configured with an API key.
 */
export function isAiConfigured() {
  if (env.aiProvider === 'groq' && env.groqApiKey) return true;
  if (env.aiProvider === 'gemini' && env.geminiApiKey) return true;
  return false;
}

export function getActiveAiProviderName() {
  if (env.aiProvider === 'groq' && env.groqApiKey) return 'groq';
  if (env.aiProvider === 'gemini' && env.geminiApiKey) return 'gemini';
  return 'none';
}

/**
 * Calls the configured LLM provider with a strict timeout and rate-limit cooldown.
 * Returns the generated text string, or null when unconfigured / cooling down /
 * timed out / rate-limited / errored. Never throws and never logs API keys.
 */
export async function generateAiText({
  systemPrompt,
  userPrompt,
  temperature = 0.2,
  maxTokens = 160,
  responseFormat = null,
}) {
  const provider = getActiveAiProviderName();
  if (provider === 'none') return null;

  const remainingCooldownMs = getRateLimitCooldownMs();
  if (remainingCooldownMs > 0) {
    logger.debug('Skipping AI request during rate-limit cooldown', {
      provider,
      remainingCooldownMs,
    });
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), env.aiTimeoutMs);

  try {
    if (provider === 'groq') {
      const reasoningModel = isGroqReasoningModel(env.groqModel);
      const body = {
        model: env.groqModel,
        temperature,
        max_completion_tokens: reasoningModel ? Math.max(maxTokens * 4, 512) : maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };

      if (reasoningModel) {
        // Use low reasoning effort and suppress separate reasoning output so
        // gpt-oss models respond quickly within AI_TIMEOUT_MS and keep content populated.
        // Never pass `reasoning_format` alongside `include_reasoning` (Groq returns 400).
        body.reasoning_effort = 'low';
        body.include_reasoning = false;
      }

      if (responseFormat) {
        body.response_format = responseFormat;
      }

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.groqApiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers?.get?.('retry-after');
          const cooldownMs = parseRetryAfterMs(retryAfter);
          rateLimitedUntilMs = Date.now() + cooldownMs;
          logger.warn('Groq API rate limited; entering cooldown', {
            status: 429,
            cooldownMs,
          });
        } else if (response.status === 401 || response.status === 403) {
          logger.warn('Groq API authentication failed (check GROQ_API_KEY)', {
            status: response.status,
          });
        } else {
          logger.warn('Groq API returned non-OK status', {
            status: response.status,
            model: env.groqModel,
          });
        }
        return null;
      }

      const data = await response.json();
      const choice = data?.choices?.[0];
      const text = sanitizeModelOutput(choice?.message?.content);
      if (!text) {
        logger.warn('Groq API returned empty content', {
          model: env.groqModel,
          finishReason: choice?.finish_reason || null,
        });
        return null;
      }
      return text;
    }

    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        env.geminiModel
      )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
          },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers?.get?.('retry-after');
          const cooldownMs = parseRetryAfterMs(retryAfter);
          rateLimitedUntilMs = Date.now() + cooldownMs;
          logger.warn('Gemini API rate limited; entering cooldown', {
            status: 429,
            cooldownMs,
          });
        } else {
          logger.warn('Gemini API returned non-OK status', { status: response.status });
        }
        return null;
      }

      const data = await response.json();
      const text = sanitizeModelOutput(data?.candidates?.[0]?.content?.parts?.[0]?.text);
      return text || null;
    }

    return null;
  } catch (err) {
    logger.warn('AI provider request failed; falling back deterministically', {
      provider,
      reason: err.name === 'AbortError' ? 'timeout' : err.message,
    });
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
