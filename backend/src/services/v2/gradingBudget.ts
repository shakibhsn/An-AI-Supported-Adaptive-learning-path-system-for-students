/**
 * Configurable grading budgets (pure; injectable clock). NOTHING here assumes any provider limit: every value is configuration with
 * deliberately low defaults, to be raised after the owner reads the real limits in the provider console.
 */
export interface GradingConfig {
  enabled: boolean; workerConcurrency: number; rpmBudget: number; tpmBudget: number;
  dailyRequestBudget: number | null; dailyTokenBudget: number | null; estTokensPerCall: number;
  maxAttempts: number; backoffBaseMs: number; backoffMaxMs: number; breakerFailures: number; breakerCooldownMs: number;
  leaseMs: number; autotune: boolean; minConfidence: number; disagreementRatio: number; sharedGateSlots: number;
}

const num = (v: string | undefined, d: number, min = 0): number => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= min ? n : d; };
const optNum = (v: string | undefined): number | null => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : null; };

export function loadGradingConfig(env: Record<string, string | undefined> = process.env): GradingConfig {
  const shared = Math.max(1, Math.floor(num(env.GROQ_MAX_CONCURRENT, 6, 1)));
  const wanted = Math.max(1, Math.floor(num(env.GRADING_WORKER_CONCURRENCY, 2, 1)));
  return {
    enabled: env.GRADING_ENABLED !== 'false',
    workerConcurrency: Math.max(1, Math.min(wanted, shared - 2)),            // never use the last 2 shared slots (interactive features keep working)
    rpmBudget: Math.max(1, Math.floor(num(env.GRADING_RPM_BUDGET, 15, 1))),
    tpmBudget: Math.max(1, Math.floor(num(env.GRADING_TPM_BUDGET, 6000, 1))),
    dailyRequestBudget: optNum(env.GRADING_DAILY_REQUEST_BUDGET), dailyTokenBudget: optNum(env.GRADING_DAILY_TOKEN_BUDGET),
    estTokensPerCall: Math.max(1, Math.floor(num(env.GRADING_EST_TOKENS_PER_CALL, 1100, 1))),
    maxAttempts: Math.max(1, Math.floor(num(env.GRADING_MAX_ATTEMPTS, 5, 1))),
    backoffBaseMs: num(env.GRADING_BACKOFF_BASE_MS, 2000), backoffMaxMs: num(env.GRADING_BACKOFF_MAX_MS, 120000),
    breakerFailures: Math.max(1, Math.floor(num(env.GRADING_BREAKER_FAILURES, 5, 1))), breakerCooldownMs: num(env.GRADING_BREAKER_COOLDOWN_MS, 60000),
    leaseMs: num(env.GRADING_JOB_LEASE_MS, 120000, 1000), autotune: env.GRADING_HEADER_AUTOTUNE !== 'false',
    minConfidence: Math.min(1, num(env.GRADING_MIN_CONFIDENCE, 0.6)), disagreementRatio: Math.min(1, num(env.GRADING_DISAGREEMENT_RATIO, 0.4)),
    sharedGateSlots: shared,
  };
}

/** Rolling-window limiter (sum of `cost` within the last `windowMs`). */
export class RollingWindow {
  private events: { t: number; cost: number }[] = [];
  constructor(public limit: number, private windowMs = 60000) {}
  private prune(now: number) { const cut = now - this.windowMs; while (this.events.length && this.events[0].t <= cut) this.events.shift(); }
  used(now: number): number { this.prune(now); return this.events.reduce((s, e) => s + e.cost, 0); }
  canTake(cost: number, now: number): boolean { return this.used(now) + cost <= this.limit; }
  take(cost: number, now: number): void { this.prune(now); this.events.push({ t: now, cost }); }
  /** Milliseconds until `cost` would fit (0 if it fits now; Infinity if cost can never fit). */
  waitMs(cost: number, now: number): number {
    if (cost > this.limit) return Infinity;
    this.prune(now); let used = this.events.reduce((s, e) => s + e.cost, 0);
    if (used + cost <= this.limit) return 0;
    for (const e of this.events) { used -= e.cost; if (used + cost <= this.limit) return Math.max(0, e.t + this.windowMs - now); }
    return this.windowMs;
  }
}

/** Exponential backoff with jitter; `retryAfterMs` (from a 429) wins when longer. `attempt` is 1-based (the attempt that just failed). */
export function backoffMs(attempt: number, cfg: Pick<GradingConfig, 'backoffBaseMs' | 'backoffMaxMs'>, rand: () => number = Math.random, retryAfterMs = 0): number {
  const exp = Math.min(cfg.backoffMaxMs, cfg.backoffBaseMs * 2 ** Math.max(0, attempt - 1));
  return Math.max(Math.round(exp * (0.75 + rand() * 0.5)), retryAfterMs);
}

/** Circuit breaker for the whole queue. */
export class Breaker {
  private fails = 0; private openUntil = 0; trips = 0;
  constructor(private threshold: number, private cooldownMs: number) {}
  isOpen(now: number): boolean { return now < this.openUntil; }
  success(): void { this.fails = 0; }
  failure(now: number): void { this.fails++; if (this.fails >= this.threshold) { this.openUntil = now + this.cooldownMs; this.fails = 0; this.trips++; } }
  retryAt(): number { return this.openUntil; }
}

/** Header-driven reduction: when the provider reports less headroom than our budget, lower the budget (never raises it). */
export function autotuneBudget(current: number, reportedRemaining: number | null, reportedLimit: number | null): number {
  if (reportedLimit && reportedLimit > 0 && current > reportedLimit) return Math.max(1, Math.floor(reportedLimit * 0.7));
  if (reportedRemaining !== null && reportedRemaining <= 0) return Math.max(1, Math.floor(current * 0.8));
  return current;
}
