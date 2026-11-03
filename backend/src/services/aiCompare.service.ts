/**
 * Dev/testing-only Groq vs Gemini comparison transport.
 *
 * This is NOT part of the student-facing AI path. llm.service.ts (the real
 * Groq integration) is untouched; this module has its own two independent
 * callers so that:
 *   - both providers receive byte-identical input (system, history, user),
 *   - latency, token usage and finish reason can be captured (llm.service
 *     discards them),
 *   - one provider failing can never affect the other, and nothing ever
 *     falls back or switches provider silently.
 *
 * Groq is reached exactly the way production reaches it: the same
 * XAI_BASE_URL / XAI_MODEL / XAI_API_KEY env vars and temperature. Gemini
 * uses the official REST endpoint (no SDK) and is configured only by
 * GEMINI_API_KEY + GEMINI_MODEL. API keys are read from the environment
 * per call, never stored, never returned, and scrubbed from error text.
 */

export type CompareProviderId = 'groq' | 'gemini';

export interface CompareMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CompareRequest {
  system: string;
  /** Prior turns, identical for both providers (empty for single-turn cases). */
  history: CompareMessage[];
  user: string;
  maxTokens: number;
  temperature: number;
}

export type CompareErrorKind =
  | 'not_configured'
  | 'invalid_key'
  | 'rate_limited'
  | 'timeout'
  | 'http_error'
  | 'bad_response'
  | 'network';

export interface CompareUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  /** Reasoning/"thinking" tokens when the provider reports them separately. */
  reasoningTokens: number | null;
  totalTokens: number | null;
}

export interface CompareResult {
  provider: CompareProviderId;
  model: string | null;
  ok: boolean;
  text: string | null;
  latencyMs: number;
  usage: CompareUsage | null;
  /** Provider's own finish reason ("stop", "length", "STOP", "MAX_TOKENS", ...). */
  finishReason: string | null;
  /** True when the provider says the output was cut off by the token limit. */
  truncated: boolean;
  /** USD estimate; null unless the operator supplied prices via env (never guessed). */
  estimatedCostUsd: number | null;
  error?: string;
  errorKind?: CompareErrorKind;
}

// Read per call; COMPARE_TIMEOUT_MS overrides (used by tests). Reasoning models are slower than production chat's 20s budget.
export const compareTimeoutMs = () => Number(process.env.COMPARE_TIMEOUT_MS) || 45000;

class CompareCallError extends Error {
  constructor(public kind: CompareErrorKind, message: string) {
    super(message);
  }
}

// --- configuration (read per call so tests/env changes take effect) --------

function groqConfig() {
  return {
    apiKey: process.env.XAI_API_KEY,
    baseUrl: process.env.XAI_BASE_URL || 'https://api.x.ai/v1',
    model: process.env.XAI_MODEL || 'grok-3',
  };
}

function geminiConfig() {
  return {
    apiKey: process.env.GEMINI_API_KEY,
    // Deliberately NO default model: the model must be chosen from Google's
    // current model list and set explicitly in GEMINI_MODEL.
    model: process.env.GEMINI_MODEL,
    baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
  };
}

export function getProviderStatus(): Record<CompareProviderId, { configured: boolean; model: string | null }> {
  const g = groqConfig();
  const m = geminiConfig();
  return {
    groq: { configured: Boolean(g.apiKey), model: g.apiKey ? g.model : null },
    gemini: { configured: Boolean(m.apiKey && m.model), model: m.model || null },
  };
}

// --- helpers ---------------------------------------------------------------

/** Remove any occurrence of the secret (and key-looking query params) from text that may be logged or returned. */
export function redactSecrets(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join('[REDACTED]');
  return out.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

// The abort signal comes from runProvider and spans the request AND the body
// read - unlike the headers-only window in production's callXai.
async function guardedFetch(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal });
  } catch (err) {
    if (signal.aborted) throw new CompareCallError('timeout', `Request timed out after ${compareTimeoutMs()}ms`);
    throw new CompareCallError('network', `Network error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function statusToError(provider: string, status: number, detail: string): CompareCallError {
  const snippet = detail.slice(0, 300);
  if (status === 429) return new CompareCallError('rate_limited', `${provider} rate limited (HTTP 429): ${snippet}`);
  if (status === 401 || status === 403) return new CompareCallError('invalid_key', `${provider} rejected the API key or access (HTTP ${status}). Check the key and that it is enabled for this API: ${snippet}`);
  if (status === 400 && /api key|API_KEY_INVALID/i.test(detail)) return new CompareCallError('invalid_key', `${provider} says the API key is invalid (HTTP 400): ${snippet}`);
  return new CompareCallError('http_error', `${provider} API error HTTP ${status}: ${snippet}`);
}

function costFromEnv(provider: CompareProviderId, usage: CompareUsage | null): number | null {
  // Prices are NEVER assumed. The operator may set USD-per-1M-token prices
  // after reading the provider's current pricing page.
  const key = provider.toUpperCase();
  const inP = Number(process.env[`${key}_PRICE_INPUT_PER_M`]);
  const outP = Number(process.env[`${key}_PRICE_OUTPUT_PER_M`]);
  if (!usage || !process.env[`${key}_PRICE_INPUT_PER_M`] || !process.env[`${key}_PRICE_OUTPUT_PER_M`] || !Number.isFinite(inP) || !Number.isFinite(outP)) return null;
  if (usage.inputTokens == null || usage.outputTokens == null) return null;
  // Reasoning tokens are billed as output by providers that report them separately.
  const out = usage.outputTokens + (usage.reasoningTokens ?? 0);
  return (usage.inputTokens * inP + out * outP) / 1_000_000;
}

// --- Groq (OpenAI-compatible chat completions) ------------------------------

async function callGroq(req: CompareRequest, signal: AbortSignal): Promise<Omit<CompareResult, 'latencyMs' | 'estimatedCostUsd' | 'provider'>> {
  const cfg = groqConfig();
  if (!cfg.apiKey) throw new CompareCallError('not_configured', 'XAI_API_KEY (the Groq key) is not set.');

  const res = await guardedFetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: 'system', content: req.system }, ...req.history, { role: 'user', content: req.user }],
      max_tokens: req.maxTokens,
      temperature: req.temperature,
    }),
  }, signal);
  try {
    if (!res.ok) throw statusToError('Groq', res.status, await res.text().catch(() => ''));
    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
    };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new CompareCallError('bad_response', 'Groq response contained no message content');
    const finish = data.choices?.[0]?.finish_reason ?? null;
    const reasoning = data.usage?.completion_tokens_details?.reasoning_tokens ?? null;
    const completion = data.usage?.completion_tokens ?? null;
    return {
      model: cfg.model,
      ok: true,
      text,
      // Groq's completion_tokens INCLUDES reasoning tokens; split them out so
      // outputTokens means the same thing as Gemini's candidatesTokenCount.
      usage: data.usage
        ? { inputTokens: data.usage.prompt_tokens ?? null, outputTokens: completion != null && reasoning != null ? completion - reasoning : completion, reasoningTokens: reasoning, totalTokens: data.usage.total_tokens ?? null }
        : null,
      finishReason: finish,
      truncated: finish === 'length',
    };
  } catch (err) {
    if (err instanceof CompareCallError) throw err;
    if (signal.aborted) throw new CompareCallError('timeout', `Request timed out after ${compareTimeoutMs()}ms`);
    throw new CompareCallError('bad_response', `Groq response could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// --- Gemini (official REST generateContent) --------------------------------

async function callGemini(req: CompareRequest, signal: AbortSignal): Promise<Omit<CompareResult, 'latencyMs' | 'estimatedCostUsd' | 'provider'>> {
  const cfg = geminiConfig();
  if (!cfg.apiKey) throw new CompareCallError('not_configured', 'GEMINI_API_KEY is not set.');
  if (!cfg.model) throw new CompareCallError('not_configured', 'GEMINI_MODEL is not set. Pick a current model from Google\'s model list and set it explicitly.');

  const res = await guardedFetch(`${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: 'POST',
    // Key goes in a header, never in the URL, so it cannot leak via URL logging.
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: req.system }] },
      contents: [
        ...req.history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        { role: 'user', parts: [{ text: req.user }] },
      ],
      generationConfig: { temperature: req.temperature, maxOutputTokens: req.maxTokens },
    }),
  }, signal);
  try {
    if (!res.ok) throw statusToError('Gemini', res.status, await res.text().catch(() => ''));
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number };
    };
    const cand = data.candidates?.[0];
    // Exclude thought-summary parts so only the answer is compared.
    const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
    if (!text.trim()) {
      const why = data.promptFeedback?.blockReason ? `blocked (${data.promptFeedback.blockReason})` : `no text (finishReason=${cand?.finishReason ?? 'unknown'})`;
      throw new CompareCallError('bad_response', `Gemini response contained ${why}`);
    }
    const u = data.usageMetadata;
    return {
      model: cfg.model,
      ok: true,
      text,
      usage: u ? { inputTokens: u.promptTokenCount ?? null, outputTokens: u.candidatesTokenCount ?? null, reasoningTokens: u.thoughtsTokenCount ?? null, totalTokens: u.totalTokenCount ?? null } : null,
      finishReason: cand?.finishReason ?? null,
      truncated: cand?.finishReason === 'MAX_TOKENS',
    };
  } catch (err) {
    if (err instanceof CompareCallError) throw err;
    if (signal.aborted) throw new CompareCallError('timeout', `Request timed out after ${compareTimeoutMs()}ms`);
    throw new CompareCallError('bad_response', `Gemini response could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// --- public API -------------------------------------------------------------

/**
 * Runs ONE provider. Never throws: every failure becomes a CompareResult with
 * ok=false and an understandable, secret-free error. No retry, no fallback.
 */
export async function runProvider(provider: CompareProviderId, req: CompareRequest): Promise<CompareResult> {
  const started = Date.now();
  const secrets = [process.env.XAI_API_KEY, process.env.GEMINI_API_KEY];
  // One controller + timer spans the request AND the body read.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), compareTimeoutMs());
  try {
    const partial = provider === 'groq' ? await callGroq(req, controller.signal) : await callGemini(req, controller.signal);
    const result: CompareResult = { provider, ...partial, latencyMs: Date.now() - started, estimatedCostUsd: null };
    result.estimatedCostUsd = costFromEnv(provider, result.usage);
    return result;
  } catch (err) {
    const kind: CompareErrorKind = err instanceof CompareCallError ? err.kind : 'network';
    const message = err instanceof Error ? err.message : String(err);
    return {
      provider,
      model: provider === 'groq' ? groqConfig().model : geminiConfig().model || null,
      ok: false,
      text: null,
      latencyMs: Date.now() - started,
      usage: null,
      finishReason: null,
      truncated: false,
      estimatedCostUsd: null,
      error: redactSecrets(message, secrets),
      errorKind: kind,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Sends the SAME request to the chosen providers concurrently; each result is independent. */
export async function runComparison(req: CompareRequest, providers: CompareProviderId[] = ['groq', 'gemini']): Promise<CompareResult[]> {
  return Promise.all(providers.map((p) => runProvider(p, req)));
}
