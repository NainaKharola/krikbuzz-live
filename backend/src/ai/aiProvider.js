import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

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
 * Calls the configured LLM provider with a strict timeout.
 * Returns the generated text string, or null when unconfigured / timed out / errored.
 */
export async function generateAiText({ systemPrompt, userPrompt, temperature = 0.2, maxTokens = 160 }) {
  const provider = getActiveAiProviderName();
  if (provider === 'none') return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), env.aiTimeoutMs);

  try {
    if (provider === 'groq') {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.groqApiKey}`,
        },
        body: JSON.stringify({
          model: env.groqModel,
          temperature,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        logger.warn('Groq API returned non-OK status', { status: response.status });
        return null;
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      return text || null;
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
        logger.warn('Gemini API returned non-OK status', { status: response.status });
        return null;
      }

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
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
