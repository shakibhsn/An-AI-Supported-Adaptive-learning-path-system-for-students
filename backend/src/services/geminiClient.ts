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

import fs from 'fs';
import path from 'path';
import { AiCallError, CircuitBreaker, ConcurrencyGate, RequestRateLimiter, RetryPolicy, classifyHttpStatus, parseRetryAfter, withRetry } from './aiReliability';
import { logEvent } from '../utils/logger';
import { geminiDailyLimit, isDailyQuota429, markGeminiDailyExhausted, takeGeminiDaily } from './geminiDailyBudget';

export interface GeminiRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  /** Ask for a JSON response (responseMimeType). */
  json?: boolean;
  requestId?: string;
  /** Optional (additive; the Advisor leaves all of these unset and keeps its defaults). Used by the optional Groq->Gemini fallback in llm.service. */
  task?: string;
  /** Earlier turns of the conversation; 'assistant' turns are sent with Gemini's 'model' role. */
  history?: { role: 'user' | 'assistant'; content: string }[];
  /** Per-call limits so a fallback never outlives the caller's own deadline. */
  attemptTimeoutMs?: number;
  policy?: RetryPolicy;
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
/** Provider-wide Gemini request budget per minute (all Gemini features together; independent of Groq's GROQ_RPM_LIMIT). 0 = unlimited. */
export const geminiRpm = new RequestRateLimiter(process.env.GEMINI_RPM_LIMIT !== undefined && process.env.GEMINI_RPM_LIMIT !== '' ? Number(process.env.GEMINI_RPM_LIMIT) : 10);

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

// --- verification record (written only by scripts/verifyGemini.ts after one real successful call) ---------------------------------
// Lives here (not in advisor.service) so both the Advisor and the optional Groq->Gemini fallback can require it without an import cycle.
export interface GeminiVerificationRecord { ok: boolean; model: string; verifiedAt: string; latencyMs?: number }
export function geminiVerificationFilePath(): string {
  return process.env.GEMINI_VERIFICATION_FILE || path.join(__dirname, '../../.runtime/gemini-verification.json');
}
export function readGeminiVerification(): GeminiVerificationRecord | null {
  try { return JSON.parse(fs.readFileSync(geminiVerificationFilePath(), 'utf8')) as GeminiVerificationRecord; } catch { return null; }
}
/** True only when the CURRENT GEMINI_MODEL has a successful verification record. */
/**
 * Gemini Adaptive Learning Intelligence is ON only when ALL hold: GEMINI_ADVISOR_ENABLED=true, a key + model are set, and the CURRENT model
 * has a successful verification record. Used by the Adaptive Learning (Advisor) feature and by the learning-plan / progress-analysis routing.
 */
export function geminiAdaptiveGate(): { ready: true } | { ready: false; reason: 'flag_off' | 'not_configured' | 'unverified' } {
  if (process.env.GEMINI_ADVISOR_ENABLED !== 'true') return { ready: false, reason: 'flag_off' };
  if (!isGeminiConfigured()) return { ready: false, reason: 'not_configured' };
  if (!isGeminiVerified()) return { ready: false, reason: 'unverified' };
  return { ready: true };
}

export function isGeminiVerified(): boolean {
  const rec = readGeminiVerification();
  return !!rec && rec.ok === true && rec.model === geminiConfig().model;
}

export async function callGemini(req: GeminiRequest): Promise<GeminiResponse> {
  const cfg = geminiConfig();
  if (!cfg.apiKey) throw new AiCallError('not_configured', 'GEMINI_API_KEY is not set.');
  if (!cfg.model) throw new AiCallError('not_configured', 'GEMINI_MODEL is not set.');
  const started = Date.now();
  let attempts = 0;
  const task = req.task || 'advisor';
  const attemptTimeoutMs = req.attemptTimeoutMs ?? ATTEMPT_TIMEOUT_MS;
  const policy = req.policy ?? POLICY;

  try {
    if (!geminiRpm.tryTake(0)) throw new AiCallError('busy', 'Gemini request budget for this minute is used up');
    const response = await gate.run(async () => {
      breaker.guard();
      return withRetry(async (attempt, remainingMs) => {
        attempts = attempt + 1;
        const timeoutMs = Math.min(attemptTimeoutMs, Math.max(1000, remainingMs));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          // Free Tier safeguard: every real request (retries included) is counted, and none is sent once the day's budget is used up
          if (!takeGeminiDaily()) throw new AiCallError('quota_exhausted', `Gemini daily request limit (${geminiDailyLimit()}) reached; no more requests until the next Pacific-time day.`);
          let res: Response;
          try {
            res = await fetch(`${cfg.baseUrl}/models/${encodeURIComponent(cfg.model as string)}:generateContent`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey as string },
              body: JSON.stringify({
                system_instruction: { parts: [{ text: req.system }] },
                contents: [...(req.history ?? []).map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })), { role: 'user', parts: [{ text: req.user }] }],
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
          if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            // HTTP 429: a DAILY quota is gone -> stop at once and for the rest of the day; a per-minute limit stays a retryable rate limit
            if (res.status === 429 && isDailyQuota429(errBody)) {
              markGeminiDailyExhausted();
              throw new AiCallError('quota_exhausted', 'Gemini daily quota exhausted (HTTP 429); no more requests until the next Pacific-time day.', 429);
            }
            throw classifyHttpStatus('Gemini', res.status, errBody, parseRetryAfter(res.headers.get('retry-after')));
          }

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
          logEvent('info', 'ai.call', { requestId: req.requestId, task, provider: 'gemini', model: result.model, attempts: result.attempts, latencyMs: result.latencyMs, finishReason: result.finishReason, inputTokens: result.usage?.inputTokens, outputTokens: result.usage?.outputTokens });
          return result;
        } finally {
          clearTimeout(timer);
        }
      }, policy, {
        onRetry: ({ attempt, delayMs, error }) => logEvent('warn', 'ai.retry', { requestId: req.requestId, task, provider: 'gemini', attempt: attempt + 1, delayMs, kind: error.kind, status: error.status }),
      });
    });
    breaker.recordSuccess();
    return response;
  } catch (err) {
    if (err instanceof AiCallError) {
      if (HEALTH_FAILURES.has(err.kind)) breaker.recordFailure();
      else if (err.kind !== 'busy' && err.kind !== 'circuit_open') breaker.recordSuccess();
      logEvent('warn', 'ai.call_failed', { requestId: req.requestId, task, provider: 'gemini', model: cfg.model, kind: err.kind, status: err.status, attempts, latencyMs: Date.now() - started });
    }
    throw err;
  }
}
