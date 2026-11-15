/**
 * Final Test semantic grading: the Gemini call, the background queue worker, and the human review of answers that could not be graded reliably.
 *
 * Only the Final Test uses this (opt-in through FINAL_TEST_GRADING_PROVIDER; see finalTestGradingCore.ts). Groq, the AI tutor and Easy / Medium / Hard
 * grading are untouched. The queue lives in the attempt's own JSON (ExamAttempt.results), so there is no schema change:
 *
 *   submit -> every written answer is queued (blank = 0 marks at once; no usable rubric / provider not ready / review-only = straight to review)
 *   worker -> grades queued answers at the provider's pace (own concurrency cap, the shared Gemini request budget, back-off), one lease per answer
 *   done   -> every answer confirmed: the attempt completes through the SAME transaction as before (percentage, pass / fail, result, mastery)
 *          -> some answers need a human: the attempt becomes `pending_review` (no percentage, no pass / fail, no attempt used) until a reviewer confirms them
 *
 * An answer is never graded by keyword matching here, and a malformed / low-confidence / injected reply never becomes a confirmed grade.
 */
import { prisma } from '../prisma';
import { logEvent } from '../utils/logger';
import { AiCallError } from './aiReliability';
import { callGemini, geminiConfig, geminiRpm, isGeminiConfigured, isGeminiVerified } from './geminiClient';
import { geminiDailyExhausted } from './geminiDailyBudget';
import { finalizeExam, ExamServedQ } from './exam.service';
import type { SubmitReason } from './assessmentTiming.service';
import {
  AnswerGrading, GradingFormatError, applyReply, buildGradingMessage, decide, finalTestGradingConfig, finalTestGradingMode, needsReviewGrading, parseGradingReply, parseReference, round2, totals, usableRubric,
} from './finalTestGradingCore';

type CallGemini = typeof callGemini;
export interface GradingDeps { call?: CallGemini; nowMs?: () => number; random?: () => number }

const nowOf = (d?: GradingDeps) => (d?.nowMs ? d.nowMs() : Date.now());

/** Is the Gemini grader usable right now? (configured AND the CURRENT model has a successful verification record.) */
export function finalTestGeminiGate(): { ready: true } | { ready: false; reason: 'not_configured' | 'unverified' | 'mode_off' | 'quota_exhausted' } {
  if (finalTestGradingMode() !== 'gemini') return { ready: false, reason: 'mode_off' };
  if (!isGeminiConfigured()) return { ready: false, reason: 'not_configured' };
  if (!isGeminiVerified()) return { ready: false, reason: 'unverified' };
  if (geminiDailyExhausted()) return { ready: false, reason: 'quota_exhausted' };     // Free Tier: the day's request budget is used up, so answers wait for a human
  return { ready: true };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// One answer -> one outcome
// ---------------------------------------------------------------------------------------------------------------------------------

export type AnswerOutcome =
  | { kind: 'final'; grading: AnswerGrading }                                       // GRADED or NEEDS_REVIEW: settled for the worker
  | { kind: 'retry'; grading: AnswerGrading };                                      // not settled: try again later (nextAttemptAt set)

/**
 * Grades ONE answer. Never throws: every failure becomes either a retry (transient) or NEEDS_REVIEW (permanent / out of attempts).
 * Rate-limit and busy waits do not use up the answer's attempts; real failures do.
 */
export async function gradeOneAnswer(q: ExamServedQ, answer: string, prev: AnswerGrading, deps: GradingDeps = {}): Promise<AnswerOutcome> {
  const cfg = finalTestGradingConfig();
  const now = nowOf(deps); const nowIso = new Date(now).toISOString();
  const rubric = usableRubric(q.rubric, q.maxScore);
  if (!rubric) return { kind: 'final', grading: needsReviewGrading(prev, ['NO_USABLE_RUBRIC'], nowIso) };

  const retry = (countAttempt: boolean, baseMs: number): AnswerOutcome => {
    const attempts = prev.attempts + (countAttempt ? 1 : 0);
    const jitter = 1 + ((deps.random ? deps.random() : Math.random()) * 0.5);
    const delay = Math.round(Math.min(5 * 60 * 1000, baseMs * jitter * (countAttempt ? 2 ** Math.max(0, attempts - 1) : 1)));
    return { kind: 'retry', grading: { ...prev, attempts, leaseUntil: null, nextAttemptAt: new Date(now + delay).toISOString() } };
  };
  const review = (reason: Parameters<typeof needsReviewGrading>[1][number]): AnswerOutcome => ({ kind: 'final', grading: needsReviewGrading({ ...prev, attempts: prev.attempts + 1 }, [reason], nowIso) });
  const failed = (reason: 'MALFORMED_RESPONSE' | 'PROVIDER_FAILURE'): AnswerOutcome => (prev.attempts + 1 >= cfg.maxAttempts ? review(reason) : retry(true, cfg.retryBaseMs));

  const msg = buildGradingMessage({ questionType: q.questionType, question: q.question, maxMarks: q.maxScore, rubric, reference: q.reference ?? parseReference(undefined), answer });
  try {
    const res = await (deps.call ?? callGemini)({
      system: msg.system, user: msg.user, maxTokens: cfg.maxOutputTokens, temperature: 0, json: true, task: 'final_test_grade',
      attemptTimeoutMs: cfg.attemptTimeoutMs, policy: { maxRetries: 0, baseDelayMs: 1000, maxDelayMs: 4000, deadlineMs: cfg.deadlineMs },
    });
    if (res.truncated) return failed('MALFORMED_RESPONSE');           // a reply cut off by the output limit is never used
    try {
      const parsed = parseGradingReply(res.text, rubric);
      const decision = decide(parsed, answer, cfg.minConfidence);
      return { kind: 'final', grading: applyReply({ ...prev, attempts: prev.attempts }, parsed, decision, res.model, nowIso) };
    } catch (e) {
      if (e instanceof GradingFormatError) return failed('MALFORMED_RESPONSE');
      throw e;
    }
  } catch (e) {
    if (!(e instanceof AiCallError)) { logEvent('error', 'final_test_grading.unexpected', { errorMessage: e instanceof Error ? e.message : String(e) }); return failed('PROVIDER_FAILURE'); }
    // Free Tier: the DAILY budget / quota is gone -> stop at once; the answer waits for a teacher (never retried, never graded another way)
    if (e.kind === 'quota_exhausted') return review('QUOTA_EXHAUSTED');
    // a temporary provider rate limit (HTTP 429): only a few waits per answer, then a teacher
    if (e.kind === 'rate_limited') {
      const used = prev.rateLimitRetries ?? 0;
      if (used >= cfg.maxRateLimitRetries) return review('RATE_LIMITED');
      const out = retry(false, e.retryAfterMs ?? 8000);
      return { kind: 'retry', grading: { ...out.grading, rateLimitRetries: used + 1 } };
    }
    // waits that must not use up attempts: the shared per-minute request budget, the local gate, an open circuit (all local, no request was sent)
    if (e.kind === 'busy' || e.kind === 'circuit_open') return retry(false, e.retryAfterMs ?? (e.kind === 'circuit_open' ? 30000 : 8000));
    if (e.kind === 'not_configured' || e.kind === 'invalid_key' || e.kind === 'bad_request') return review('PROVIDER_NOT_READY');
    return failed('PROVIDER_FAILURE');                                // timeout, 5xx, network, bad_response, truncated_json
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The queue (state in ExamAttempt.results; per-answer lease; one row lock per write)
// ---------------------------------------------------------------------------------------------------------------------------------

interface RawAttempt { id: string; status: string; results: Record<string, any> | null; servedQuestions: ExamServedQ[]; resultSummary: any; submitReason: string | null; userId: string }
async function lockAttempt(tx: any, attemptId: string): Promise<RawAttempt | null> {
  const rows = (await tx.$queryRaw`SELECT id, status, results, "servedQuestions", "resultSummary", "submitReason", "userId" FROM "ExamAttempt" WHERE id = ${attemptId} FOR UPDATE`) as RawAttempt[];
  return rows[0] ?? null;
}
const gradingOf = (r: Record<string, any> | null | undefined, qid: string): AnswerGrading | undefined => r?.[qid]?.grading as AnswerGrading | undefined;

// Last time this process settled an answer through the grader (GRADED or NEEDS_REVIEW). Used by the stall-aware wait. Starts at process start, so after
// a restart a long queue gets a fresh stall window instead of being sent to review at once.
let lastProgressAt = Date.now();
export function gradingLastProgressAt(): number { return lastProgressAt; }
/** Test hook. */
export function setGradingLastProgressAt(ms: number): void { lastProgressAt = ms; }
/** Should a still-PENDING answer stop waiting and go to a human? */
export function waitedTooLong(queuedAtMs: number, now: number, cfg: { maxWaitMs: number; stallMs: number; hardMaxWaitMs: number }, lastProgress = lastProgressAt): boolean {
  const age = now - queuedAtMs;
  if (age > cfg.hardMaxWaitMs) return true;
  if (age <= cfg.maxWaitMs) return false;
  return cfg.stallMs === 0 || now - lastProgress > cfg.stallMs;
}

export interface Claim { attemptId: string; questionId: string; q: ExamServedQ; answer: string; grading: AnswerGrading }

/** Picks the oldest queued answer that is due and not leased, leases it, and returns it. Answers waiting too long go to review here. */
export async function claimNext(deps: GradingDeps = {}): Promise<Claim | null> {
  const cfg = finalTestGradingConfig();
  const now = nowOf(deps); const nowIso = new Date(now).toISOString();
  // the shared Gemini request budget: do not lease work that cannot be sent
  const mode = finalTestGradingMode();
  if (mode === 'gemini' && geminiRpm.limit > 0 && geminiRpm.used() >= geminiRpm.limit) return null;
  const queued = await prisma.examAttempt.findMany({ where: { status: 'grading', resultSummary: { path: ['queued'], equals: true } }, orderBy: [{ gradingStartedAt: 'asc' }, { id: 'asc' }], select: { id: true }, take: 200 });
  for (const { id } of queued) {
    const claim = await prisma.$transaction(async (tx) => {
      const a = await lockAttempt(tx, id);
      if (!a || a.status !== 'grading') return null;
      const results = (a.results || {}) as Record<string, any>;
      let changed = false; let picked: Claim | null = null;
      for (const q of a.servedQuestions) {
        const g = gradingOf(results, q.id);
        if (!g || g.state !== 'PENDING') continue;
        if (waitedTooLong(new Date(g.queuedAt).getTime(), now, cfg)) { results[q.id] = { ...results[q.id], grading: needsReviewGrading(g, ['TIMED_OUT_WAITING'], nowIso) }; changed = true; continue; }
        // switched off (or rolled back) while queued: nothing is graded by AI any more, so the answer waits for a human instead of being lost
        const gate = finalTestGeminiGate();
        if (mode !== 'gemini' || !gate.ready) {
          const why = mode === 'review_only' || mode === 'legacy' ? 'REVIEW_ONLY_MODE' : (!gate.ready && gate.reason === 'quota_exhausted') ? 'QUOTA_EXHAUSTED' : 'PROVIDER_NOT_READY';
          results[q.id] = { ...results[q.id], grading: needsReviewGrading(g, [why], nowIso) }; changed = true; continue;
        }
        if (picked) continue;
        if (g.nextAttemptAt && new Date(g.nextAttemptAt).getTime() > now) continue;
        if (g.leaseUntil && new Date(g.leaseUntil).getTime() > now) continue;
        const leased: AnswerGrading = { ...g, leaseUntil: new Date(now + cfg.leaseMs).toISOString() };
        results[q.id] = { ...results[q.id], grading: leased }; changed = true;
        picked = { attemptId: id, questionId: q.id, q, answer: String(results[q.id].answerText ?? ''), grading: leased };
      }
      if (changed) await tx.examAttempt.update({ where: { id }, data: { results: results as never } });
      return picked;
    });
    if (claim) return claim;
    await settleQueuedAttempt(id);          // nothing left to grade here (all confirmed, or only review cases): move it on
  }
  return null;
}

async function commitOutcome(claim: Claim, outcome: AnswerOutcome): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const a = await lockAttempt(tx, claim.attemptId);
    if (!a || (a.status !== 'grading' && a.status !== 'pending_review')) return;           // closed meanwhile: drop the stale outcome
    const results = (a.results || {}) as Record<string, any>;
    const cur = gradingOf(results, claim.questionId);
    if (!cur || (cur.state !== 'PENDING')) return;                                          // already settled (e.g. a human got there first): never overwrite
    results[claim.questionId] = { ...results[claim.questionId], grading: outcome.grading, earned: outcome.grading.state === 'GRADED' ? outcome.grading.awarded : null, feedback: outcome.grading.feedback, source: 'llm' };
    await tx.examAttempt.update({ where: { id: claim.attemptId }, data: { results: results as never } });
  });
}

/**
 * Moves a queued attempt forward once nothing is left to grade: confirmed everywhere -> complete (percentage, pass / fail, mastery);
 * some answers need a human -> `pending_review`. Safe to call repeatedly and concurrently (a second completion finds nothing to do).
 */
export async function settleQueuedAttempt(attemptId: string): Promise<'waiting' | 'pending_review' | 'completed' | 'none'> {
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a || (a.status !== 'grading' && a.status !== 'pending_review')) return 'none';
  if (a.status === 'grading' && (a.resultSummary as { queued?: boolean } | null)?.queued !== true) return 'none';   // a classic in-request grading claim: not ours
  const served = a.servedQuestions as unknown as ExamServedQ[]; const res = (a.results as unknown as Record<string, any>) || {};
  const t = totals(served.map((q) => { const g = gradingOf(res, q.id); return g ? { max: q.maxScore, awarded: g.awarded, state: g.state } : { max: q.maxScore, awarded: Number(res[q.id]?.earned) || 0 }; }));
  if (t.pending > 0) return 'waiting';
  if (t.awaitingReview > 0) {
    if (a.status === 'grading') {
      const moved = await prisma.examAttempt.updateMany({ where: { id: attemptId, status: 'grading' }, data: { status: 'pending_review', resultSummary: { ...((a.resultSummary as object) || {}), queued: false } as never } });
      if (moved.count === 1) logEvent('info', 'final_test.pending_review', { attemptId, awaitingReview: t.awaitingReview });
    }
    return 'pending_review';
  }
  try {
    const r = await finalizeExam(attemptId, ((a.submitReason as SubmitReason) || 'MANUAL'), { settled: true });
    return r.ok ? 'completed' : 'none';
  } catch (e) {
    logEvent('error', 'final_test.complete_failed', { attemptId, errorMessage: e instanceof Error ? e.message : String(e) });
    return 'none';
  }
}

/** Processes one claimed answer end to end. */
export async function processClaim(claim: Claim, deps: GradingDeps = {}): Promise<void> {
  const outcome = await gradeOneAnswer(claim.q, claim.answer, claim.grading, deps);
  if (outcome.kind === 'retry') {
    await prisma.$transaction(async (tx) => {
      const a = await lockAttempt(tx, claim.attemptId);
      if (!a || a.status !== 'grading') return;
      const results = (a.results || {}) as Record<string, any>;
      if (gradingOf(results, claim.questionId)?.state !== 'PENDING') return;
      results[claim.questionId] = { ...results[claim.questionId], grading: outcome.grading };
      await tx.examAttempt.update({ where: { id: claim.attemptId }, data: { results: results as never } });
    });
    return;
  }
  await commitOutcome(claim, outcome);
  lastProgressAt = Math.max(lastProgressAt, nowOf(deps));      // the grader settled an answer: the queue is moving
  await settleQueuedAttempt(claim.attemptId);
}

let running = false;
/** Works through the queue until nothing is due. At most `concurrency` answers are graded at the same time. Returns how many answers were processed. */
export async function drainFinalTestGrading(deps: GradingDeps = {}): Promise<number> {
  const cfg = finalTestGradingConfig();
  let processed = 0;
  const worker = async () => { for (;;) { const c = await claimNext(deps); if (!c) return; await processClaim(c, deps); processed++; } };
  await Promise.all(Array.from({ length: cfg.concurrency }, worker));
  return processed;
}

let timer: NodeJS.Timeout | null = null;
export function startFinalTestGradingWorker(): void {
  if (timer) return;
  const every = finalTestGradingConfig().tickMs;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    drainFinalTestGrading().catch((e) => logEvent('error', 'final_test_grading.tick_failed', { errorMessage: e instanceof Error ? e.message : String(e) })).finally(() => { running = false; });
  }, every);
  timer.unref?.();
}
export function stopFinalTestGradingWorker(): void { if (timer) clearInterval(timer); timer = null; }

// ---------------------------------------------------------------------------------------------------------------------------------
// Human review
// ---------------------------------------------------------------------------------------------------------------------------------

export interface ReviewDecision { questionId: string; awarded: number; note?: string; feedback?: string }
type Fail = { ok: false; status: number; code: string; error: string };
const bad = (status: number, code: string, error: string): Fail => ({ ok: false, status, code, error });

/** Attempts with answers waiting for a human (reviewer-facing: includes the rubric and the AI's suggestion). */
export async function listPendingReviews(limit = 50) {
  const attempts = await prisma.examAttempt.findMany({ where: { status: { in: ['pending_review', 'grading'] } }, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }], take: 200,
    select: { id: true, userId: true, topicId: true, status: true, submittedAt: true, isDevTest: true, results: true, servedQuestions: true, resultSummary: true } });
  const out = [];
  for (const a of attempts) {
    const served = a.servedQuestions as unknown as ExamServedQ[]; const res = (a.results as unknown as Record<string, any>) || {};
    const items = served.filter((q) => gradingOf(res, q.id)?.state === 'NEEDS_REVIEW').map((q) => {
      const g = gradingOf(res, q.id) as AnswerGrading;
      return { questionId: q.id, questionType: q.questionType, subtopic: q.subtopic, question: q.question, maxMarks: q.maxScore, answerText: String(res[q.id].answerText ?? ''), rubric: q.rubric ?? [], reference: q.reference ?? {},
        reasons: g.reviewReasons, ai: { suggestedAwarded: g.suggestedAwarded, confidence: g.confidence, feedback: g.feedback, criteria: g.criteria, correctConcepts: g.correctConcepts, missingConcepts: g.missingConcepts, incorrectReasoning: g.incorrectReasoning, model: g.model } };
    });
    if (!items.length) continue;
    out.push({ attemptId: a.id, status: a.status, submittedAt: a.submittedAt?.toISOString() ?? null, isDevTest: a.isDevTest, studentId: a.userId, topicId: a.topicId, answers: items });
    if (out.length >= limit) break;
  }
  const topics = await prisma.topic.findMany({ where: { id: { in: [...new Set(out.map((o) => o.topicId))] } }, select: { id: true, name: true, course: { select: { code: true } } } });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(out.map((o) => o.studentId))] } }, select: { id: true, name: true, studentId: true } });
  const T = new Map(topics.map((t) => [t.id, t])), U = new Map(users.map((u) => [u.id, u]));
  return out.map((o) => ({ ...o, courseCode: T.get(o.topicId)?.course?.code ?? null, topicName: T.get(o.topicId)?.name ?? null, student: { name: U.get(o.studentId)?.name ?? null, studentId: U.get(o.studentId)?.studentId ?? null } }));
}

/**
 * A reviewer confirms the marks of answers that needed a human. Rules: the reviewer is a Developer / Admin (checked by the route) and is NOT the
 * student; only answers waiting for review can be decided; marks are 0..max; an answer cannot be decided twice. Written to the audit log.
 * When the last answer is confirmed the attempt completes through the normal transaction (percentage, pass / fail, mastery, achievement).
 */
export async function resolveReviews(reviewer: { id: string; role: string }, attemptId: string, decisions: ReviewDecision[], requestId?: string): Promise<{ ok: true; status: string; remaining: number } | Fail> {
  if (!Array.isArray(decisions) || decisions.length === 0) return bad(400, 'NO_DECISIONS', 'Send at least one decision.');
  if (decisions.length > 100) return bad(400, 'TOO_MANY', 'Too many decisions in one request.');
  const nowIso = new Date().toISOString();
  const outcome = await prisma.$transaction(async (tx) => {
    const a = await lockAttempt(tx, attemptId);
    if (!a) return bad(404, 'NOT_FOUND', 'Attempt not found.');
    if (a.status !== 'pending_review' && a.status !== 'grading') return bad(409, 'NOT_AWAITING_REVIEW', 'This attempt is not waiting for review.');
    if (a.userId === reviewer.id) return bad(403, 'SELF_REVIEW', 'You cannot review your own attempt.');
    const results = (a.results || {}) as Record<string, any>;
    const served = a.servedQuestions;
    const seen = new Set<string>(); const before: Record<string, unknown> = {}; const after: Record<string, unknown> = {};
    for (const d of decisions) {
      const q = served.find((s) => s.id === d?.questionId);
      if (!q) return bad(400, 'UNKNOWN_QUESTION', 'A decision names a question that is not in this attempt.');
      if (seen.has(q.id)) return bad(400, 'DUPLICATE_DECISION', 'A question appears twice.');
      seen.add(q.id);
      const g = gradingOf(results, q.id);
      if (!g || g.state !== 'NEEDS_REVIEW') return bad(409, 'NOT_AWAITING_REVIEW', 'A decision names an answer that is not waiting for review.');
      if (typeof d.awarded !== 'number' || !Number.isFinite(d.awarded) || d.awarded < 0 || d.awarded > q.maxScore + 1e-9) return bad(400, 'INVALID_MARKS', `Marks must be a number from 0 to ${q.maxScore}.`);
      const awarded = round2(d.awarded);
      const note = typeof d.note === 'string' ? d.note.trim().slice(0, 500) : '';
      const feedback = typeof d.feedback === 'string' && d.feedback.trim() ? d.feedback.trim().slice(0, 700) : g.feedback;
      before[q.id] = { state: g.state, suggestedAwarded: g.suggestedAwarded, reasons: g.reviewReasons };
      after[q.id] = { awarded, note };
      results[q.id] = { ...results[q.id], earned: awarded, source: 'human', provider: 'human', feedback, grading: { ...g, state: 'REVIEWED', awarded, percentage: q.maxScore > 0 ? Math.round((awarded / q.maxScore) * 1000) / 10 : 0, provider: 'human', reviewedBy: reviewer.id, reviewNote: note || null, feedback, gradedAt: nowIso, leaseUntil: null, nextAttemptAt: null } };
    }
    await tx.examAttempt.update({ where: { id: attemptId }, data: { results: results as never } });
    await tx.auditLog.create({ data: { actorId: reviewer.id, actorRole: reviewer.role, action: 'FINAL_TEST_REVIEW', entityType: 'ExamAttempt', entityId: attemptId, before: before as never, after: after as never, reason: decisions.map((d) => d.note).filter(Boolean).join(' | ').slice(0, 500) || null, requestId: requestId ?? null } });
    const left = served.filter((s) => gradingOf(results, s.id)?.state === 'NEEDS_REVIEW' || gradingOf(results, s.id)?.state === 'PENDING').length;
    return { ok: true as const, status: a.status, remaining: left };
  });
  if (!outcome.ok) return outcome;
  const moved = await settleQueuedAttempt(attemptId);
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId }, select: { status: true } });
  logEvent('info', 'final_test.review_resolved', { attemptId, reviewerId: reviewer.id, decisions: decisions.length, remaining: outcome.remaining, moved, status: a?.status });
  return { ok: true, status: a?.status ?? outcome.status, remaining: outcome.remaining };
}

export { geminiConfig };
