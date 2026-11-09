/**
 * Provider-agnostic reliability primitives for AI calls: error classification,
 * bounded retry with exponential backoff + full jitter under a total deadline,
 * a bounded-concurrency gate, and a circuit breaker.
 *
 * Everything here is pure/injectable (sleep, rng, clock) so it can be unit
 * tested deterministically with zero API usage. Nothing here chooses or
 * switches providers - callers decide that explicitly.
 */

export type AiErrorKind =
  | 'not_configured'
  | 'invalid_key'
  | 'bad_request'
  | 'rate_limited'
  | 'unavailable' // HTTP 503
  | 'server_error' // HTTP 500/502/504
  | 'timeout'
  | 'network'
  | 'bad_response'
  | 'truncated_json'
  | 'busy' // local concurrency gate full / waited too long
  | 'circuit_open';

const RETRYABLE: ReadonlySet<AiErrorKind> = new Set<AiErrorKind>(['rate_limited', 'unavailable', 'server_error', 'timeout', 'network']);

export class AiCallError extends Error {
  readonly retryable: boolean;
  constructor(public kind: AiErrorKind, message: string, public status?: number, public retryAfterMs?: number) {
    super(message);
    this.name = 'AiCallError';
    this.retryable = RETRYABLE.has(kind);
  }
}

/** Parses a Retry-After header: delta-seconds or HTTP date. Returns ms, capped at maxMs. */
export function parseRetryAfter(value: string | null | undefined, maxMs = 15000, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.min(maxMs, Math.max(0, secs * 1000));
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.min(maxMs, Math.max(0, date - now));
  return undefined;
}

export function classifyHttpStatus(provider: string, status: number, detail: string, retryAfterMs?: number): AiCallError {
  const snippet = detail.replace(/\s+/g, ' ').slice(0, 200);
  if (status === 429) return new AiCallError('rate_limited', `${provider} rate limited (HTTP 429): ${snippet}`, status, retryAfterMs);
  if (status === 401 || status === 403) return new AiCallError('invalid_key', `${provider} rejected the API key or access (HTTP ${status})`, status);
  if (status === 400 && /api key|API_KEY_INVALID/i.test(detail)) return new AiCallError('invalid_key', `${provider} says the API key is invalid (HTTP 400)`, status);
  if (status === 503) return new AiCallError('unavailable', `${provider} temporarily unavailable (HTTP 503): ${snippet}`, status, retryAfterMs);
  if (status >= 500) return new AiCallError('server_error', `${provider} server error (HTTP ${status}): ${snippet}`, status, retryAfterMs);
  return new AiCallError('bad_request', `${provider} rejected the request (HTTP ${status}): ${snippet}`, status);
}

/** Student-safe code for an error kind. Raw provider text is never sent to clients. */
export function clientCodeFor(kind: AiErrorKind | undefined): 'AI_BUSY' | 'AI_RATE_LIMITED' | 'AI_TIMEOUT' | 'AI_UNAVAILABLE' {
  switch (kind) {
    case 'busy':
    case 'circuit_open':
      return 'AI_BUSY';
    case 'rate_limited':
      return 'AI_RATE_LIMITED';
    case 'timeout':
      return 'AI_TIMEOUT';
    default:
      return 'AI_UNAVAILABLE';
  }
}

// --- retry with exponential backoff + full jitter -----------------------------

export interface RetryPolicy {
  /** Retries AFTER the first attempt (so total attempts = maxRetries + 1). */
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Total wall-clock budget across all attempts and waits. */
  deadlineMs: number;
}

export interface RetryDeps {
  sleep: (ms: number) => Promise<void>;
  rng: () => number;
  now: () => number;
  onRetry?: (info: { attempt: number; delayMs: number; error: AiCallError }) => void;
}

const defaultDeps: RetryDeps = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  rng: Math.random,
  now: Date.now,
};

/** Full jitter: uniform in [0, min(maxDelay, base * 2^attempt)], but never below a server-provided Retry-After (still capped). */
export function backoffDelay(attempt: number, policy: RetryPolicy, rng: () => number, retryAfterMs?: number): number {
  const ceiling = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** attempt);
  const jittered = Math.floor(rng() * ceiling);
  return retryAfterMs != null ? Math.min(policy.maxDelayMs, Math.max(jittered, retryAfterMs)) : jittered;
}

/**
 * Runs fn, retrying only AiCallErrors marked retryable. fn receives the attempt
 * index and the milliseconds left in the total deadline (use it to size the
 * per-attempt timeout). Gives up - rethrowing the last error - when attempts
 * are exhausted or the next wait would overrun the deadline.
 */
export async function withRetry<T>(fn: (attempt: number, remainingMs: number) => Promise<T>, policy: RetryPolicy, deps: Partial<RetryDeps> = {}): Promise<T> {
  const d = { ...defaultDeps, ...deps };
  const start = d.now();
  for (let attempt = 0; ; attempt++) {
    const remaining = policy.deadlineMs - (d.now() - start);
    try {
      return await fn(attempt, Math.max(0, remaining));
    } catch (err) {
      if (!(err instanceof AiCallError) || !err.retryable || attempt >= policy.maxRetries) throw err;
      const delay = backoffDelay(attempt, policy, d.rng, err.retryAfterMs);
      if (d.now() - start + delay >= policy.deadlineMs) throw err; // not enough budget left for another attempt
      d.onRetry?.({ attempt, delayMs: delay, error: err });
      await d.sleep(delay);
    }
  }
}

// --- requests-per-minute limit --------------------------------------------------

/**
 * Sliding-window request limiter for ONE provider account (Groq counts requests per minute across the whole key). tryTake() never waits: a caller
 * that cannot be served now gets 'busy' immediately and uses its own fallback, instead of sending a request the provider would reject with 429 and
 * then waiting to retry. reserve(n) keeps n requests per window for interactive features (chat) so grading cannot use the whole minute.
 */
export class RequestRateLimiter {
  private stamps: number[] = [];
  constructor(private perMinute: number, private now: () => number = Date.now) {}
  get limit() { return this.perMinute; }
  used(): number { const t = this.now(); while (this.stamps.length && t - this.stamps[0] >= 60000) this.stamps.shift(); return this.stamps.length; }
  tryTake(reserve = 0): boolean {
    if (!(this.perMinute > 0)) return true;            // 0 / unset = no limit
    if (this.used() >= this.perMinute - reserve) return false;
    this.stamps.push(this.now()); return true;
  }
}

// --- bounded concurrency ------------------------------------------------------

/** At most `max` in flight; up to `maxQueue` waiters, each waiting at most `maxWaitMs`; otherwise a clear 'busy' error. */
export class ConcurrencyGate {
  private active = 0;
  private waiters: { grant: () => void; timer: NodeJS.Timeout }[] = [];

  constructor(private max: number, private maxQueue: number, private maxWaitMs: number) {}

  get inFlight() { return this.active; }
  get queued() { return this.waiters.length; }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve();
    }
    if (this.waiters.length >= this.maxQueue) return Promise.reject(new AiCallError('busy', 'AI service is busy (queue full)'));
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        grant: () => { clearTimeout(waiter.timer); resolve(); },
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          reject(new AiCallError('busy', 'AI service is busy (waited too long for a slot)'));
        }, this.maxWaitMs),
      };
      this.waiters.push(waiter);
    });
  }

  private release() {
    const next = this.waiters.shift();
    if (next) next.grant(); // hand the slot over directly; active count unchanged
    else this.active--;
  }
}

// --- circuit breaker ----------------------------------------------------------

/**
 * Opens after `failureThreshold` consecutive failures; while open, calls fail
 * fast ('circuit_open') until `cooldownMs` passes, then one probe is allowed
 * (half-open). Only genuine provider-health failures should be recorded.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private probing = false;

  constructor(private failureThreshold: number, private cooldownMs: number, private now: () => number = Date.now) {}

  get state(): 'closed' | 'open' | 'half_open' {
    if (this.openedAt === null) return 'closed';
    return this.now() - this.openedAt >= this.cooldownMs ? 'half_open' : 'open';
  }

  /** Throws 'circuit_open' if calls should be rejected right now. */
  guard(): void {
    const s = this.state;
    if (s === 'closed') return;
    if (s === 'half_open' && !this.probing) { this.probing = true; return; }
    throw new AiCallError('circuit_open', 'AI provider temporarily disabled after repeated failures');
  }

  recordSuccess(): void { this.failures = 0; this.openedAt = null; this.probing = false; }

  recordFailure(): void {
    this.probing = false;
    this.failures++;
    if (this.failures >= this.failureThreshold || this.openedAt !== null) this.openedAt = this.now();
  }
}

/** Runs `fn` over items with at most `limit` concurrent calls, preserving result order. */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
