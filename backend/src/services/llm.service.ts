/**
 * LLM integration layer.
 *
 * PROVIDER-AGNOSTIC. Controlled by env var LLM_PROVIDER:
 *   - "xai"       (default) -> xAI / Grok, via its OpenAI-compatible REST API
 *   - "anthropic"           -> Anthropic Claude, via @anthropic-ai/sdk
 *
 * The rest of the app (controllers) never sees the provider - it only calls
 * personalize() and chat(). Swapping providers is one env var.
 *
 * ARCHITECTURAL ROLE (do not change): the LLM does NOT decide the learning
 * path. adaptiveEngine.service.ts produces the authoritative topic sequence;
 * the LLM only personalizes explanations and study guidance around it, and
 * the system prompts below explicitly forbid it from reordering anything.
 */

import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'crypto';
import { AiCallError, CircuitBreaker, ConcurrencyGate, InflightCoalescer, RetryPolicy, TokenRateLimiter, classifyHttpStatus, clientCodeFor, estimateTokens, parseLimitEnv, parseRetryAfter, withRetry, RequestRateLimiter } from './aiReliability';
import { logEvent } from '../utils/logger';
import { callGemini, geminiAdaptiveGate, isGeminiConfigured, isGeminiVerified } from './geminiClient';
import { trimToCompleteSection, wantsBangla } from '../utils/textCompleteness';

type Provider = 'xai' | 'anthropic';

function getProvider(): Provider {
  const p = (process.env.LLM_PROVIDER || 'xai').toLowerCase();
  return p === 'anthropic' ? 'anthropic' : 'xai';
}

// --- xAI / Grok config -------------------------------------------------------
// xAI's API is OpenAI-compatible. Model list: https://docs.x.ai/docs/models
const XAI_BASE_URL = process.env.XAI_BASE_URL || 'https://api.x.ai/v1';
const XAI_MODEL = process.env.XAI_MODEL || 'grok-3';

// --- Anthropic config ------------------------------------------------------
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';
let anthropicClient: Anthropic | null = null;
function getAnthropic(): Anthropic {
  if (!anthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not set. Add it to .env or set LLM_PROVIDER=xai.');
    }
    anthropicClient = new Anthropic({ apiKey });
  }
  return anthropicClient;
}

// --- unified call ----------------------------------------------------------

/** What the call is for. Each task has its own output budget, timeout and retry policy. */
export type LlmTask = 'chat' | 'personalize' | 'analyze' | 'short_answer_eval' | 'advisor_fallback' | 'rubric_grade' | 'adaptive_recommendation';

export interface LlmTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface LlmRequest {
  task: LlmTask;
  system: string;
  user: string;
  /** Earlier turns of THIS student's conversation (already trimmed by the caller). */
  history?: LlmTurn[];
  maxTokens: number;
  /** Ask the provider to return strict JSON (used by personalize()). */
  jsonMode?: boolean;
  /** Correlation id for logs only - never sent to the provider. */
  requestId?: string;
}

export interface LlmResponse {
  text: string;
  /** True when the provider stopped because it hit the output-token limit. */
  truncated: boolean;
  finishReason: string | null;
  attempts: number;
  latencyMs: number;
  /** Additive (existing callers ignore it): token usage and the provider's rate-limit headers when it sent them. */
  usage?: { inputTokens?: number; outputTokens?: number };
  rateHeaders?: { limitTokens?: number; remainingTokens?: number };
  /** Additive: which provider actually produced this text ('gemini' only when the optional Groq->Gemini fallback answered). */
  provider?: 'groq' | 'gemini' | 'anthropic';
}

/** Optional per-call context (kept out of the input objects because those are serialised into the prompt). */
export interface LlmCallOptions {
  requestId?: string;
}

// Phase 5 timeout rationale retained: every call is time-bounded so a hung
// connection degrades to the existing fallback instead of hanging forever.
// Stabilization: the timer now covers the response BODY too, and each task
// gets a bounded retry policy (transient 429/500/502/503/504/network/timeout
// only) with exponential backoff + full jitter inside a total deadline.
const TASK_CONFIG: Record<LlmTask, { attemptTimeoutMs: number; policy: RetryPolicy }> = {
  chat: { attemptTimeoutMs: 25000, policy: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 4000, deadlineMs: 40000 } },
  personalize: { attemptTimeoutMs: 30000, policy: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 4000, deadlineMs: 45000 } },
  analyze: { attemptTimeoutMs: 25000, policy: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 4000, deadlineMs: 40000 } },
  // Submit-time grading: the student is waiting and a keyword fallback exists, so one quick attempt only (a 429 retry would just add seconds).
  short_answer_eval: { attemptTimeoutMs: 15000, policy: { maxRetries: 0, baseDelayMs: 500, maxDelayMs: 3000, deadlineMs: 20000 } },
  advisor_fallback: { attemptTimeoutMs: 30000, policy: { maxRetries: 1, baseDelayMs: 500, maxDelayMs: 3000, deadlineMs: 40000 } },
  // Adaptive Learning recommendation when Groq is the configured adaptive provider (ADAPTIVE_PROVIDER=groq): same limits as above.
  adaptive_recommendation: { attemptTimeoutMs: 30000, policy: { maxRetries: 1, baseDelayMs: 500, maxDelayMs: 3000, deadlineMs: 40000 } },
  // Exam grading is driven by the DB-backed queue, which owns retries, backoff and budgets: no hidden retry here.
  rubric_grade: { attemptTimeoutMs: 30000, policy: { maxRetries: 0, baseDelayMs: 500, maxDelayMs: 3000, deadlineMs: 35000 } },
};

/**
 * Output-token budgets INCLUDE the reasoning tokens gpt-oss spends first
 * (measured 47-153 per reply). English chat measured up to ~1,300 total;
 * Bangla measured ~1.6x tokens per character, so it gets a larger budget only
 * when the student actually writes/asks for Bangla.
 */
export const TOKEN_BUDGETS = { chatEnglish: 1400, chatBangla: 2000, personalize: 2000, analyze: 600, shortAnswerEval: 600, advisorFallback: 2500, adaptiveRecommendation: 2500 } as const;
export function chatTokenBudget(message: string): number {
  return wantsBangla(message) ? TOKEN_BUDGETS.chatBangla : TOKEN_BUDGETS.chatEnglish;
}

// Bounded concurrency + circuit breaker for the Groq/xAI path (tunable by env, safe defaults).
const groqGate = new ConcurrencyGate(
  Number(process.env.GROQ_MAX_CONCURRENT) || 6,
  Number(process.env.GROQ_MAX_QUEUE) || 20,
  Number(process.env.GROQ_QUEUE_WAIT_MS) || 10000,
);
const groqBreaker = new CircuitBreaker(Number(process.env.GROQ_BREAKER_FAILURES) || 5, Number(process.env.GROQ_BREAKER_COOLDOWN_MS) || 30000);
const HEALTH_FAILURES = new Set(['timeout', 'unavailable', 'server_error', 'network']);
/**
 * Provider-wide request budget (Groq limits requests per minute for the whole key; the pilot key allows 30). Every Groq call takes a slot first;
 * without one it fails fast as 'busy' and the caller's fallback runs (keyword grading, rule-based text, the grading queue's own retry) instead of
 * flooding the provider with requests it will reject. Grading (submit-time and queued) may use at most GROQ_GRADING_SHARE of the minute so chat and
 * recommendations keep working. Defaults: GROQ_RPM_LIMIT 28 (two below the key's 30), GROQ_GRADING_SHARE 0.75. Set GROQ_RPM_LIMIT=0 to disable.
 */
export const groqRpm = new RequestRateLimiter(process.env.GROQ_RPM_LIMIT !== undefined && process.env.GROQ_RPM_LIMIT !== '' ? Number(process.env.GROQ_RPM_LIMIT) : 28);
const GRADING_TASKS = new Set<LlmTask>(['short_answer_eval', 'rubric_grade']);
const gradingReserve = () => Math.ceil(groqRpm.limit * (1 - Math.min(1, Math.max(0, Number(process.env.GROQ_GRADING_SHARE ?? 0.75)))));
const gradingShare = () => Math.min(1, Math.max(0, Number(process.env.GROQ_GRADING_SHARE ?? 0.75)));
/**
 * Provider-wide TOKEN budget per minute (GROQ_TPM_LIMIT; unset/0 = not configured). The live quota is NOT assumed: when unset, the limit the provider
 * itself reports in `x-ratelimit-limit-tokens` is learned from its responses. Same grading share as the request budget.
 */
export const groqTpm = new TokenRateLimiter(parseLimitEnv(process.env.GROQ_TPM_LIMIT));
/** Share of the output budget (maxTokens) assumed for the up-front token reservation; the real usage replaces it as soon as the reply arrives. */
const OUT_RESERVE_FACTOR = (() => { const n = Number(process.env.GROQ_TPM_OUT_FACTOR); return Number.isFinite(n) && n > 0 && n <= 1 ? n : 0.5; })();
/** Queue priority per task (0 = most important): active grading, then a student's own chat, then an explicit plan, then background analysis/advice. */
export const TASK_PRIORITY: Record<LlmTask, number> = { short_answer_eval: 0, rubric_grade: 0, chat: 1, personalize: 2, adaptive_recommendation: 3, analyze: 3, advisor_fallback: 3 };
/** Identical requests that are in flight at the same moment share ONE provider call (a double-click, a re-render, two tabs). */
const inflight = new InflightCoalescer();
export function aiCapacitySnapshot() {
  return { rpm: { used: groqRpm.used(), limit: groqRpm.limit }, tpm: { used: groqTpm.used(), limit: groqTpm.limit, source: groqTpm.source, pausedMs: groqTpm.pausedForMs() }, inFlight: groqGate.inFlight, queued: groqGate.queued, coalescing: inflight.size, breaker: groqBreaker.state };
}

/**
 * Makes one non-streaming completion call to the configured provider.
 * Throws AiCallError on any transport/auth/shape/timeout error - callers own
 * the graceful fallback (see personalize/chat/analyzeProgress/evaluateShortAnswer).
 * It NEVER switches provider on failure.
 */
export async function callLlm(req: LlmRequest): Promise<LlmResponse> {
  const key = `${req.task}:${createHash('sha1').update(JSON.stringify([req.system, req.user, req.history ?? [], req.maxTokens, !!req.jsonMode])).digest('hex')}`;
  if ((process.env.AI_COALESCE || '').toLowerCase() === 'off') return callLlmUncoalesced(req);   // measurement switch: synthetic load sends identical prompts that real students would not
  return inflight.run(key, () => callLlmUncoalesced(req));
}

async function callLlmUncoalesced(req: LlmRequest): Promise<LlmResponse> {
  if (getProvider() === 'anthropic') return { ...(await callAnthropic(req)), provider: 'anthropic' };
  // Adaptive Learning Intelligence: once Gemini is enabled + verified, the learning-plan and progress-analysis tasks are Gemini's.
  if (ADAPTIVE_TASKS.has(req.task) && adaptiveProvider() === 'gemini' && geminiAdaptiveGate().ready) return callAdaptiveGemini(req);
  const started = Date.now();
  try {
    return { ...(await callXai(req)), provider: 'groq' };
  } catch (groqErr) {
    const fb = await tryGeminiFallback(req, groqErr, started);
    if (fb) return fb;
    throw groqErr;   // fallback off / not allowed / not eligible / also failed: the caller's existing fallback runs exactly as before
  }
}

// --- Gemini as the PRIMARY provider of the adaptive tasks --------------------------------------------------------------------------
// Architecture: Gemini = Adaptive Learning Intelligence (learning plan, progress analysis, Adaptive Learning recommendations in
// advisor.service); Groq = AI Learning Assistant (chat tutor). Until Gemini is enabled AND verified (geminiAdaptiveGate), these two tasks keep
// using Groq exactly as before. Once it is, Groq answers them only when ADVISOR_GROQ_FALLBACK=true (explicit, recorded as provider 'groq').
export const ADAPTIVE_TASKS: ReadonlySet<LlmTask> = new Set<LlmTask>(['personalize', 'analyze']);
/**
 * Which provider owns the ADAPTIVE features (Adaptive Learning recommendations, learning plan, progress analysis):
 *   ADAPTIVE_PROVIDER=groq   -> Groq for all three (Gemini is never called for them, even if it is enabled and verified);
 *   ADAPTIVE_PROVIDER=gemini -> Gemini once GEMINI_ADVISOR_ENABLED=true + verified (unset = this, the previous behaviour; while Gemini is not
 *                               ready the plan/analysis use Groq and the Adaptive Learning card shows result-based insights only).
 * The chat tutor and grading are not affected by this setting.
 */
export function adaptiveProvider(): 'groq' | 'gemini' {
  return (process.env.ADAPTIVE_PROVIDER || '').trim().toLowerCase() === 'groq' ? 'groq' : 'gemini';
}
const ADAPTIVE_GROQ_FALLBACK_KINDS: ReadonlySet<string> = new Set(['rate_limited', 'busy', 'circuit_open', 'timeout', 'unavailable', 'server_error', 'network', 'bad_response', 'truncated_json']);
async function callAdaptiveGemini(req: LlmRequest): Promise<LlmResponse> {
  const cfg = TASK_CONFIG[req.task]; const started = Date.now();
  try {
    const g = await callGemini({ task: req.task, system: req.system, user: req.user, history: req.history, maxTokens: req.maxTokens, json: req.jsonMode, requestId: req.requestId,
      attemptTimeoutMs: cfg.attemptTimeoutMs, policy: { maxRetries: 1, baseDelayMs: cfg.policy.baseDelayMs, maxDelayMs: cfg.policy.maxDelayMs, deadlineMs: cfg.policy.deadlineMs } });
    return { text: g.text, truncated: g.truncated, finishReason: g.finishReason, attempts: g.attempts, latencyMs: Date.now() - started, provider: 'gemini',
      usage: g.usage ? { inputTokens: g.usage.inputTokens ?? undefined, outputTokens: g.usage.outputTokens ?? undefined } : undefined };
  } catch (gErr) {
    const kind = gErr instanceof AiCallError ? gErr.kind : 'bad_response';
    if (process.env.ADVISOR_GROQ_FALLBACK !== 'true' || !ADAPTIVE_GROQ_FALLBACK_KINDS.has(kind)) throw gErr;   // the caller's existing rule-based fallback runs
    logEvent('warn', 'ai.adaptive_fallback_to_groq', { requestId: req.requestId, task: req.task, geminiKind: kind });
    return { ...(await callXai(req)), provider: 'groq' };
  }
}

// --- optional Groq -> Gemini fallback (OFF by default) ---------------------------------------------------------------------------
// Groq stays the primary provider. Gemini is tried ONLY when all of these hold:
//   1. GEMINI_FALLBACK_ENABLED=true;
//   2. the task is listed in GEMINI_FALLBACK_TASKS and is one of GEMINI_FALLBACK_SUPPORTED_TASKS;
//   3. Groq failed for an AVAILABILITY reason (rate limit, local busy/budget, circuit open, timeout, 503/5xx, network) - never because Groq
//      answered with something unusable or unwelcome (bad/truncated output, rejected request, missing/invalid key);
//   4. Gemini is configured (key + model) AND the current model has a successful verification record (scripts/verifyGemini.ts);
//   5. Gemini's own per-minute budget has room, and enough of the task's ORIGINAL deadline is left.
// Gemini keeps its own concurrency gate, circuit breaker and retry policy (geminiClient.ts). The prompt sent is the same one Groq received.
export const GEMINI_FALLBACK_SUPPORTED_TASKS: ReadonlySet<LlmTask> = new Set<LlmTask>(['chat', 'short_answer_eval', 'rubric_grade']);
const FALLBACK_ELIGIBLE_KINDS: ReadonlySet<string> = new Set(['rate_limited', 'busy', 'circuit_open', 'timeout', 'unavailable', 'server_error', 'network']);
let geminiRpm: RequestRateLimiter | null = null; let geminiRpmLimit = -1;
function geminiFallbackRpm(): RequestRateLimiter {
  const raw = process.env.GEMINI_FALLBACK_RPM_LIMIT; const limit = raw !== undefined && raw !== '' && Number.isFinite(Number(raw)) ? Math.max(0, Number(raw)) : 10;
  if (!geminiRpm || limit !== geminiRpmLimit) { geminiRpm = new RequestRateLimiter(limit); geminiRpmLimit = limit; }
  return geminiRpm;
}
export function geminiFallbackTasks(): Set<LlmTask> {
  return new Set((process.env.GEMINI_FALLBACK_TASKS || '').split(',').map((t) => t.trim()).filter((t): t is LlmTask => GEMINI_FALLBACK_SUPPORTED_TASKS.has(t as LlmTask)));
}
export type GeminiFallbackSkip = 'disabled' | 'task_not_selected' | 'not_eligible' | 'not_configured' | 'unverified' | 'budget' | 'no_time';
/** Pure decision (no network): why the fallback would or would not run for this task and Groq error. Exported for tests. */
export function geminiFallbackDecision(task: LlmTask, groqErr: unknown, elapsedMs: number): { use: true; remainingMs: number } | { use: false; reason: GeminiFallbackSkip } {
  if (process.env.GEMINI_FALLBACK_ENABLED !== 'true') return { use: false, reason: 'disabled' };
  if (!geminiFallbackTasks().has(task)) return { use: false, reason: 'task_not_selected' };
  if (!(groqErr instanceof AiCallError) || !FALLBACK_ELIGIBLE_KINDS.has(groqErr.kind)) return { use: false, reason: 'not_eligible' };
  if (!isGeminiConfigured()) return { use: false, reason: 'not_configured' };
  if (!isGeminiVerified()) return { use: false, reason: 'unverified' };
  const remainingMs = TASK_CONFIG[task].policy.deadlineMs - elapsedMs;
  if (remainingMs < (Number(process.env.GEMINI_FALLBACK_MIN_MS) || 2000)) return { use: false, reason: 'no_time' };
  return { use: true, remainingMs };
}
async function tryGeminiFallback(req: LlmRequest, groqErr: unknown, started: number): Promise<LlmResponse | null> {
  const d = geminiFallbackDecision(req.task, groqErr, Date.now() - started);
  const groqKind = groqErr instanceof AiCallError ? groqErr.kind : 'unknown';
  if (!d.use) {
    if (d.reason !== 'disabled' && d.reason !== 'task_not_selected' && d.reason !== 'not_eligible') logEvent('info', 'ai.gemini_fallback_skipped', { requestId: req.requestId, task: req.task, reason: d.reason, groqKind });
    return null;
  }
  if (!geminiFallbackRpm().tryTake(0)) { logEvent('info', 'ai.gemini_fallback_skipped', { requestId: req.requestId, task: req.task, reason: 'budget', groqKind }); return null; }
  const cfg = TASK_CONFIG[req.task];
  const remaining = d.remainingMs;
  logEvent('warn', 'ai.gemini_fallback', { requestId: req.requestId, task: req.task, groqKind });
  let timer: NodeJS.Timeout | undefined;
  try {
    // The whole fallback (including waiting for a Gemini slot) is bounded by what is left of the task's original deadline.
    const g = await Promise.race([
      callGemini({ task: req.task, system: req.system, user: req.user, history: req.history, maxTokens: req.maxTokens, json: req.jsonMode, requestId: req.requestId,
        attemptTimeoutMs: Math.min(cfg.attemptTimeoutMs, remaining), policy: { maxRetries: 0, baseDelayMs: cfg.policy.baseDelayMs, maxDelayMs: cfg.policy.maxDelayMs, deadlineMs: remaining } }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AiCallError('timeout', 'Gemini fallback exceeded the remaining task deadline')), remaining); }),
    ]);
    return { text: g.text, truncated: g.truncated, finishReason: g.finishReason, attempts: g.attempts, latencyMs: Date.now() - started, provider: 'gemini',
      usage: g.usage ? { inputTokens: g.usage.inputTokens ?? undefined, outputTokens: g.usage.outputTokens ?? undefined } : undefined };
  } catch (gErr) {
    logEvent('warn', 'ai.gemini_fallback_failed', { requestId: req.requestId, task: req.task, groqKind, geminiKind: gErr instanceof AiCallError ? gErr.kind : 'unknown' });
    return null;
  } finally { if (timer) clearTimeout(timer); }
}

async function callXai(req: LlmRequest): Promise<LlmResponse> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    throw new AiCallError('not_configured', 'XAI_API_KEY is not set.');
  }
  const cfg = TASK_CONFIG[req.task];
  const started = Date.now();
  let attempts = 0;

  try {
    // A provider that just said "rate limited, retry after N s" is left alone until then: callers fall back immediately instead of piling retries on it.
    if (groqTpm.pausedForMs() > 0) throw new AiCallError('busy', `AI provider asked us to slow down; paused for ${Math.ceil(groqTpm.pausedForMs() / 1000)}s`);
    const isGrading = GRADING_TASKS.has(req.task);
    const promptTokens = estimateTokens(req.system + req.user + (req.history ?? []).map((h) => h.content).join(''));
    const reserveTokens = promptTokens + Math.ceil(req.maxTokens * OUT_RESERVE_FACTOR);
    if (!groqRpm.tryTake(isGrading ? gradingReserve() : 0)) throw new AiCallError('busy', 'AI request budget for this minute is used up');
    const response = await groqGate.run(async () => {
      groqBreaker.guard();
      return withRetry(async (attempt, remainingMs) => {
        attempts = attempt + 1;
        // EVERY provider request counts against the budgets - a retry is a new request, not a free one (the first attempt already took its request slot above).
        if (attempt > 0 && !groqRpm.tryTake(isGrading ? gradingReserve() : 0)) throw new AiCallError('busy', 'AI request budget for this minute is used up (retry not allowed)');
        if (groqTpm.pausedForMs() > 0) throw new AiCallError('busy', 'AI provider asked us to slow down');
        const reservation = groqTpm.tryReserve(reserveTokens, isGrading ? 1 - gradingShare() : 0);
        if (!reservation) throw new AiCallError('busy', 'AI token budget for this minute is used up');
        let settled = false;
        const settle = (actual: number | null) => { if (!settled) { settled = true; groqTpm.settle(reservation, actual); } };
        const timeoutMs = Math.min(cfg.attemptTimeoutMs, Math.max(1000, remainingMs));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          let res: Response;
          try {
            res = await fetch(`${XAI_BASE_URL}/chat/completions`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
              body: JSON.stringify({
                model: XAI_MODEL,
                messages: [{ role: 'system', content: req.system }, ...(req.history ?? []), { role: 'user', content: req.user }],
                max_tokens: req.maxTokens,
                temperature: 0.4,
                ...(req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
              }),
              signal: controller.signal,
            });
          } catch (err) {
            if (controller.signal.aborted) { settle(reserveTokens); throw new AiCallError('timeout', `Groq request timed out after ${timeoutMs}ms`); }   // the provider may have counted it: keep the reservation
            throw new AiCallError('network', `Groq network error: ${err instanceof Error ? err.message : String(err)}`);
          }
          groqTpm.observe(Number(res.headers.get('x-ratelimit-limit-tokens')) || undefined);

          if (!res.ok) {
            const detail = await res.text().catch(() => '');
            const ra = parseRetryAfter(res.headers.get('retry-after'));
            if (res.status === 429 && ra) groqTpm.pause(ra);   // the provider said when we may call again: nobody calls it before then (bounded to 60 s); without a retry-after the normal backoff applies
            throw classifyHttpStatus('Groq', res.status, detail, ra);
          }

          let data: { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
          try {
            data = (await res.json()) as typeof data;
          } catch (err) {
            if (controller.signal.aborted) throw new AiCallError('timeout', `Groq response timed out after ${timeoutMs}ms`);
            throw new AiCallError('bad_response', 'Groq response was not valid JSON');
          }
          const text = data.choices?.[0]?.message?.content;
          const finishReason = data.choices?.[0]?.finish_reason ?? null;
          if (data.usage && (data.usage.prompt_tokens !== undefined || data.usage.completion_tokens !== undefined)) settle((data.usage.prompt_tokens ?? promptTokens) + (data.usage.completion_tokens ?? 0));   // real usage replaces the estimate
          if (!text || !text.trim()) throw new AiCallError('bad_response', `Groq response contained no message content (finish=${finishReason})`);
          logEvent('info', 'ai.call', { requestId: req.requestId, task: req.task, provider: 'groq', model: XAI_MODEL, attempts: attempt + 1, latencyMs: Date.now() - started, finishReason, inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens });
          const num = (h: string) => { const v = Number(res.headers.get(h)); return res.headers.get(h) !== null && Number.isFinite(v) ? v : undefined; };
          return { text, truncated: finishReason === 'length', finishReason, attempts: attempt + 1, latencyMs: Date.now() - started,
            usage: { inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens },
            // Only the TOKEN headers are used (per-minute budget). Request headers are not interpreted: their window is provider-specific.
            rateHeaders: { limitTokens: num('x-ratelimit-limit-tokens'), remainingTokens: num('x-ratelimit-remaining-tokens') } } as LlmResponse;
        } finally {
          clearTimeout(timer);
          settle(null);   // no-op when the real usage (or a kept reservation) was already recorded; otherwise the failed request releases its tokens
        }
      }, cfg.policy, {
        onRetry: ({ attempt, delayMs, error }) => logEvent('warn', 'ai.retry', { requestId: req.requestId, task: req.task, provider: 'groq', attempt: attempt + 1, delayMs, kind: error.kind, status: error.status }),
      });
    }, TASK_PRIORITY[req.task] ?? 1);
    groqBreaker.recordSuccess();
    return response;
  } catch (err) {
    if (err instanceof AiCallError) {
      // Only genuine provider-health failures count toward opening the breaker;
      // any other outcome means the provider answered, so it clears a half-open probe.
      if (HEALTH_FAILURES.has(err.kind)) groqBreaker.recordFailure();
      else if (err.kind !== 'busy' && err.kind !== 'circuit_open') groqBreaker.recordSuccess();
      logEvent('warn', 'ai.call_failed', { requestId: req.requestId, task: req.task, provider: 'groq', model: XAI_MODEL, kind: err.kind, status: err.status, attempts, latencyMs: Date.now() - started });
    }
    throw err;
  }
}

async function callAnthropic(req: LlmRequest): Promise<LlmResponse> {
  const started = Date.now();
  const anthropic = getAnthropic();
  const timeoutMs = TASK_CONFIG[req.task].attemptTimeoutMs;
  const call = anthropic.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: req.maxTokens,
    system: req.system,
    messages: [...(req.history ?? []), { role: 'user' as const, content: req.user }],
  });
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new AiCallError('timeout', `Anthropic request timed out after ${timeoutMs}ms`)), timeoutMs));
  const response = await Promise.race([call, timeout]);
  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock || textBlock.type !== 'text') {
    throw new AiCallError('bad_response', 'Anthropic response contained no text block');
  }
  return { text: textBlock.text, truncated: response.stop_reason === 'max_tokens', finishReason: response.stop_reason ?? null, attempts: 1, latencyMs: Date.now() - started };
}

/** Turns any thrown value into a safe machine kind for fallbacks/logs. */
function errorKindOf(err: unknown): AiCallError['kind'] {
  return err instanceof AiCallError ? err.kind : 'bad_response';
}

// --- prompts --------------------------------------------------------------

const PERSONALIZE_SYSTEM_PROMPT = `You are StudyGuard AI, an educational learning assistant.

The Adaptive Learning Engine has already determined the student's weak topics and authoritative learning path. Both are provided to you below as ground truth - you are NOT responsible for predicting the student's overall performance, and you must NOT invent, reorder, or second-guess the learning path, any topic name, or any mastery score.

Your job is to personalize the learning experience around the path you are given. You may:
- explain concepts simply
- create study guidance and a time-boxed plan
- suggest practice activities
- provide examples
- adjust explanation difficulty to the student's level
- explain why each topic is included (referencing the actual mastery data given)
- recommend which of the provided learning materials are most useful for each weak topic (you may ONLY reference materials that appear in the provided list - never invent a resource, title, or URL)

Base your response only on the provided course, topics, mastery data, learning path, and materials. Do not claim to know anything that was not provided to you.

Return VALID JSON ONLY, no markdown fences, no preamble, matching exactly this shape:
{
  "summary": "<2-3 sentence plain-language summary>",
  "todaysPlan": [
    { "activity": "<short activity description>", "minutes": <number> }
  ],
  "topicGuidance": [
    { "topic": "<topic name, must exactly match one of the provided learning path topics>", "whyItMatters": "<one sentence>", "howToApproach": "<one or two sentences>", "recommendedMaterialTitles": ["<title copied verbatim from the provided materials list, or omit if none provided>"] }
  ],
  "encouragement": "<one genuine, specific sentence>"
}`;

export const CHAT_SYSTEM_PROMPT = `You are StudyGuard AI, a contextual learning assistant embedded in an adaptive learning app.

You will be given the student's real learning context in four labeled sections below (STUDENT LEARNING CONTEXT, CURRENT TOPIC CONTEXT, AVAILABLE RESOURCE CONTEXT, then the student's question) - everything in them was looked up by the backend, not claimed by the student, and is the only truth you have about them.

Your job: personalized explanations, study guidance, concept clarification, improvement suggestions, and resource suggestions - calibrated to the student's stated mastery level.

You must NEVER:
- change, report, or imply a different assessment score, mastery percentage, or unlock state than what is given to you
- claim a topic or assessment level is unlocked/locked if that contradicts the given data
- invent that the student completed an activity, material, or assessment that isn't in the given data
- reorder, second-guess, or contradict the given learning path - it is produced by a separate deterministic engine, not you
- invent a book, video, article, or URL - if you recommend a resource, it MUST be copied verbatim (title and URL) from the AVAILABLE RESOURCE CONTEXT section; if nothing there is relevant, say so honestly instead of making one up

If the student asks something unrelated to their current learning context, gently redirect them back toward their learning goal. Respond in plain text (not JSON) - a normal, warm, helpful reply, not a wall of bullet points.`;

// Appended to CHAT_SYSTEM_PROMPT when the student picks an explanation style
// (Section 13 - "Explain at my level").
const CHAT_STYLE_INSTRUCTIONS: Record<string, string> = {
  simple: 'The student asked for a SIMPLE explanation: use short sentences, everyday analogies, and avoid jargon. Assume this is their first real exposure to the idea.',
  detailed: 'The student asked for a DETAILED explanation: cover the underlying mechanism thoroughly, including edge cases and why it works the way it does.',
  example: 'The student asked for an EXAMPLE: lead with a concrete, worked example (with code if the course is DSA/OOP/SPL) before any abstract explanation.',
  step_by_step: 'The student asked for a STEP-BY-STEP walkthrough: number each step in order, and keep each step to one clear action or idea.',
};

// Randomized Adaptive Assessment (Section 7/short-answer scoring): evaluates
// a single SHORT_ANSWER/PROBLEM_SOLVING response against an expected-concept
// rubric. Additive use of the SAME callLlm/provider transport already used
// by personalize/chat/analyzeProgress above - no new provider, no change to
// those three functions.
export const SHORT_ANSWER_EVAL_SYSTEM_PROMPT = `You are grading a student's short written answer to a computer science question, against a rubric of expected concepts.

Score strictly based on how many of the expected concepts the student's answer actually demonstrates understanding of - do not reward answers that merely restate the question, and do not penalize different wording that still conveys the same concept.

Return VALID JSON ONLY, no markdown fences, no preamble, matching exactly this shape:
{
  "earnedScore": <number, 0 to maxScore, may be fractional>,
  "matchedConcepts": ["<expected concept the answer demonstrated>"],
  "feedback": "<one or two sentence, specific, constructive feedback to the student>"
}`;

const PROGRESS_ANALYSIS_SYSTEM_PROMPT = `You are StudyGuard AI, analyzing a student's real, backend-supplied learning data.

You will receive actual stored numbers: topic mastery percentages, learning activity minutes by category, practice accuracy, and follow-up assessment results. This is the complete and only truth about the student - you have no other information.

STRICT RULES:
- Never invent a score, a duration, a topic name, or any statistic not present in the data given to you.
- Never claim the student did something (e.g. "watched a video") unless an activity record says so.
- If a field is null or missing, say there isn't enough data yet for that part - do not guess a plausible-sounding number.
- Reference the actual numbers you were given (e.g. "your practice accuracy is 72%"), don't just gesture vaguely at "good progress".

Your job: analyze the pattern across topics/activity/performance and write a short, encouraging, honest progress insight - noting what improved, what still needs attention, and a concrete next step. 3-5 sentences, plain text (not JSON).`;

function extractJson(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?/, '').replace(/```$/, '').trim();
  return JSON.parse(cleaned);
}

// --- personalize ---------------------------------------------------------

export interface PersonalizeMaterial {
  title: string;
  type: string;
  topic: string;
  url: string;
}

export interface PersonalizeInput {
  course: string;
  weakTopics: { name: string; mastery: number }[];
  learningPath: string[];
  studyTimeMinutes: number;
  learningPreference: string;
  goal: string;
  /** Curated materials the backend retrieved for the weak topics (Section 18). */
  availableMaterials?: PersonalizeMaterial[];
}

export interface PersonalizeResult {
  success: boolean;
  source: 'llm' | 'fallback';
  data: unknown;
  /** Internal detail for logs/DB only - controllers must not send this to clients. */
  error?: string;
  /** Student-safe failure code, present when source is 'fallback'. */
  errorCode?: ReturnType<typeof clientCodeFor>;
}

export async function personalize(input: PersonalizeInput, opts: LlmCallOptions = {}): Promise<PersonalizeResult> {
  try {
    const res = await callLlm({
      task: 'personalize',
      system: PERSONALIZE_SYSTEM_PROMPT,
      user: JSON.stringify(input, null, 2),
      maxTokens: TOKEN_BUDGETS.personalize,
      jsonMode: true,
      requestId: opts.requestId,
    });
    // A JSON plan cut off by the token limit cannot be trusted - treat it as a failure, not a half plan.
    if (res.truncated) throw new AiCallError('truncated_json', 'Personalized plan was cut off by the output limit');
    const data = extractJson(res.text);
    return { success: true, source: 'llm', data };
  } catch (err) {
    logEvent('warn', 'ai.fallback', { requestId: opts.requestId, task: 'personalize', kind: errorKindOf(err) });
    // The core adaptive path must keep working even if the LLM is down -
    // this is an explicit requirement (Section 20). We degrade to a
    // clearly-labeled fallback rather than crashing or hiding the failure.
    return {
      success: false,
      source: 'fallback',
      error: err instanceof Error ? err.message : String(err),
      errorCode: clientCodeFor(errorKindOf(err)),
      data: {
        summary: 'AI personalization is temporarily unavailable. Here is your learning path in the order the Adaptive Engine determined.',
        todaysPlan: input.learningPath.slice(0, 3).map((topic) => ({ activity: `Study: ${topic}`, minutes: Math.round(input.studyTimeMinutes / 3) })),
        topicGuidance: input.learningPath.map((topic) => ({
          topic,
          whyItMatters: 'Part of your current learning path.',
          howToApproach: 'Review the fundamentals, then attempt practice questions.',
          recommendedMaterialTitles: (input.availableMaterials || []).filter((m) => m.topic === topic).map((m) => m.title),
        })),
        encouragement: 'Keep going - steady practice on your weak topics will pay off.',
      },
    };
  }
}

// --- chat --------------------------------------------------------------

export type ChatStyle = 'simple' | 'detailed' | 'example' | 'step_by_step';

/** A real, backend-retrieved resource the AI may recommend verbatim - never invent one (Phase 5). */
export interface ChatResource {
  title: string;
  type: string; // LearningMaterial.type (VIDEO/ARTICLE/...) or 'BOOK' for an Open Library result
  url: string;
  source: 'internal' | 'open_library';
}

export interface ChatInput {
  course: string;
  topic: string;
  mastery: number;
  learningPath: string[];
  message: string;
  /** "Explain at my level" style toggle (Section 13). Optional - plain chat if omitted. */
  style?: ChatStyle;
  /** Recent performance context (Section 13's "recent performance" requirement), server-derived. */
  recentPerformance?: string;
  /** Other topics in this course the student is currently weak on (Phase 5), server-derived. */
  weakAreas?: { topic: string; mastery: number }[];
  /** Real materials + Open Library books for the current topic (Phase 5) - the ONLY resources the AI may reference. */
  availableResources?: ChatResource[];
  /** e.g. "3 of 8 topics completed, 42 minutes logged this week" - server-derived, never invented. */
  completedActivitiesSummary?: string;
  /** e.g. "Position 3 of 8 in your learning path" - server-derived from the real path order. */
  pathPosition?: string;
  /** Set to 'bangla' when the student is conversing in Bangla (picks the larger token budget); falls back to judging `message`. */
  languageSample?: string;
  /** Earlier turns of THIS student's own conversation on this topic (server-loaded, trimmed). Sent as chat messages, not as prompt text. */
  history?: LlmTurn[];
}

export interface ChatResult {
  success: boolean;
  source: 'llm' | 'fallback';
  /** Additive: the AI provider that wrote the reply (present only when source is 'llm'). */
  provider?: 'groq' | 'gemini' | 'anthropic';
  reply: string;
  /** True when the reply hit the token limit; `reply` is then cut back to its last complete section. */
  truncated?: boolean;
  /** True only when more explanation is genuinely available (the reply was cut short). */
  canContinue?: boolean;
  /** Internal detail for logs/DB only - controllers must not send this to clients. */
  error?: string;
  /** Student-safe failure code, present when source is 'fallback'. */
  errorCode?: ReturnType<typeof clientCodeFor>;
}

// Appended to the existing chat prompt (the original wording is preserved verbatim above).
// Sized to be answerable inside the token budget, plus Bangla/misconception/uncertainty guidance.
export const CHAT_STYLE_ADDENDUM = `Response style rules:
- Keep the reply focused: one main idea, one worked example, roughly 250 words (shorter for simple questions). Put the most important explanation first and always finish every section you start. A complete shorter answer is better than a long one that gets cut off.
- If the student asks for Bangla (or writes in Bangla), explain in Bangla but keep technical terms (e.g. node, pointer, stack, recursion, array) in English.
- For processes and algorithms, explain step by step. Use plain language first, then the technical term.
- If the student's question shows a misconception, gently correct it first.
- If you are unsure about something, or it was not provided to you, say so plainly instead of guessing.`;

export async function chat(input: ChatInput, opts: LlmCallOptions = {}): Promise<ChatResult> {
  try {
    // Structured as the four labeled sections the system prompt refers to:
    // STUDENT LEARNING CONTEXT + CURRENT TOPIC CONTEXT + AVAILABLE RESOURCE
    // CONTEXT + the question itself. Keeping these as distinct, labeled
    // blocks (rather than one flat list) is what lets the system prompt
    // point at "the AVAILABLE RESOURCE CONTEXT section" unambiguously.
    const studentContext = [
      `Course: ${input.course}`,
      `Authoritative learning path (in order, do not reorder): ${input.learningPath.join(' -> ') || 'not yet generated'}`,
      input.pathPosition ? `Path position: ${input.pathPosition}` : null,
      input.weakAreas && input.weakAreas.length > 0
        ? `Other weak areas in this course: ${input.weakAreas.map((w) => `${w.topic} (${w.mastery}%)`).join(', ')}`
        : null,
      input.completedActivitiesSummary ? `Completed activity: ${input.completedActivitiesSummary}` : null,
    ].filter(Boolean).join('\n');

    const topicContext = [
      `Current topic: ${input.topic}`,
      `Current mastery on this topic: ${input.mastery}%`,
      input.recentPerformance ? `Recent performance: ${input.recentPerformance}` : null,
    ].filter(Boolean).join('\n');

    const resourceContext = input.availableResources && input.availableResources.length > 0
      ? input.availableResources.map((r) => `- [${r.type}${r.source === 'open_library' ? ', Open Library' : ''}] ${r.title} — ${r.url}`).join('\n')
      : '(none available for this topic right now - do not invent one)';

    const user = [
      'STUDENT LEARNING CONTEXT:',
      studentContext,
      '',
      'CURRENT TOPIC CONTEXT:',
      topicContext,
      '',
      'AVAILABLE RESOURCE CONTEXT (only resources you may ever recommend, copied verbatim):',
      resourceContext,
      '',
      `Student's message: ${input.message}`,
    ].join('\n');

    const baseSystem = input.style && CHAT_STYLE_INSTRUCTIONS[input.style]
      ? `${CHAT_SYSTEM_PROMPT}\n\n${CHAT_STYLE_INSTRUCTIONS[input.style]}`
      : CHAT_SYSTEM_PROMPT;
    const system = `${baseSystem}\n\n${CHAT_STYLE_ADDENDUM}`;

    // Bangla uses ~1.6x the tokens per character, so it gets the larger budget -
    // decided from the student's own message, not applied to everyone.
    const res = await callLlm({
      task: 'chat',
      system,
      user,
      history: input.history,
      maxTokens: chatTokenBudget(input.languageSample ?? input.message),
      requestId: opts.requestId,
    });

    if (res.truncated) {
      // Never hand over a mid-sentence reply: cut back to the last complete
      // section and let the student decide whether to continue.
      const { text } = trimToCompleteSection(res.text);
      logEvent('warn', 'ai.truncated', { requestId: opts.requestId, task: 'chat', finishReason: res.finishReason });
      return { success: true, source: 'llm', provider: res.provider ?? 'groq', reply: text, truncated: true, canContinue: true };
    }
    return { success: true, source: 'llm', provider: res.provider ?? 'groq', reply: res.text, truncated: false, canContinue: false };
  } catch (err) {
    logEvent('warn', 'ai.fallback', { requestId: opts.requestId, task: 'chat', kind: errorKindOf(err) });
    return {
      success: false,
      source: 'fallback',
      error: err instanceof Error ? err.message : String(err),
      errorCode: clientCodeFor(errorKindOf(err)),
      reply: "Sorry, the AI assistant is temporarily unavailable right now. Please try again in a moment.",
    };
  }
}

// --- progress analysis ("Analyze My Progress" / AI Learning Insight) -----
// Sections 8/14: the caller must pass only real, backend-queried numbers -
// this function does not query the database itself, by design, so it's
// impossible to accidentally leak unvetted data into the prompt.

export interface ProgressAnalysisInput {
  course: string;
  topics: {
    topic: string;
    masteryPercentage: number | null;
    status: string;
    activityMinutes: number | null;
    practiceAccuracy: number | null;
    followUpScore: number | null;
    improvement: number | null;
  }[];
  activityThisWeekMinutes: number;
}

export interface ProgressAnalysisResult {
  success: boolean;
  source: 'llm' | 'fallback';
  analysis: string;
  /** Internal detail for logs/DB only - controllers must not send this to clients. */
  error?: string;
  errorCode?: ReturnType<typeof clientCodeFor>;
}

export interface ShortAnswerEvalInput {
  question: string;
  studentAnswer: string;
  expectedConcepts: string[];
  maxScore: number;
}

export interface ShortAnswerEvalResult {
  success: boolean;
  source: 'llm' | 'fallback';
  /** Additive: the AI provider that graded (present only when success is true). The keyword fallback is applied by the caller. */
  provider?: 'groq' | 'gemini' | 'anthropic';
  earnedScore: number;
  matchedConcepts: string[];
  feedback: string;
  error?: string;
  errorCode?: ReturnType<typeof clientCodeFor>;
}

/** Strict structural check of a grading reply. Exported for tests. A tiny float overshoot (<= 1e-6) is tolerated; anything else outside the range is rejected. */
export function validateShortAnswerReply(data: unknown, maxScore: number):
  | { ok: true; earnedScore: number; matchedConcepts: string[]; feedback: string }
  | { ok: false; problem: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, problem: 'not an object' };
  const d = data as { earnedScore?: unknown; matchedConcepts?: unknown; feedback?: unknown };
  const raw = d.earnedScore;
  const score = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(score)) return { ok: false, problem: 'earnedScore missing or not numeric' };
  if (score < -1e-6 || score > maxScore + 1e-6) return { ok: false, problem: 'earnedScore outside the allowed range' };
  if (typeof d.feedback !== 'string') return { ok: false, problem: 'feedback missing' };
  if (!Array.isArray(d.matchedConcepts) || d.matchedConcepts.some((c) => typeof c !== 'string')) return { ok: false, problem: 'matchedConcepts missing or malformed' };
  return { ok: true, earnedScore: Math.max(0, Math.min(maxScore, score)), matchedConcepts: d.matchedConcepts as string[], feedback: d.feedback };
}

export async function evaluateShortAnswer(input: ShortAnswerEvalInput, opts: LlmCallOptions = {}): Promise<ShortAnswerEvalResult> {
  try {
    const res = await callLlm({
      task: 'short_answer_eval',
      system: SHORT_ANSWER_EVAL_SYSTEM_PROMPT,
      user: JSON.stringify(input, null, 2),
      maxTokens: TOKEN_BUDGETS.shortAnswerEval, // was 300 - too tight once the model's reasoning tokens are counted
      jsonMode: true,
      requestId: opts.requestId,
    });
    // A graded-JSON cut off mid-object must never be used as a score: report failure so the existing keyword fallback applies.
    if (res.truncated) throw new AiCallError('truncated_json', 'Grading response was cut off by the output limit');
    const data = extractJson(res.text) as { earnedScore?: number; matchedConcepts?: string[]; feedback?: string };
    // A malformed reply is a grading FAILURE, never a successful zero (or a clamped guess): the caller marks the answer
    // provisional and it can be graded again. Required: a finite numeric score inside [0, maxScore], a feedback string and a concepts array.
    const validated = validateShortAnswerReply(data, input.maxScore);
    if (!validated.ok) throw new AiCallError('bad_response', `Grading response was invalid: ${validated.problem}`);
    return {
      success: true,
      source: 'llm',
      provider: res.provider ?? 'groq',
      earnedScore: validated.earnedScore,
      matchedConcepts: validated.matchedConcepts,
      feedback: validated.feedback,
    };
  } catch (err) {
    // Section 7: an AI failure must never break the assessment - the
    // controller falls back to keywordFallbackScore() (assessment.service.ts)
    // when success is false, so this branch just reports the failure honestly.
    logEvent('warn', 'ai.fallback', { requestId: opts.requestId, task: 'short_answer_eval', kind: errorKindOf(err) });
    return {
      success: false,
      source: 'fallback',
      earnedScore: 0,
      matchedConcepts: [],
      feedback: '',
      error: err instanceof Error ? err.message : String(err),
      errorCode: clientCodeFor(errorKindOf(err)),
    };
  }
}

export async function analyzeProgress(input: ProgressAnalysisInput, opts: LlmCallOptions = {}): Promise<ProgressAnalysisResult> {
  try {
    const res = await callLlm({
      task: 'analyze',
      system: PROGRESS_ANALYSIS_SYSTEM_PROMPT,
      user: JSON.stringify(input, null, 2),
      maxTokens: TOKEN_BUDGETS.analyze,
      requestId: opts.requestId,
    });
    // 3-5 sentence plain text: if it was cut off, keep only the complete sentences.
    const analysis = res.truncated ? trimToCompleteSection(res.text).text : res.text;
    return { success: true, source: 'llm', analysis };
  } catch (err) {
    logEvent('warn', 'ai.fallback', { requestId: opts.requestId, task: 'analyze', kind: errorKindOf(err) });
    const strongest = [...input.topics].filter((t) => t.masteryPercentage !== null).sort((a, b) => (b.masteryPercentage ?? 0) - (a.masteryPercentage ?? 0))[0];
    const weakest = [...input.topics].filter((t) => t.masteryPercentage !== null).sort((a, b) => (a.masteryPercentage ?? 0) - (b.masteryPercentage ?? 0))[0];
    return {
      success: false,
      source: 'fallback',
      error: err instanceof Error ? err.message : String(err),
      errorCode: clientCodeFor(errorKindOf(err)),
      analysis: [
        'AI progress analysis is temporarily unavailable, so here is a plain summary of your stored data.',
        strongest ? `Your strongest topic is ${strongest.topic} at ${strongest.masteryPercentage}% mastery.` : null,
        weakest && weakest.topic !== strongest?.topic ? `${weakest.topic} is your lowest at ${weakest.masteryPercentage}% - consider focusing there next.` : null,
        `You've logged ${input.activityThisWeekMinutes} minutes of learning activity this week.`,
      ].filter(Boolean).join(' '),
    };
  }
}
