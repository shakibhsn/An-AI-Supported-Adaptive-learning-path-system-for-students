/**
 * Timed-assessment engine: grading/finalising (moved here from the controller so the background sweeper can call it),
 * autosave, visibility tracking, server-side expiry and stale-claim recovery.
 *
 * What did NOT change: question selection, the 6/2/2 mix, MCQ shuffling, scoring/rubric/fallback, blendMastery,
 * classifyStatus, pass thresholds, unlock rules and path regeneration. The grading code below is the previous
 * gradeAndFinalize with the same maths; it only gained (a) the answer source, (b) timing metadata written in the
 * SAME transaction as the result, and (c) the EXPIRED_EMPTY branch.
 *
 * Idempotency: every way of ending an attempt (manual, timer, hidden-tab, sweeper) goes through finalizeAttempt,
 * whose first step is the atomic claim in_progress -> grading. Exactly one caller wins; the rest get `lost`.
 */

import type { AssessmentAttempt, AssessmentTiming } from '@prisma/client';
import { prisma } from '../prisma';
import { ASSESSMENT_CONFIG, AssessDifficulty, nextDifficulty, passThresholdFor, computeSubtopicBreakdown, identifyWeakSubtopics, keywordFallbackScore } from './assessment.service';
import { evaluateShortAnswer } from './llm.service';
import { mapWithConcurrency } from './aiReliability';
import { blendMastery, classifyStatus } from './mastery.service';
import { regeneratePath } from './learningPath.service';
import { logEvent } from '../utils/logger';
import { nowMs as clockNowMs, now as clockNow } from '../utils/clock';
import {
  SubmitReason, StoredAnswer, timingConfig, countSavedAnswers, isAnsweredEntry, isFinalisableAfterDeadline, hiddenExceeded,
  clientReportedHiddenExceeded, mayAcceptSave, validateAnswerInput, summarizeResults, remainingMs,
} from './assessmentTiming.service';

export interface SubmittedAnswer { questionId: string; selectedAnswer?: string; answerText?: string }
type ServedQ = { id: string; questionType: string; question: string; subtopic: string | null; options?: { letter: string; text: string }[]; correctAnswer?: string; maxScore: number };

const MAX_PARALLEL_GRADING = 3;
const GRADING_DEADLINE_MS = 60000;

export const isAuto = (r: SubmitReason) => r === 'TIMEOUT' || r === 'HIDDEN_TIMEOUT' || r === 'EXPIRED_EMPTY';

export function savedToAnswerList(saved: unknown): SubmittedAnswer[] {
  const out: SubmittedAnswer[] = [];
  for (const [questionId, a] of Object.entries((saved as Record<string, StoredAnswer>) || {})) {
    if (!isAnsweredEntry(a)) continue;
    out.push({ questionId, ...(a.selectedAnswer !== undefined ? { selectedAnswer: a.selectedAnswer } : {}), ...(a.answerText !== undefined ? { answerText: a.answerText } : {}) });
  }
  return out;
}

export function timingView(t: Pick<AssessmentTiming, 'deadlineAt' | 'timeLimitSeconds' | 'deadlineSource' | 'startedAt'>, atMs = clockNowMs()) {
  const cfg = timingConfig();
  return {
    deadlineAt: t.deadlineAt.toISOString(),
    serverNow: new Date(atMs).toISOString(),
    remainingMs: remainingMs(t.deadlineAt.getTime(), atMs),
    timeLimitSeconds: t.timeLimitSeconds,
    hiddenLimitSeconds: Math.round(cfg.hiddenLimitMs / 1000),
    deadlineSource: t.deadlineSource,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Finalising
// ---------------------------------------------------------------------------------------------------------------

export interface FinalizeInput {
  attempt: AssessmentAttempt;
  timing: AssessmentTiming | null;
  reason: SubmitReason; // MANUAL | TIMEOUT | HIDDEN_TIMEOUT (EXPIRED_EMPTY is decided inside)
  /** Used for untimed (legacy) attempts and MANUAL. For timed auto reasons the SAVED answers are re-read after the claim. */
  answers: SubmittedAnswer[];
  requestId?: string;
}

export type FinalizeResult =
  | { kind: 'lost' }
  | { kind: 'expired_empty'; payload: Record<string, unknown> }
  | { kind: 'graded'; payload: Record<string, unknown>; learningPath: unknown };

export async function finalizeAttempt(input: FinalizeInput): Promise<FinalizeResult> {
  const { attempt, timing, requestId } = input;
  let reason = input.reason;

  // Atomic claim: exactly ONE caller may finalise this attempt.
  const claim = await prisma.assessmentAttempt.updateMany({ where: { id: attempt.id, status: 'in_progress' }, data: { status: 'grading' } });
  if (claim.count !== 1) return { kind: 'lost' };
  if (timing) await prisma.assessmentTiming.update({ where: { id: timing.id }, data: { gradingStartedAt: clockNow() } }).catch(() => undefined);

  try {
    // Answers are taken AFTER the claim: a save that committed before the claim is included, a later one is refused.
    let answers = input.answers;
    // (A manual submit has already merged its final answers into the saved set, under the same row lock.)
    if (timing) {
      const fresh = await prisma.assessmentTiming.findUnique({ where: { id: timing.id }, select: { savedAnswers: true } });
      answers = savedToAnswerList(fresh?.savedAnswers);
    }

    const topic = await prisma.topic.findUnique({ where: { id: attempt.topicId } });
    const base = { attemptId: attempt.id, topicId: attempt.topicId, topicName: topic?.name, difficulty: attempt.difficulty };

    // Zero saved answers + automatic end => EXPIRED_EMPTY: closed, not scored, no mastery / unlock / path effect.
    if (timing && isAuto(reason) && answers.length === 0) {
      reason = 'EXPIRED_EMPTY';
      const served = (attempt.servedQuestions as ServedQ[]);
      const summary = summarizeResults(served, {});
      const payload = {
        ...base, status: 'expired', submitReason: reason, resultFlag: 'AUTO_SUBMITTED', autoSubmitted: true, provisional: false,
        score: null, maxScore: served.reduce((a, q) => a + q.maxScore, 0), percentage: null, passed: null, passThreshold: passThresholdFor(attempt.difficulty as AssessDifficulty),
        unlockedNextDifficulty: null, subtopicBreakdown: {}, weakSubtopics: [], results: {}, masteryChanged: false, topicMastery: null,
        ...summary,
        notice: 'No answers were saved before the assessment ended, so it was not scored and did not affect your progress.',
      };
      await prisma.$transaction(async (tx) => {
        const done = await tx.assessmentAttempt.updateMany({ where: { id: attempt.id, status: 'grading' }, data: { status: 'expired', completedAt: clockNow() } });
        if (done.count !== 1) throw new Error('Assessment attempt was not in the grading state when expiring.');
        await tx.assessmentTiming.update({ where: { id: timing.id }, data: { submitReason: reason, autoSubmitted: true, isProvisional: false, resultSummary: payload as never } });
      });
      logEvent('info', 'assessment.expired_empty', { requestId, attemptId: attempt.id });
      return { kind: 'expired_empty', payload };
    }

    const outcome = await gradeAndFinalize(attempt, answers, attempt.userId, { requestId, timing, reason });
    let regen: Awaited<ReturnType<typeof regeneratePath>> | null = null;
    if (outcome.masteryChanged) {
      try { regen = await regeneratePath(attempt.userId, attempt.courseId); }
      catch (err) { logEvent('error', 'assessment.path_regen_failed', { requestId, attemptId: attempt.id, errorMessage: err instanceof Error ? err.message : String(err) }); }
    }
    return { kind: 'graded', payload: outcome.payload, learningPath: regen && regen.status === 'ok' ? regen.path : null };
  } catch (err) {
    // Nothing was finalised (one transaction): hand the claim back so it can be retried / swept.
    await prisma.assessmentAttempt.updateMany({ where: { id: attempt.id, status: 'grading' }, data: { status: 'in_progress' } }).catch(() => undefined);
    logEvent('error', 'assessment.submit_failed', { requestId, attemptId: attempt.id, errorMessage: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

async function gradeAndFinalize(
  attempt: AssessmentAttempt,
  answers: SubmittedAnswer[],
  userId: string,
  ctx: { requestId?: string; timing: AssessmentTiming | null; reason: SubmitReason },
) {
  const { requestId, timing, reason } = ctx;
  const questionRows = await prisma.practiceQuestion.findMany({ where: { id: { in: attempt.questionIds as string[] } } });
  const dbById = new Map(questionRows.map((q) => [q.id, q])); // rubric only - unaffected by shuffle
  const servedList = (attempt.servedQuestions as ServedQ[]);
  const servedById = new Map(servedList.map((q) => [q.id, q]));
  const answerByQ = new Map(answers.map((a) => [a.questionId, a]));

  const slots: { questionId: string; served: ServedQ; q: NonNullable<ReturnType<typeof dbById.get>> }[] = [];
  for (const questionId of attempt.questionIds as string[]) {
    const served = servedById.get(questionId);
    const q = dbById.get(questionId);
    if (!served || !q) continue;
    slots.push({ questionId, served, q });
  }

  const deadlineAt = Date.now() + GRADING_DEADLINE_MS;
  const graded = await mapWithConcurrency(slots, MAX_PARALLEL_GRADING, async ({ questionId, served, q }) => {
    const submitted = answerByQ.get(questionId);
    const maxScore = served.maxScore;

    if (served.questionType === 'MCQ') {
      const isCorrect = (submitted?.selectedAnswer || '').trim().toUpperCase() === (served.correctAnswer || '').trim().toUpperCase();
      const earned = isCorrect ? maxScore : 0;
      return { maxScore, earned, subtopic: served.subtopic, result: { questionType: served.questionType, selectedAnswer: submitted?.selectedAnswer || null, isCorrect, earned, maxScore } as unknown };
    }

    const answerText = submitted?.answerText || '';
    const expectedConcepts = ((q.expectedConcepts as string[]) || []);
    let earned = 0;
    let feedback = '';
    let source: 'llm' | 'fallback' = 'fallback';

    if (answerText.trim()) {
      const evalResult = Date.now() < deadlineAt
        ? await evaluateShortAnswer({ question: q.question, studentAnswer: answerText, expectedConcepts, maxScore }, { requestId })
        : null;
      if (evalResult && evalResult.success) {
        earned = evalResult.earnedScore;
        feedback = evalResult.feedback;
        source = 'llm';
      } else {
        const fallback = keywordFallbackScore(answerText, expectedConcepts, maxScore);
        earned = fallback.earned;
        feedback = 'AI evaluation was temporarily unavailable, so this was scored by keyword match against the expected concepts.';
      }
    }
    return { maxScore, earned, subtopic: q.subtopic, result: { questionType: q.questionType, answerText, earned, maxScore, feedback, source } as unknown };
  });

  let earnedTotal = 0;
  let possibleTotal = 0;
  const perQuestionResults: Record<string, unknown> = {};
  const breakdownEntries: { subtopic: string | null; earned: number; possible: number }[] = [];
  slots.forEach((slot, i) => {
    const g = graded[i];
    possibleTotal += g.maxScore;
    earnedTotal += g.earned;
    perQuestionResults[slot.questionId] = g.result;
    breakdownEntries.push({ subtopic: g.subtopic, earned: g.earned, possible: g.maxScore });
  });

  const percentage = possibleTotal > 0 ? Math.round((earnedTotal / possibleTotal) * 1000) / 10 : 0;
  const subtopicBreakdown = computeSubtopicBreakdown(breakdownEntries);
  const weakSubtopics = identifyWeakSubtopics(subtopicBreakdown);
  const summary = summarizeResults(servedList, perQuestionResults as never);

  const difficulty = attempt.difficulty as AssessDifficulty;
  const threshold = passThresholdFor(difficulty);
  const passed = threshold === null ? null : percentage >= threshold;
  const unlockedNext = passed ? nextDifficulty(difficulty) : null;
  const autoSubmitted = isAuto(reason);
  const topic = await prisma.topic.findUnique({ where: { id: attempt.topicId } });

  // The attempt result, the mastery update and the timing metadata succeed or fail TOGETHER.
  const mastery = await prisma.$transaction(async (tx) => {
    const done = await tx.assessmentAttempt.updateMany({
      where: { id: attempt.id, status: 'grading' },
      data: { status: 'completed', completedAt: clockNow(), score: earnedTotal, maxScore: possibleTotal, percentage, answers: perQuestionResults as never, subtopicBreakdown: subtopicBreakdown as never },
    });
    if (done.count !== 1) throw new Error('Assessment attempt was not in the grading state when finalising.');

    const existingMastery = await tx.topicMastery.findUnique({ where: { userId_topicId: { userId, topicId: attempt.topicId } } });
    const previousMastery = existingMastery?.masteryPercentage ?? null;
    const blended = blendMastery(previousMastery, percentage);
    const masteryChanged = previousMastery === null || blended !== previousMastery;

    await tx.topicMastery.upsert({
      where: { userId_topicId: { userId, topicId: attempt.topicId } },
      update: { previousPercentage: previousMastery, masteryPercentage: blended, status: classifyStatus(blended), attempts: { increment: 1 } },
      create: { userId, courseId: attempt.courseId, topicId: attempt.topicId, masteryPercentage: blended, status: classifyStatus(blended), attempts: 1 },
    });

    const payload = {
      attemptId: attempt.id, topicId: attempt.topicId, topicName: topic?.name, difficulty, status: 'completed',
      score: earnedTotal, maxScore: possibleTotal, percentage, passThreshold: threshold, passed, unlockedNextDifficulty: unlockedNext || null,
      subtopicBreakdown, weakSubtopics, results: perQuestionResults, masteryChanged,
      topicMastery: { previous: previousMastery, current: blended, status: classifyStatus(blended) },
      ...(timing ? { submitReason: reason, resultFlag: autoSubmitted ? 'AUTO_SUBMITTED' : null, autoSubmitted, provisional: summary.isProvisional, ...summary } : {}),
    };
    if (timing) {
      await tx.assessmentTiming.update({ where: { id: timing.id }, data: { submitReason: reason, autoSubmitted, isProvisional: summary.isProvisional, resultSummary: payload as never } });
    }
    return { masteryChanged, payload };
  }, { timeout: 15000 });

  void ASSESSMENT_CONFIG;
  return mastery;
}

// ---------------------------------------------------------------------------------------------------------------
// Settling (server-side expiry / hidden rule / stale claims)
// ---------------------------------------------------------------------------------------------------------------

export type SettleOutcome = { settled: false } | { settled: true; result: FinalizeResult; reason: SubmitReason };

/**
 * If this attempt is past its end (deadline + grace) or was hidden too long, finalise it now with the SAVED answers.
 * Also hands back a grading claim that has been stuck longer than the stale limit (a crashed request / restart).
 * Safe to call from any request and from the sweeper: the claim makes it idempotent.
 */
export async function settleIfDue(attempt: AssessmentAttempt, timing: AssessmentTiming | null, atMs = clockNowMs(), requestId?: string): Promise<SettleOutcome> {
  if (!timing) return { settled: false };
  const cfg = timingConfig();
  let current = attempt;

  if (current.status === 'grading' && timing.gradingStartedAt && atMs - timing.gradingStartedAt.getTime() > cfg.staleGradingMs) {
    const released = await prisma.assessmentAttempt.updateMany({ where: { id: current.id, status: 'grading' }, data: { status: 'in_progress' } });
    if (released.count === 1) {
      logEvent('warn', 'assessment.stale_grading_released', { requestId, attemptId: current.id });
      current = { ...current, status: 'in_progress' };
    }
  }
  if (current.status !== 'in_progress') return { settled: false };

  let reason: SubmitReason | null = null;
  if (isFinalisableAfterDeadline(timing.deadlineAt.getTime(), atMs, cfg.graceMs)) reason = 'TIMEOUT';
  else if (hiddenExceeded(timing.hiddenSince ? timing.hiddenSince.getTime() : null, atMs, cfg.hiddenLimitMs, cfg.hiddenJitterMs)) reason = 'HIDDEN_TIMEOUT';
  if (!reason) return { settled: false };

  const result = await finalizeAttempt({ attempt: current, timing, reason, answers: [], requestId });
  return { settled: true, result, reason };
}

/** One sweep: finalise every overdue / over-hidden attempt and release stale claims. Returns counts (used by tests and logs). */
let sweeping = false;
export async function sweepTimedAttempts(atMs = clockNowMs()): Promise<{ finalised: number; released: number }> {
  if (sweeping) return { finalised: 0, released: 0 };
  sweeping = true;
  const cfg = timingConfig();
  const at = new Date(atMs);
  let finalised = 0;
  let released = 0;
  try {
    const stale = await prisma.assessmentTiming.findMany({
      where: { attempt: { status: 'grading' }, gradingStartedAt: { lte: new Date(atMs - cfg.staleGradingMs) } },
      include: { attempt: true }, take: 50,
    });
    for (const t of stale) {
      const s = await settleIfDue(t.attempt, t, atMs);
      if (s.settled) finalised++; else released++;
    }
    const due = await prisma.assessmentTiming.findMany({
      where: {
        attempt: { status: 'in_progress' },
        OR: [
          { deadlineAt: { lte: new Date(atMs - cfg.graceMs) } },
          { hiddenSince: { lte: new Date(atMs - cfg.hiddenLimitMs - cfg.hiddenJitterMs) } },
        ],
      },
      include: { attempt: true }, take: 50, orderBy: { deadlineAt: 'asc' },
    });
    for (const t of due) {
      try {
        const s = await settleIfDue(t.attempt, t, atMs);
        if (s.settled && s.result.kind !== 'lost') finalised++;
      } catch (err) {
        logEvent('error', 'assessment.sweep_failed', { attemptId: t.attemptId, errorMessage: err instanceof Error ? err.message : String(err) });
      }
    }
    void at;
  } finally {
    sweeping = false;
  }
  return { finalised, released };
}

let sweepTimer: NodeJS.Timeout | null = null;
export function startAssessmentSweeper(intervalMs = Number(process.env.ASSESSMENT_SWEEP_INTERVAL_MS) || 5000): void {
  if (sweepTimer) return;
  sweepTimer = setInterval(() => { sweepTimedAttempts().catch((e) => logEvent('error', 'assessment.sweep_crashed', { errorMessage: e instanceof Error ? e.message : String(e) })); }, intervalMs);
  sweepTimer.unref();
}
export function stopAssessmentSweeper(): void {
  if (sweepTimer) clearInterval(sweepTimer);
  sweepTimer = null;
}

// ---------------------------------------------------------------------------------------------------------------
// Autosave
// ---------------------------------------------------------------------------------------------------------------

export interface SaveItem { questionId: string; selectedAnswer?: unknown; answerText?: unknown; rev?: number }

export type SaveOutcome =
  | { ok: true; ignored: boolean; answeredCount: number }
  | { ok: false; code: 'NOT_FOUND' | 'ATTEMPT_CLOSED' | 'DEADLINE_PASSED' | 'INVALID'; error: string };

/**
 * Applies one or more answer saves under a row lock on the attempt, so a save can never slip in after the
 * finalising claim, and two parallel saves of different questions cannot overwrite each other.
 */
export async function applySaves(attemptId: string, items: SaveItem[], opts: { answeredAtMs?: number | null; atMs?: number } = {}): Promise<SaveOutcome> {
  const atMs = opts.atMs ?? clockNowMs();
  const cfg = timingConfig();
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "AssessmentAttempt" WHERE "id" = ${attemptId} FOR UPDATE`;
    if (locked.length === 0) return { ok: false, code: 'NOT_FOUND', error: 'Assessment attempt not found.' } as SaveOutcome;
    if (locked[0].status !== 'in_progress') return { ok: false, code: 'ATTEMPT_CLOSED', error: 'This assessment has already ended.' } as SaveOutcome;

    const attempt = await tx.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { servedQuestions: true } });
    const timing = await tx.assessmentTiming.findUnique({ where: { attemptId } });
    if (!timing) return { ok: false, code: 'INVALID', error: 'This assessment is not timed.' } as SaveOutcome;
    if (!mayAcceptSave(timing.deadlineAt.getTime(), atMs, cfg.graceMs, opts.answeredAtMs)) {
      return { ok: false, code: 'DEADLINE_PASSED', error: 'The time limit has passed; this answer was not saved.' } as SaveOutcome;
    }

    const served = new Map(((attempt.servedQuestions as ServedQ[])).map((q) => [q.id, q]));
    const saved = { ...((timing.savedAnswers as unknown as Record<string, StoredAnswer>) || {}) };
    let changed = 0;
    for (const it of items) {
      const check = validateAnswerInput(served.get(it.questionId), { selectedAnswer: it.selectedAnswer, answerText: it.answerText });
      if (!check.ok) return { ok: false, code: 'INVALID', error: check.error } as SaveOutcome;
      const prev = saved[it.questionId];
      if (typeof it.rev === 'number' && prev && typeof prev.rev === 'number' && it.rev <= prev.rev) continue; // stale / duplicate retry: keep the newer answer
      if (check.entry === null) {
        if (prev) { delete saved[it.questionId]; changed++; }
      } else {
        saved[it.questionId] = { ...check.entry, savedAt: new Date(atMs).toISOString(), ...(typeof it.rev === 'number' ? { rev: it.rev } : {}) };
        changed++;
      }
    }
    if (changed > 0) await tx.assessmentTiming.update({ where: { id: timing.id }, data: { savedAnswers: saved as never, answersSavedAt: new Date(atMs) } });
    return { ok: true, ignored: changed === 0, answeredCount: countSavedAnswers(saved) } as SaveOutcome;
  }, { timeout: 10000 });
}

// ---------------------------------------------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------------------------------------------

export type VisibilityOutcome =
  | { kind: 'recorded'; hadInterruption: boolean; interruptionMs: number | null }
  | { kind: 'auto_submitted'; result: FinalizeResult; reason: SubmitReason }
  | { kind: 'closed' };

export async function recordVisibility(
  attempt: AssessmentAttempt,
  timing: AssessmentTiming,
  input: { state: 'hidden' | 'visible'; hiddenForMs?: unknown },
  atMs = clockNowMs(),
  requestId?: string,
): Promise<VisibilityOutcome> {
  const cfg = timingConfig();
  const events = Array.isArray(timing.visibilityEvents) ? (timing.visibilityEvents as unknown[]).slice(-199) : [];
  const hiddenSince = timing.hiddenSince ? timing.hiddenSince.getTime() : null;

  if (input.state === 'hidden') {
    events.push({ state: 'hidden', at: new Date(atMs).toISOString() });
    await prisma.assessmentTiming.updateMany({ where: { id: timing.id, hiddenSince: null }, data: { hiddenSince: new Date(atMs), visibilityEvents: events as never } });
    return { kind: 'recorded', hadInterruption: false, interruptionMs: null };
  }

  // visible
  const serverGap = hiddenSince !== null ? atMs - hiddenSince : null;
  const tooLong = hiddenExceeded(hiddenSince, atMs, cfg.hiddenLimitMs, cfg.hiddenJitterMs);
  const clientTooLong = clientReportedHiddenExceeded(hiddenSince, input.hiddenForMs, cfg.hiddenLimitMs);
  events.push({ state: 'visible', at: new Date(atMs).toISOString(), hiddenMs: serverGap, ...(hiddenSince === null && typeof input.hiddenForMs === 'number' ? { clientReportedHiddenMs: input.hiddenForMs } : {}) });

  if (tooLong || clientTooLong) {
    await prisma.assessmentTiming.update({ where: { id: timing.id }, data: { visibilityEvents: events as never } }).catch(() => undefined);
    const result = await finalizeAttempt({ attempt, timing, reason: 'HIDDEN_TIMEOUT', answers: [], requestId });
    return { kind: 'auto_submitted', result, reason: 'HIDDEN_TIMEOUT' };
  }
  await prisma.assessmentTiming.update({ where: { id: timing.id }, data: { hiddenSince: null, visibilityEvents: events as never } });
  const clientMs = typeof input.hiddenForMs === 'number' && Number.isFinite(input.hiddenForMs) ? input.hiddenForMs : null;
  const interruption = serverGap ?? clientMs;
  return { kind: 'recorded', hadInterruption: interruption !== null && interruption > 0, interruptionMs: interruption };
}
