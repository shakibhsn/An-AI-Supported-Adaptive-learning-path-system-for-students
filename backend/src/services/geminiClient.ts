/**
 * Product Gemini client (REST, official generateContent endpoint, no SDK).
 *
 * Independent of the Groq path: its own concurrency gate, circuit breaker and
 * retry policy, configured only by GEMINI_API_KEY + GEMINI_MODEL. The model is
 * never defaulted - it must be set explicitly (and verified, see
 * advisor.service.ts). The key is sent in a header, never in the URL, and never
 * logged or returned.
 *
 * This module only talks to Gemini. It never falls back to another provider;
 * that decision belongs to the caller and is explicit (advisor.service.ts).
 */

import { AiCallError, CircuitBreaker, ConcurrencyGate, RetryPolicy, classifyHttpStatus, parseRetryAfter, withRetry } from './aiReliability';
import { logEvent } from '../utils/logger';

export interface GeminiRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  /** Ask for a JSON response (responseMimeType). */
  json?: boolean;
  requestId?: string;
}

export interface GeminiResponse {
  text: string;
  truncated: boolean;
  finishReason: string | null;
  model: string;
  attempts: number;
  latencyMs: number;
  usage: { inputTokens: number | null; outputTokens: number | null; reasoningTokens: number | null } | null;
}

const ATTEMPT_TIMEOUT_MS = Number(process.env.GEMINI_ATTEMPT_TIMEOUT_MS) || 20000;
const POLICY: RetryPolicy = { maxRetries: 1, baseDelayMs: 1000, maxDelayMs: 4000, deadlineMs: Number(process.env.GEMINI_DEADLINE_MS) || 30000 };

const gate = new ConcurrencyGate(Number(process.env.GEMINI_MAX_CONCURRENT) || 2, Number(process.env.GEMINI_MAX_QUEUE) || 5, 8000);
const breaker = new CircuitBreaker(Number(process.env.GEMINI_BREAKER_FAILURES) || 3, Number(process.env.GEMINI_BREAKER_COOLDOWN_MS) || 60000);
const HEALTH_FAILURES = new Set(['timeout', 'unavailable', 'server_error', 'network']);

export function geminiConfig() {
  return {
    apiKey: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL,
    baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
  };
}

export function isGeminiConfigured(): boolean {
  const c = geminiConfig();
  return Boolean(c.apiKey && c.model);
}

export function geminiBreakerState() { return breaker.state; }

export async function callGemini(req: GeminiRequest): Promise<GeminiResponse> {
  const cfg = geminiConfig();
  if (!cfg.apiKey) throw new AiCallError('not_configured', 'GEMINI_API_KEY is not set.');
  if (!cfg.model) throw new AiCallError('not_configured', 'GEMINI_MODEL is not set.');
  const started = Date.now();
  let attempts = 0;

  try {
    const response = await gate.run(async () => {
      breaker.guard();
      return withRetry(async (attempt, remainingMs) => {
        attempts = attempt + 1;
        const timeoutMs = Math.min(ATTEMPT_TIMEOUT_MS, Math.max(1000, remainingMs));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          let res: Response;
          try {
            res = await fetch(`${cfg.baseUrl}/models/${encodeURIComponent(cfg.model as string)}:generateContent`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey as string },
              body: JSON.stringify({
                system_instruction: { parts: [{ text: req.system }] },
                contents: [{ role: 'user', parts: [{ text: req.user }] }],
                generationConfig: {
                  temperature: req.temperature ?? 0.4,
                  maxOutputTokens: req.maxTokens,
                  ...(req.json ? { responseMimeType: 'application/json' } : {}),
                },
              }),
              signal: controller.signal,
            });
          } catch (err) {
            if (controller.signal.aborted) throw new AiCallError('timeout', `Gemini request timed out after ${timeoutMs}ms`);
            throw new AiCallError('network', `Gemini network error: ${err instanceof Error ? err.message : String(err)}`);
          }
          if (!res.ok) throw classifyHttpStatus('Gemini', res.status, await res.text().catch(() => ''), parseRetryAfter(res.headers.get('retry-after')));

          let data: {
            candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
            promptFeedback?: { blockReason?: string };
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
          };
          try {
            data = (await res.json()) as typeof data;
          } catch {
            if (controller.signal.aborted) throw new AiCallError('timeout', `Gemini response timed out after ${timeoutMs}ms`);
            throw new AiCallError('bad_response', 'Gemini response was not valid JSON');
          }
          const cand = data.candidates?.[0];
          const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
          if (!text.trim()) {
            const why = data.promptFeedback?.blockReason ? `blocked (${data.promptFeedback.blockReason})` : `no text (finishReason=${cand?.finishReason ?? 'unknown'})`;
            throw new AiCallError('bad_response', `Gemini response contained ${why}`);
          }
          const u = data.usageMetadata;
          const result: GeminiResponse = {
            text,
            truncated: cand?.finishReason === 'MAX_TOKENS',
            finishReason: cand?.finishReason ?? null,
            model: cfg.model as string,
            attempts: attempt + 1,
            latencyMs: Date.now() - started,
            usage: u ? { inputTokens: u.promptTokenCount ?? null, outputTokens: u.candidatesTokenCount ?? null, reasoningTokens: u.thoughtsTokenCount ?? null } : null,
          };
          logEvent('info', 'ai.call', { requestId: req.requestId, task: 'advisor', provider: 'gemini', model: result.model, attempts: result.attempts, latencyMs: result.latencyMs, finishReason: result.finishReason, inputTokens: result.usage?.inputTokens, outputTokens: result.usage?.outputTokens });
          return result;
        } finally {
          clearTimeout(timer);
        }
      }, POLICY, {
        onRetry: ({ attempt, delayMs, error }) => logEvent('warn', 'ai.retry', { requestId: req.requestId, task: 'advisor', provider: 'gemini', attempt: attempt + 1, delayMs, kind: error.kind, status: error.status }),
      });
    });
    breaker.recordSuccess();
    return response;
  } catch (err) {
    if (err instanceof AiCallError) {
      if (HEALTH_FAILURES.has(err.kind)) breaker.recordFailure();
      else if (err.kind !== 'busy' && err.kind !== 'circuit_open') breaker.recordSuccess();
      logEvent('warn', 'ai.call_failed', { requestId: req.requestId, task: 'advisor', provider: 'gemini', model: cfg.model, kind: err.kind, status: err.status, attempts, latencyMs: Date.now() - started });
    }
    throw err;
  }
}
