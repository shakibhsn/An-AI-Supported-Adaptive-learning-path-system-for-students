/**
 * Asynchronous grading queue (DB-backed) and human review queue. Submit never calls a model: it enqueues one job per written answer.
 * A worker claims due jobs with FOR UPDATE SKIP LOCKED, respects configurable RPM/TPM/concurrency budgets, retries with backoff,
 * pauses on a circuit breaker, and sends anything uncertain or exhausted to NEEDS_REVIEW with PROVISIONAL marks. Nothing is ever lost.
 *
 * Daily token budget (GRADING_DAILY_TOKEN_BUDGET, optional). Ledger = GradingEvent rows (no schema change):
 *   TOKEN_RESERVE {key, day, tokens}  written in the SAME transaction that claims a job, under a Postgres advisory lock, after reading what is already charged;
 *   TOKEN_SETTLE  {key, day, total, inputTokens, outputTokens, usageMissing, released, outcome}  written when that call finishes.
 * key = jobId:attempt (one provider call). Charged tokens for a day = for each key, the SETTLE total if present, else the RESERVE estimate.
 * A call is started only if charged + estimate <= budget, so concurrent workers/processes cannot overdraw (the lock serialises check+reserve).
 * Missing usage is never treated as zero: the estimate stays charged (usageMissing=true). A call is released (0) only when it certainly consumed
 * nothing (429, shared gate busy, not configured, or no call was made). Timeouts, 5xx and unparsable replies keep the estimate (or the real usage when known).
 * The day is the UTC calendar day, the same convention as the daily request budget. Overshoot is bounded by estimation error of the calls in flight.
 */
import { Clock, SqlClient, fail, iso, newId, systemClock } from './sql';
import { Breaker, GradingConfig, RollingWindow, autotuneBudget, backoffMs } from './gradingBudget';
import { GradingProvider, ProviderError, TokenUsage } from './gradingProvider';
import { combineGrades, gradeDeterministic, Rubric } from './rubric';
import type { Actor } from './questionBank.service';

export type AttemptKind = 'COURSE' | 'TESTING';
const col = (k: AttemptKind) => (k === 'COURSE' ? '"courseAttemptId"' : '"testingAttemptId"');

export interface JobSeed { questionVersionId: string; answerText: string; maxMarks: number }

export async function logEvent(tx: SqlClient, clock: Clock, jobId: string, event: string, detail?: unknown, actorId?: string | null): Promise<void> {
  await tx.query(`INSERT INTO "GradingEvent"(id,"jobId",at,event,"actorId",detail) VALUES ($1,$2,$3::timestamp,$4,$5,$6::jsonb)`, [newId(), jobId, iso(clock()), event, actorId ?? null, detail === undefined ? null : JSON.stringify(detail)]);
}

// ---------------------------------------------------------------- daily token budget (TPD)
/** Budget day = UTC calendar day of the given instant (same convention as the daily request budget). */
export const budgetDay = (t: Date): string => iso(t).slice(0, 10);
export interface TokenBudgetCtx { dailyTokens: number; estPerCall: number }
export interface ClaimInfo { tokenLimited: boolean; tokensUsed: number | null; tokensRemaining: number | null }

/** Tokens charged on a UTC day: per call key the reconciled actual (latest TOKEN_SETTLE) if there is one, else the reservation. One row per key, so duplicate events never double count. */
export async function tokensUsedOn(tx: SqlClient, day: string): Promise<number> {
  const r = await tx.query<{ used: number }>(`WITH r AS (SELECT DISTINCT ON (detail->>'key') detail->>'key' AS k, (detail->>'tokens')::int AS est FROM "GradingEvent" WHERE event='TOKEN_RESERVE' AND detail->>'day'=$1 ORDER BY detail->>'key', at),
    s AS (SELECT DISTINCT ON (detail->>'key') detail->>'key' AS k, (detail->>'total')::int AS tot FROM "GradingEvent" WHERE event='TOKEN_SETTLE' AND detail->>'day'=$1 ORDER BY detail->>'key', at DESC)
    SELECT COALESCE(sum(COALESCE(s.tot, r.est)),0)::int AS used FROM r LEFT JOIN s ON s.k=r.k`, [day]);
  return Number(r[0].used);
}

/** Reconciles one call's reservation with what the provider reported. Only numbers/keys are stored: never answers, keys or personal data. */
async function settleTokens(tx: SqlClient, d: { clock: Clock; cfg: { estTokensPerCall: number } }, job: { id: string; tokenKey?: string; tokenDay?: string }, o: { usage?: TokenUsage | null; release?: boolean; outcome: string }): Promise<void> {
  if (!job.tokenKey) return;                        // budget not enabled when this job was claimed
  const u = o.usage ?? undefined;
  let total = 0, usageMissing = false, released = false;
  if (o.release) { released = true; }
  else {
    const t = u?.totalTokens ?? (u && u.inputTokens !== undefined && u.outputTokens !== undefined ? u.inputTokens + u.outputTokens : undefined);
    if (typeof t === 'number' && Number.isFinite(t) && t > 0) total = Math.round(t);
    else { total = d.cfg.estTokensPerCall; usageMissing = true; }          // unknown or zero usage for a real call: keep charging the estimate
  }
  await logEvent(tx, d.clock, job.id, 'TOKEN_SETTLE', { key: job.tokenKey, day: job.tokenDay, total, inputTokens: u?.inputTokens ?? null, outputTokens: u?.outputTokens ?? null, usageMissing, released, outcome: o.outcome });
}
/** Failures that certainly consumed no tokens release their reservation; everything else (timeout, 5xx, unparsable reply, internal error) keeps it. */
const RELEASES_RESERVATION = new Set(['rate_limit', 'busy', 'not_configured']);

export interface DailyTokenState { enabled: boolean; used: number | null; remaining: number | null; exhausted: boolean; resetsAt: string }
/** For the student-facing grading status: is today's token budget used up (so queued answers wait for the next UTC day or a human reviewer)? */
export async function dailyTokenState(db: SqlClient, cfg: Pick<GradingConfig, 'dailyTokenBudget' | 'estTokensPerCall'>, now: Date = new Date()): Promise<DailyTokenState> {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  if (!cfg.dailyTokenBudget) return { enabled: false, used: null, remaining: null, exhausted: false, resetsAt: next.toISOString() };
  const used = await tokensUsedOn(db, budgetDay(now)), remaining = Math.max(0, cfg.dailyTokenBudget - used);
  return { enabled: true, used, remaining, exhausted: remaining < cfg.estTokensPerCall, resetsAt: next.toISOString() };
}

/** Idempotent: a repeated submit cannot create a second job for the same attempt+question (unique index + ON CONFLICT DO NOTHING). */
export async function enqueueJobs(tx: SqlClient, kind: AttemptKind, attemptId: string, seeds: JobSeed[], cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock): Promise<number> {
  let created = 0;
  for (const s of seeds) {
    const id = newId();
    const r = await tx.query<{ id: string }>(`INSERT INTO "AnswerGradingJob"(id,${col(kind)},"questionVersionId","answerText","maxMarks","maxAttempts","nextRunAt","createdAt")
      VALUES ($1,$2,$3,$4,$5,$6,$7::timestamp,$7::timestamp) ON CONFLICT (${col(kind)},"questionVersionId") DO NOTHING RETURNING id`, [id, attemptId, s.questionVersionId, s.answerText, s.maxMarks, cfg.maxAttempts, iso(clock())]);
    if (r.length) { created++; await logEvent(tx, clock, id, 'ENQUEUED'); }
  }
  return created;
}

export interface ClaimedJob { id: string; courseAttemptId: string | null; testingAttemptId: string | null; questionVersionId: string; answerText: string; maxMarks: number; attempts: number; maxAttempts: number; tokenKey?: string; tokenDay?: string }

export async function claimJobs(db: SqlClient, workerId: string, limit: number, now: Date, clock: Clock = systemClock, tb?: TokenBudgetCtx, info?: ClaimInfo): Promise<ClaimedJob[]> {
  if (limit <= 0) return [];
  return db.transaction(async (tx) => {
    const day = budgetDay(now);
    let take = limit;
    if (tb) {
      await tx.query(`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('grading_daily_token_budget'))) AS l`);   // the void result must not be selected (Prisma cannot read it)          // serialises check + reserve across workers/processes
      const used = await tokensUsedOn(tx, day), remaining = Math.max(0, tb.dailyTokens - used);
      take = Math.min(limit, Math.floor(remaining / tb.estPerCall));
      if (info) { info.tokensUsed = used; info.tokensRemaining = remaining; info.tokenLimited = take < limit; }
      if (take <= 0) return [];
    }
    const rows = await tx.query<ClaimedJob>(`UPDATE "AnswerGradingJob" j SET status='RUNNING', "lockedBy"=$1, "lockedAt"=$2::timestamp, "startedAt"=COALESCE(j."startedAt",$2::timestamp), attempts=j.attempts+1
      WHERE j.id IN (SELECT id FROM "AnswerGradingJob" WHERE status='QUEUED' AND "nextRunAt" <= $2::timestamp ORDER BY priority DESC, "nextRunAt", "createdAt" FOR UPDATE SKIP LOCKED LIMIT $3)
      RETURNING j.id, j."courseAttemptId", j."testingAttemptId", j."questionVersionId", j."answerText", j."maxMarks", j.attempts, j."maxAttempts"`, [workerId, iso(now), take]);
    for (const r of rows) {
      await logEvent(tx, clock, r.id, 'CLAIMED', { workerId, attempt: r.attempts });
      if (tb) { r.tokenKey = `${r.id}:${r.attempts}`; r.tokenDay = day; await logEvent(tx, clock, r.id, 'TOKEN_RESERVE', { key: r.tokenKey, day, tokens: tb.estPerCall }); }
    }
    return rows;
  });
}

/** A job claimed by a worker that died is released after the lease; if it is out of attempts it goes to review instead. */
export async function recoverStale(db: SqlClient, now: Date, leaseMs: number, clock: Clock = systemClock): Promise<number> {
  return db.transaction(async (tx) => {
    const cut = iso(new Date(now.getTime() - leaseMs));
    const stale = await tx.query<{ id: string; attempts: number; maxAttempts: number; answerText: string; questionVersionId: string }>(`SELECT id, attempts, "maxAttempts", "answerText", "questionVersionId" FROM "AnswerGradingJob" WHERE status='RUNNING' AND "lockedAt" < $1::timestamp FOR UPDATE SKIP LOCKED`, [cut]);
    for (const j of stale) {
      if (j.attempts >= j.maxAttempts) await toReview(tx, clock, j.id, j.questionVersionId, j.answerText, 'MAX_RETRIES', 'lease expired on the last attempt');
      else {
        await tx.query(`UPDATE "AnswerGradingJob" SET status='QUEUED', "lockedBy"=NULL, "lockedAt"=NULL, "nextRunAt"=$2::timestamp WHERE id=$1`, [j.id, iso(now)]);
        await logEvent(tx, clock, j.id, 'LEASE_EXPIRED');
      }
    }
    return stale.length;
  });
}

async function loadRubric(tx: SqlClient, versionId: string): Promise<{ stem: string; rubric: Rubric }> {
  const r = await tx.query<{ stem: string; rubric: Rubric }>(`SELECT stem, rubric FROM "ExamQuestionVersion" WHERE id=$1`, [versionId]);
  if (!r.length) fail('NOT_FOUND', 'Question version not found.', 404);
  return r[0];
}

/** Provisional keyword marks + a place in the human review queue. */
async function toReview(tx: SqlClient, clock: Clock, jobId: string, versionId: string, answer: string, reason: string, detail: string, combined?: unknown): Promise<void> {
  const { rubric } = await loadRubric(tx, versionId);
  const det = gradeDeterministic(rubric, answer);
  const max = rubric.reduce((s, c) => s + c.marks, 0);
  const provisional = Math.min(max, det.knownAwarded);
  await tx.query(`UPDATE "AnswerGradingJob" SET status='NEEDS_REVIEW', reason=$2, "awardedMarks"=COALESCE("awardedMarks",$3), source=COALESCE(source,'DETERMINISTIC'), "lockedBy"=NULL, "lockedAt"=NULL, "lastError"=$4, deterministic=$5::jsonb, "finishedAt"=$6::timestamp WHERE id=$1`,
    [jobId, reason, provisional, detail.slice(0, 500), JSON.stringify(det), iso(clock())]);
  await logEvent(tx, clock, jobId, 'NEEDS_REVIEW', { reason, detail, combined });
}

export interface WorkerDeps { clock: Clock; rand: () => number; rpm: RollingWindow; tpm: RollingWindow; breaker: Breaker; provider: GradingProvider; cfg: GradingConfig; workerId: string }
export function makeWorkerDeps(cfg: GradingConfig, provider: GradingProvider, o: Partial<WorkerDeps> = {}): WorkerDeps {
  return { clock: systemClock, rand: Math.random, rpm: new RollingWindow(cfg.rpmBudget), tpm: new RollingWindow(cfg.tpmBudget), breaker: new Breaker(cfg.breakerFailures, cfg.breakerCooldownMs), provider, cfg, workerId: 'worker-' + newId().slice(0, 8), ...o };
}

async function runOne(db: SqlClient, job: ClaimedJob, d: WorkerDeps): Promise<'DONE' | 'RETRY' | 'REVIEW'> {
  const { cfg } = d; const now = () => d.clock();
  const q = await db.query<{ stem: string; rubric: Rubric }>(`SELECT stem, rubric FROM "ExamQuestionVersion" WHERE id=$1`, [job.questionVersionId]);
  if (!q.length) { await db.transaction(async (tx) => { await settleTokens(tx, d, job, { release: true, outcome: 'NO_CALL' }); await toReview(tx, d.clock, job.id, job.questionVersionId, job.answerText, 'MANUAL', 'question version missing'); }); return 'REVIEW'; }
  if (!job.answerText.trim()) {            // empty answer: deterministic zero, no model call, no review needed
    await db.transaction(async (tx) => {
      await settleTokens(tx, d, job, { release: true, outcome: 'NO_CALL' });
      await tx.query(`UPDATE "AnswerGradingJob" SET status='DONE', "awardedMarks"=0, source='DETERMINISTIC', confidence=1, "lockedBy"=NULL, "lockedAt"=NULL, "finishedAt"=$2::timestamp, "criterionMarks"=$3::jsonb WHERE id=$1`, [job.id, iso(now()), JSON.stringify(q[0].rubric.map((c) => ({ id: c.id, awarded: 0, max: c.marks, source: 'DETERMINISTIC' })))]);
      await logEvent(tx, d.clock, job.id, 'DONE', { empty: true });
    });
    return 'DONE';
  }
  try {
    await db.query(`INSERT INTO "GradingEvent"(id,"jobId",at,event,detail) VALUES ($1,$2,$3::timestamp,'CALL',$4::jsonb)`, [newId(), job.id, iso(now()), JSON.stringify({ provider: d.provider.name, attempt: job.attempts })]);
    const res = await d.provider.grade({ questionStem: q[0].stem, rubric: q[0].rubric, answer: job.answerText, maxMarks: job.maxMarks });
    d.breaker.success();
    if (cfg.autotune && res.headers) {
      d.rpm.limit = autotuneBudget(d.rpm.limit, res.headers.remainingRequests ?? null, res.headers.limitRequests ?? null);
      d.tpm.limit = autotuneBudget(d.tpm.limit, res.headers.remainingTokens ?? null, res.headers.limitTokens ?? null);
    }
    if (res.tokens) d.tpm.take(Math.max(0, res.tokens - cfg.estTokensPerCall), now().getTime());   // true-up the reservation made at claim time
    const g = combineGrades(q[0].rubric, job.answerText, res.judgement, { minConfidence: cfg.minConfidence, disagreementRatio: cfg.disagreementRatio });
    await db.transaction(async (tx) => {
      await settleTokens(tx, d, job, { usage: res.usage ?? (res.tokens ? { totalTokens: res.tokens } : null), outcome: 'OK' });
      if (g.needsReview) {
        await tx.query(`UPDATE "AnswerGradingJob" SET status='NEEDS_REVIEW', reason=$2, "awardedMarks"=$3, source=$4, confidence=$5, llm=$6::jsonb, "criterionMarks"=$7::jsonb, "lockedBy"=NULL, "lockedAt"=NULL, "finishedAt"=$8::timestamp WHERE id=$1`,
          [job.id, g.reason, g.awardedMarks, g.source, g.confidence, JSON.stringify(res.judgement), JSON.stringify(g.criterionMarks), iso(now())]);
        await logEvent(tx, d.clock, job.id, 'NEEDS_REVIEW', { reason: g.reason, provider: res.provider ?? d.provider.name });
      } else {
        await tx.query(`UPDATE "AnswerGradingJob" SET status='DONE', reason=NULL, "awardedMarks"=$2, source=$3, confidence=$4, llm=$5::jsonb, "criterionMarks"=$6::jsonb, "lockedBy"=NULL, "lockedAt"=NULL, "finishedAt"=$7::timestamp, "lastError"=NULL WHERE id=$1`,
          [job.id, g.awardedMarks, g.source, g.confidence, JSON.stringify(res.judgement), JSON.stringify(g.criterionMarks), iso(now())]);
        await logEvent(tx, d.clock, job.id, 'DONE', { awarded: g.awardedMarks, provider: res.provider ?? d.provider.name });
      }
    });
    return g.needsReview ? 'REVIEW' : 'DONE';
  } catch (e: any) {
    const pe = e instanceof ProviderError ? e : new ProviderError('unavailable', e?.message ?? 'unknown error');
    if (pe.kind === 'rate_limit') { if (cfg.autotune) { d.rpm.limit = Math.max(1, Math.floor(d.rpm.limit * 0.8)); d.tpm.limit = Math.max(cfg.estTokensPerCall, Math.floor(d.tpm.limit * 0.8)); } }
    else if (pe.kind !== 'bad_output' && pe.kind !== 'busy') d.breaker.failure(now().getTime());   // busy = interactive features hold the shared slots: wait, no penalty
    const exhausted = job.attempts >= job.maxAttempts || pe.kind === 'not_configured';
    await db.transaction(async (tx) => {
      await settleTokens(tx, d, job, { usage: pe.usage ?? null, release: RELEASES_RESERVATION.has(pe.kind), outcome: pe.kind });
      if (exhausted) await toReview(tx, d.clock, job.id, job.questionVersionId, job.answerText, pe.kind === 'not_configured' ? 'LLM_UNAVAILABLE' : 'MAX_RETRIES', `${pe.kind}: ${pe.message}`);
      else {
        const wait = backoffMs(job.attempts, cfg, d.rand, pe.retryAfterMs);
        await tx.query(`UPDATE "AnswerGradingJob" SET status='QUEUED', "lockedBy"=NULL, "lockedAt"=NULL, "nextRunAt"=$2::timestamp, "lastError"=$3 WHERE id=$1`, [job.id, iso(new Date(now().getTime() + wait)), `${pe.kind}: ${pe.message}`.slice(0, 500)]);
        await logEvent(tx, d.clock, job.id, 'RETRY_SCHEDULED', { kind: pe.kind, waitMs: wait, attempt: job.attempts });
      }
    });
    return exhausted ? 'REVIEW' : 'RETRY';
  }
}

export interface RunStats { claimed: number; done: number; retry: number; review: number; recovered: number; paused: boolean; budgetLimited: boolean; tokenBudgetLimited: boolean; tokensRemaining: number | null }

/** One scheduler tick. Safe to call from several processes at once (SKIP LOCKED); never exceeds cfg.workerConcurrency in flight. */
export async function runOnce(db: SqlClient, d: WorkerDeps): Promise<RunStats> {
  const t = d.clock(); const ms = t.getTime();
  const stats: RunStats = { claimed: 0, done: 0, retry: 0, review: 0, recovered: 0, paused: false, budgetLimited: false, tokenBudgetLimited: false, tokensRemaining: null };
  if (!d.cfg.enabled) { stats.paused = true; return stats; }
  stats.recovered = await recoverStale(db, t, d.cfg.leaseMs, d.clock);
  if (d.breaker.isOpen(ms)) { stats.paused = true; return stats; }
  let n = 0;
  while (n < d.cfg.workerConcurrency && d.rpm.canTake(n + 1, ms) && d.tpm.canTake((n + 1) * d.cfg.estTokensPerCall, ms)) n++;
  if (n < d.cfg.workerConcurrency) stats.budgetLimited = true;
  if (d.cfg.dailyRequestBudget) {
    const used = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "GradingEvent" WHERE event='CALL' AND to_char(at,'YYYY-MM-DD')=$1`, [iso(t).slice(0, 10)]))[0].n;
    n = Math.max(0, Math.min(n, d.cfg.dailyRequestBudget - used)); if (n === 0) stats.budgetLimited = true;
  }
  const tb: TokenBudgetCtx | undefined = d.cfg.dailyTokenBudget ? { dailyTokens: d.cfg.dailyTokenBudget, estPerCall: d.cfg.estTokensPerCall } : undefined;
  const info: ClaimInfo = { tokenLimited: false, tokensUsed: null, tokensRemaining: null };
  const jobs = await claimJobs(db, d.workerId, n, t, d.clock, tb, info);
  stats.tokenBudgetLimited = info.tokenLimited; stats.tokensRemaining = info.tokensRemaining; if (info.tokenLimited) stats.budgetLimited = true;
  stats.claimed = jobs.length;
  for (let i = 0; i < jobs.length; i++) { d.rpm.take(1, ms); d.tpm.take(d.cfg.estTokensPerCall, ms); }
  const outcomes = await Promise.all(jobs.map((j) => runOne(db, j, d)));
  for (const o of outcomes) { if (o === 'DONE') stats.done++; else if (o === 'RETRY') stats.retry++; else stats.review++; }
  return stats;
}

export interface AttemptProgress { total: number; done: number; needsReview: number; pending: number; allSettled: boolean; ready: boolean; awardedMarks: number; maxMarks: number }
/** ready = every answer has an accepted grade (DONE, including human-reviewed ones). allSettled = nothing is queued or running. */
export async function attemptProgress(db: SqlClient, kind: AttemptKind, attemptId: string): Promise<AttemptProgress> {
  const r = (await db.query<any>(`SELECT count(*)::int total, count(*) FILTER (WHERE status='DONE')::int done, count(*) FILTER (WHERE status='NEEDS_REVIEW')::int review,
      count(*) FILTER (WHERE status IN ('QUEUED','RUNNING'))::int pending, COALESCE(sum("awardedMarks"),0)::float awarded, COALESCE(sum("maxMarks"),0)::float max FROM "AnswerGradingJob" WHERE ${col(kind)}=$1 AND status<>'CANCELLED'`, [attemptId]))[0];
  return { total: r.total, done: r.done, needsReview: r.review, pending: r.pending, allSettled: r.pending === 0, ready: r.total === r.done, awardedMarks: r.awarded, maxMarks: r.max };
}

/** Dashboard numbers for the Developer Panel: queue depth, age of the oldest waiting job, review backlog, activity in the last hour. */
export async function queueStats(db: SqlClient, now: Date = new Date()) {
  const r = (await db.query<any>(`SELECT count(*) FILTER (WHERE status='QUEUED')::int queued, count(*) FILTER (WHERE status='RUNNING')::int running, count(*) FILTER (WHERE status='NEEDS_REVIEW')::int "needsReview", count(*) FILTER (WHERE status='DONE')::int done,
      COALESCE(extract(epoch FROM ($1::timestamp - min("createdAt") FILTER (WHERE status='QUEUED')))::int, 0) AS "oldestQueuedSeconds" FROM "AnswerGradingJob"`, [iso(now)]))[0];
  const ev = (await db.query<any>(`SELECT count(*) FILTER (WHERE event='CALL')::int calls, count(*) FILTER (WHERE event='RETRY_SCHEDULED')::int retries FROM "GradingEvent" WHERE at > $1::timestamp - interval '1 hour'`, [iso(now)]))[0];
  return { ...r, callsLastHour: ev.calls, retriesLastHour: ev.retries };
}

export async function listReviewQueue(db: SqlClient, limit = 50) {
  return db.query(`SELECT j.id, j."courseAttemptId", j."testingAttemptId", j."questionVersionId", j.reason, j."awardedMarks" AS "provisionalMarks", j."maxMarks", j.confidence, j."answerText", j."criterionMarks", v.stem, v.rubric
    FROM "AnswerGradingJob" j JOIN "ExamQuestionVersion" v ON v.id=j."questionVersionId" WHERE j.status='NEEDS_REVIEW' ORDER BY j."finishedAt" LIMIT $1`, [Math.min(200, Math.max(1, limit))]);
}

/** A human marker settles a NEEDS_REVIEW job. Marks must be within 0..max. The decision is audited as a grading event. */
export async function reviewJob(db: SqlClient, actor: Actor, jobId: string, awardedMarks: number, note: string, clock: Clock = systemClock): Promise<void> {
  if (actor.role !== 'DEVELOPER' && actor.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403);
  if ((note ?? '').trim().length < 3) fail('NOTE_REQUIRED', 'A short note is required.');
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT status, "maxMarks" FROM "AnswerGradingJob" WHERE id=$1 FOR UPDATE`, [jobId]);
    if (!r.length) fail('NOT_FOUND', 'Job not found.', 404);
    if (r[0].status !== 'NEEDS_REVIEW') fail('NOT_IN_REVIEW', 'Only a job waiting for review can be settled.', 409);
    if (!(typeof awardedMarks === 'number' && awardedMarks >= 0 && awardedMarks <= r[0].maxMarks)) fail('INVALID_MARKS', `Marks must be between 0 and ${r[0].maxMarks}.`);
    await tx.query(`UPDATE "AnswerGradingJob" SET status='DONE', "awardedMarks"=$2, source='MANUAL', "finishedAt"=$3::timestamp WHERE id=$1`, [jobId, awardedMarks, iso(clock())]);
    await logEvent(tx, clock, jobId, 'REVIEWED', { awardedMarks, note }, actor.id);
  });
}

/** Developer action: put a NEEDS_REVIEW (or DONE-by-model) job back in the queue, for example after the provider limits were raised. */
export async function requeueJob(db: SqlClient, actor: Actor, jobId: string, clock: Clock = systemClock): Promise<void> {
  if (actor.role !== 'DEVELOPER' && actor.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403);
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT status, source FROM "AnswerGradingJob" WHERE id=$1 FOR UPDATE`, [jobId]);
    if (!r.length) fail('NOT_FOUND', 'Job not found.', 404);
    if (r[0].status !== 'NEEDS_REVIEW') fail('NOT_IN_REVIEW', 'Only a job waiting for review can be requeued.', 409);
    await tx.query(`UPDATE "AnswerGradingJob" SET status='QUEUED', attempts=0, reason=NULL, "nextRunAt"=$2::timestamp, "finishedAt"=NULL WHERE id=$1`, [jobId, iso(clock())]);
    await logEvent(tx, clock, jobId, 'REQUEUED', undefined, actor.id);
  });
}
