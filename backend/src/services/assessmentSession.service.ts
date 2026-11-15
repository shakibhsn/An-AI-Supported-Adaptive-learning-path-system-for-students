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
  SubmitReason, StoredAnswer, timingConfig, countSavedAnswers, isAnsweredEntry, isFinalisableAfterDeadline,
  WarningState, TabState, normalizeWarningState, onTabHidden, onWarningChoice, savesBlockedByWarning, mayAcceptSave, validateAnswerInput, summarizeResults, remainingMs,
} from './assessmentTiming.service';

export interface SubmittedAnswer { questionId: string; selectedAnswer?: string; answerText?: string }
type ServedQ = { id: string; questionType: string; question: string; subtopic: string | null; options?: { letter: string; text: string }[]; correctAnswer?: string; maxScore: number };

const MAX_PARALLEL_GRADING = 3;
const GRADING_DEADLINE_MS = 60000;

export const isAuto = (r: SubmitReason) =>
  r === 'AUTO_SUBMITTED_TIMEOUT' || r === 'AUTO_SUBMITTED_TAB_SWITCH' || r === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED' || r === 'EXPIRED_EMPTY';

// ---------------------------------------------------------------------------------------------------------------
// Timer infrastructure probe: TIMED_ASSESSMENT_ENABLED=true is only meaningful if the AssessmentTiming table exists.
// If it does not, NEW exams must be refused (never silently started untimed) and the cause logged clearly.
// ---------------------------------------------------------------------------------------------------------------
let infraOk = false;
let infraCheckedAt = 0;
let infraLoggedAt = 0;
const INFRA_RECHECK_MS = 3000;

export async function timerInfrastructureReady(): Promise<boolean> {
  if (infraOk) return true; // a table does not disappear while the server runs
  const t = clockNowMs();
  if (t - infraCheckedAt < INFRA_RECHECK_MS && infraCheckedAt !== 0) return false;
  infraCheckedAt = t;
  try {
    const rows = await prisma.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public."AssessmentTiming"') IS NOT NULL AS ok`;
    infraOk = rows[0]?.ok === true;
  } catch {
    infraOk = false;
  }
  return infraOk;
}

/** Logs the diagnostic (at most once a minute) with what the operator must do. */
export function logTimerInfrastructureMissing(requestId?: string): void {
  const t = Date.now();
  if (t - infraLoggedAt < 60_000) return;
  infraLoggedAt = t;
  logEvent('error', 'assessment.timer_infrastructure_missing', {
    requestId,
    problem: 'TIMED_ASSESSMENT_ENABLED is true but table "AssessmentTiming" does not exist in this database',
    effect: 'new assessments are refused (503 TIMER_UNAVAILABLE); existing attempts are untouched and can still be submitted',
    fix: 'apply migration 20261105090000_timed_assessment (after a backup), or set TIMED_ASSESSMENT_ENABLED=false',
  });
}

/** Test hook only: forget the cached probe result. */
export function resetTimerInfrastructureCacheForTests(): void {
  infraOk = false; infraCheckedAt = 0; infraLoggedAt = 0;
}

export function savedToAnswerList(saved: unknown): SubmittedAnswer[] {
  const out: SubmittedAnswer[] = [];
  for (const [questionId, a] of Object.entries((saved as Record<string, StoredAnswer>) || {})) {
    if (!isAnsweredEntry(a)) continue;
    out.push({ questionId, ...(a.selectedAnswer !== undefined ? { selectedAnswer: a.selectedAnswer } : {}), ...(a.answerText !== undefined ? { answerText: a.answerText } : {}) });
  }
  return out;
}

export function timingView(t: Pick<AssessmentTiming, 'deadlineAt' | 'timeLimitSeconds' | 'deadlineSource' | 'startedAt'>, atMs = clockNowMs()) {
  return {
    deadlineAt: t.deadlineAt.toISOString(),
    serverNow: new Date(atMs).toISOString(),
    remainingMs: remainingMs(t.deadlineAt.getTime(), atMs),
    timeLimitSeconds: t.timeLimitSeconds,
    deadlineSource: t.deadlineSource,
  };
}

export interface TabStateView {
  tabSwitchCount: number;
  warningState: WarningState;
  warningShownAt: string | null;
  warningAnsweredAt: string | null;
}
/** What the student's page (and the result screen) may know about the tab-switch policy state. */
export function tabSwitchView(t: Pick<AssessmentTiming, 'tabSwitchCount' | 'warningState' | 'warningShownAt' | 'warningAnsweredAt'>): TabStateView {
  return {
    tabSwitchCount: t.tabSwitchCount,
    warningState: normalizeWarningState(t.warningState),
    warningShownAt: t.warningShownAt ? t.warningShownAt.toISOString() : null,
    warningAnsweredAt: t.warningAnsweredAt ? t.warningAnsweredAt.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Finalising
// ---------------------------------------------------------------------------------------------------------------

export interface FinalizeInput {
  attempt: AssessmentAttempt;
  timing: AssessmentTiming | null;
  reason: SubmitReason; // MANUAL | AUTO_SUBMITTED_TIMEOUT | AUTO_SUBMITTED_TAB_SWITCH (EXPIRED_EMPTY is decided inside)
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
    let tab: TabState = { count: timing?.tabSwitchCount ?? 0, warningState: normalizeWarningState(timing?.warningState) };
    // (A manual submit has already merged its final answers into the saved set, under the same row lock.)
    if (timing) {
      const fresh = await prisma.assessmentTiming.findUnique({ where: { id: timing.id }, select: { savedAnswers: true, tabSwitchCount: true, warningState: true } });
      answers = savedToAnswerList(fresh?.savedAnswers);
      if (fresh) tab = { count: fresh.tabSwitchCount, warningState: normalizeWarningState(fresh.warningState) };
    }
    const requestedReason = input.reason;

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
        tabSwitchCount: tab.count, warningState: tab.warningState, studentChoseSubmit: requestedReason === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED',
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

    const outcome = await gradeAndFinalize(attempt, answers, attempt.userId, { requestId, timing, reason, tab });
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

/** An answer result that was graded by the AI (or is an MCQ / empty answer) and therefore needs no review. */
function isOfficialResult(r: unknown): boolean {
  const x = r as { questionType?: string; source?: string; provisional?: boolean; answerText?: string } | undefined;
  if (!x) return false;
  if (x.provisional === true) return false;
  if (x.questionType === 'MCQ') return true;
  if (!x.answerText || !String(x.answerText).trim()) return true;   // nothing to grade: an empty answer is a real zero
  return x.source === 'llm';
}

export type RegradeResult =
  | { kind: 'not_found' }
  | { kind: 'not_provisional'; status: string }
  | { kind: 'busy' }
  | { kind: 'graded'; payload: Record<string, unknown>; learningPath: unknown };

const lastRegradeAt = new Map<string, number>();
const REGRADE_COOLDOWN_MS = process.env.REGRADE_COOLDOWN_MS !== undefined && process.env.REGRADE_COOLDOWN_MS !== '' ? Math.max(0, Number(process.env.REGRADE_COOLDOWN_MS) || 0) : 20_000;

/**
 * Grades the provisional written answers of a 'pending_review' attempt again. Answers that were already AI-graded keep their grade.
 * Safe to repeat: the claim pending_review -> grading is atomic (one caller wins, the rest get `busy`), the attempt is never duplicated,
 * and mastery is blended exactly once - only when every answer is officially graded and the attempt becomes 'completed'.
 * If the AI is still unavailable the attempt simply returns to 'pending_review' with the student's answers intact.
 */
export async function regradeAttempt(attemptId: string, userId: string, requestId?: string): Promise<RegradeResult> {
  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.userId !== userId) return { kind: 'not_found' };
  if (attempt.status !== 'pending_review') return { kind: 'not_provisional', status: attempt.status };
  const nowT = Date.now();
  const last = lastRegradeAt.get(attemptId) ?? 0;
  if (nowT - last < REGRADE_COOLDOWN_MS) return { kind: 'busy' };

  const claim = await prisma.assessmentAttempt.updateMany({ where: { id: attemptId, status: 'pending_review' }, data: { status: 'grading' } });
  if (claim.count !== 1) return { kind: 'busy' };
  lastRegradeAt.set(attemptId, nowT);
  try {
    const stored = ((attempt.answers as unknown as Record<string, { selectedAnswer?: string; answerText?: string }>) || {});
    const answers: SubmittedAnswer[] = Object.entries(stored).map(([questionId, r]) => ({ questionId, ...(r.selectedAnswer !== undefined && r.selectedAnswer !== null ? { selectedAnswer: r.selectedAnswer } : {}), ...(r.answerText !== undefined ? { answerText: r.answerText } : {}) }));
    const timing = await prisma.assessmentTiming.findUnique({ where: { attemptId } }).catch(() => null);
    const tab: TabState = { count: timing?.tabSwitchCount ?? 0, warningState: normalizeWarningState(timing?.warningState) };
    const reason = (timing?.submitReason as SubmitReason | null) ?? 'MANUAL';
    const outcome = await gradeAndFinalize({ ...attempt, status: 'grading' }, answers, userId, { requestId, timing, reason, tab, reuse: stored as Record<string, unknown> });
    let regen: Awaited<ReturnType<typeof regeneratePath>> | null = null;
    if (outcome.masteryChanged) {
      try { regen = await regeneratePath(attempt.userId, attempt.courseId); }
      catch (err) { logEvent('error', 'assessment.path_regen_failed', { requestId, attemptId, errorMessage: err instanceof Error ? err.message : String(err) }); }
    }
    return { kind: 'graded', payload: outcome.payload, learningPath: regen && regen.status === 'ok' ? regen.path : null };
  } catch (err) {
    await prisma.assessmentAttempt.updateMany({ where: { id: attemptId, status: 'grading' }, data: { status: 'pending_review' } }).catch(() => undefined);
    logEvent('error', 'assessment.regrade_failed', { requestId, attemptId, errorMessage: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

async function gradeAndFinalize(
  attempt: AssessmentAttempt,
  answers: SubmittedAnswer[],
  userId: string,
  ctx: { requestId?: string; timing: AssessmentTiming | null; reason: SubmitReason; tab: TabState; reuse?: Record<string, unknown> },
) {
  const { requestId, timing, reason, tab, reuse } = ctx;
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
    // Regrade: an answer that was already officially AI-graded keeps its grade; only the provisional ones are sent again.
    const kept = reuse?.[questionId];
    if (kept && isOfficialResult(kept)) {
      const k = kept as { earned: number };
      return { maxScore, earned: Number(k.earned) || 0, subtopic: q.subtopic, result: kept };
    }
    let earned = 0;
    let feedback = '';
    let source: 'llm' | 'fallback' = 'fallback';
    // provider (additive, older results simply lack it): who actually graded - 'groq', 'gemini' (optional fallback) or 'keyword'
    let provider: 'groq' | 'gemini' | 'anthropic' | 'keyword' | undefined;

    if (answerText.trim()) {
      const evalResult = Date.now() < deadlineAt
        ? await evaluateShortAnswer({ question: q.question, studentAnswer: answerText, expectedConcepts, maxScore }, { requestId })
        : null;
      if (evalResult && evalResult.success) {
        earned = evalResult.earnedScore;
        feedback = evalResult.feedback;
        source = 'llm';
        provider = evalResult.provider ?? 'groq';
      } else {
        const fallback = keywordFallbackScore(answerText, expectedConcepts, maxScore);
        earned = fallback.earned;
        feedback = 'AI marking was temporarily unavailable. This is a provisional estimate only; your answer is saved and will be marked properly when you request a re-check.';
        provider = 'keyword';
      }
    }
    const provisionalAnswer = !!answerText.trim() && source !== 'llm';
    return { maxScore, earned, subtopic: q.subtopic, result: { questionType: q.questionType, answerText, earned, maxScore, feedback, source, ...(provider ? { provider } : {}), ...(provisionalAnswer ? { provisional: true } : {}) } as unknown };
  });
  // Any written answer that the AI did not grade makes the WHOLE attempt provisional: it is saved and shown, but it is not an official
  // result - no pass/unlock, no mastery change, no path change - until a re-check grades those answers.
  const needsReview = graded.some((g) => !isOfficialResult(g.result));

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
  // A provisional attempt has no official pass/fail and unlocks nothing; the real percentage is shown only as an estimate.
  const passed = needsReview || threshold === null ? null : percentage >= threshold;
  const unlockedNext = passed ? nextDifficulty(difficulty) : null;
  const autoSubmitted = isAuto(reason);
  const topic = await prisma.topic.findUnique({ where: { id: attempt.topicId } });

  // The attempt result, the mastery update and the timing metadata succeed or fail TOGETHER.
  const mastery = await prisma.$transaction(async (tx) => {
    const done = await tx.assessmentAttempt.updateMany({
      where: { id: attempt.id, status: 'grading' },
      data: { status: needsReview ? 'pending_review' : 'completed', completedAt: clockNow(), score: earnedTotal, maxScore: possibleTotal, percentage, answers: perQuestionResults as never, subtopicBreakdown: subtopicBreakdown as never },
    });
    if (done.count !== 1) throw new Error('Assessment attempt was not in the grading state when finalising.');

    if (needsReview) {
      // PROVISIONAL: the answers and the estimate are stored, but mastery, unlocks and the learning path are untouched.
      const payload = {
        attemptId: attempt.id, topicId: attempt.topicId, topicName: topic?.name, difficulty, status: 'pending_review', gradingStatus: 'PROVISIONAL', official: false,
        score: earnedTotal, maxScore: possibleTotal, percentage, passThreshold: threshold, passed: null, unlockedNextDifficulty: null,
        subtopicBreakdown, weakSubtopics, results: perQuestionResults, masteryChanged: false, topicMastery: null,
        notice: 'AI marking was unavailable for some written answers. Your answers are saved. This score is a provisional estimate and does not unlock the next level or change your mastery until the answers are marked. Use "Re-check marking" in a moment.',
        ...(timing ? { submitReason: reason, resultFlag: autoSubmitted ? 'AUTO_SUBMITTED' : null, autoSubmitted, provisional: true, tabSwitchCount: tab.count, warningState: tab.warningState, studentChoseSubmit: reason === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', ...summary } : {}),
      };
      if (timing) await tx.assessmentTiming.update({ where: { id: timing.id }, data: { submitReason: reason, autoSubmitted, isProvisional: true, resultSummary: payload as never } });
      return { masteryChanged: false, payload };
    }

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
      attemptId: attempt.id, topicId: attempt.topicId, topicName: topic?.name, difficulty, status: 'completed', gradingStatus: 'AI_GRADED', official: true,
      score: earnedTotal, maxScore: possibleTotal, percentage, passThreshold: threshold, passed, unlockedNextDifficulty: unlockedNext || null,
      subtopicBreakdown, weakSubtopics, results: perQuestionResults, masteryChanged,
      topicMastery: { previous: previousMastery, current: blended, status: classifyStatus(blended) },
      ...(timing ? { submitReason: reason, resultFlag: autoSubmitted ? 'AUTO_SUBMITTED' : null, autoSubmitted, provisional: summary.isProvisional, tabSwitchCount: tab.count, warningState: tab.warningState, studentChoseSubmit: reason === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', ...summary } : {}),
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
// Settling (server-side expiry / stale claims)
// ---------------------------------------------------------------------------------------------------------------

export type SettleOutcome = { settled: false } | { settled: true; result: FinalizeResult; reason: SubmitReason };

/**
 * If this attempt is past its end (deadline + grace), finalise it now with the SAVED answers.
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

  if (!isFinalisableAfterDeadline(timing.deadlineAt.getTime(), atMs, cfg.graceMs)) return { settled: false };

  const reason: SubmitReason = 'AUTO_SUBMITTED_TIMEOUT';
  const result = await finalizeAttempt({ attempt: current, timing, reason, answers: [], requestId });
  return { settled: true, result, reason };
}

/** One sweep: finalise every overdue attempt and release stale claims. Returns counts (used by tests and logs). */
let sweeping = false;
export async function sweepTimedAttempts(atMs = clockNowMs()): Promise<{ finalised: number; released: number }> {
  if (sweeping) return { finalised: 0, released: 0 };
  if (!(await timerInfrastructureReady())) return { finalised: 0, released: 0 }; // table missing: nothing to sweep (the cause is logged elsewhere)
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
      where: { attempt: { status: 'in_progress' }, deadlineAt: { lte: new Date(atMs - cfg.graceMs) } },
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
  | { ok: false; code: 'NOT_FOUND' | 'ATTEMPT_CLOSED' | 'DEADLINE_PASSED' | 'CONFIRMATION_REQUIRED' | 'INVALID'; error: string };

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
    if (savesBlockedByWarning(normalizeWarningState(timing.warningState), timing.warningShownAt)) {
      return { ok: false, code: 'CONFIRMATION_REQUIRED', error: 'Please answer the question about continuing the exam first.' } as SaveOutcome;
    }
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
// Tab switching (Page Visibility): first leave => dialog on return; second leave => immediate submission
// ---------------------------------------------------------------------------------------------------------------

export type VisibilityOutcome =
  | { kind: 'recorded'; tab: TabStateView; confirmationRequired: boolean; duplicate: boolean }
  | { kind: 'auto_submitted'; result: FinalizeResult; reason: SubmitReason; tab: TabStateView }
  | { kind: 'closed' };

interface EventRec { id?: string; state: string; at: string; [k: string]: unknown }

/**
 * Records one visibility report and applies the policy. Everything is decided from the STORED state under a row lock,
 * so a refresh, a retry, a stale page or two simultaneous reports can neither reset nor double-count it:
 *  - every report carries an event id; a repeated id is ignored (idempotent),
 *  - if the page's 'hidden' report never arrived, the 'visible' report carries that hidden event's id and it is applied first.
 * A second leave finalises the attempt inside this same request (no timer, no waiting period).
 */
export async function recordVisibility(
  attempt: AssessmentAttempt,
  timing: AssessmentTiming,
  input: { state: 'hidden' | 'visible'; eventId: string; hiddenEventId?: string },
  atMs = clockNowMs(),
  requestId?: string,
): Promise<VisibilityOutcome> {
  const iso = new Date(atMs).toISOString();
  const step = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "AssessmentTiming" WHERE "id" = ${timing.id} FOR UPDATE`;
    const cur = await tx.assessmentTiming.findUniqueOrThrow({ where: { id: timing.id } });
    const att = await tx.assessmentAttempt.findUniqueOrThrow({ where: { id: attempt.id }, select: { status: true } });
    if (att.status !== 'in_progress') return { kind: 'closed' as const };

    const events = ((Array.isArray(cur.visibilityEvents) ? cur.visibilityEvents : []) as unknown as EventRec[]).slice(-199);
    let state: TabState = { count: cur.tabSwitchCount, warningState: normalizeWarningState(cur.warningState) };
    let shownAt = cur.warningShownAt;
    let hiddenSince = cur.hiddenSince;
    let submit = false;
    let duplicate = false;
    const seen = (id: string, st: string) => events.some((e) => e.id === id && e.state === st);
    const applyHidden = (id: string): boolean => {
      if (seen(id, 'hidden')) return false;
      const n = onTabHidden(state);
      events.push({ id, state: 'hidden', at: iso, switchNo: n.count });
      state = { count: n.count, warningState: n.warningState };
      hiddenSince = new Date(atMs);
      if (n.action === 'SUBMIT') submit = true;
      return true;
    };

    if (input.state === 'hidden') {
      duplicate = !applyHidden(input.eventId);
    } else {
      if (input.hiddenEventId) applyHidden(input.hiddenEventId); // its own report never reached us
      if (seen(input.eventId, 'visible')) duplicate = true;
      else events.push({ id: input.eventId, state: 'visible', at: iso });
      if (!submit) {
        hiddenSince = null;
        if (state.warningState === 'PENDING' && !shownAt) shownAt = new Date(atMs); // the dialog is presented now
      }
    }
    const updated = await tx.assessmentTiming.update({
      where: { id: timing.id },
      data: { tabSwitchCount: state.count, warningState: state.warningState, warningShownAt: shownAt, hiddenSince, visibilityEvents: events as never },
    });
    return { kind: 'state' as const, submit, duplicate, updated, confirmation: input.state === 'visible' && state.warningState === 'PENDING' };
  }, { timeout: 10000 });

  if (step.kind === 'closed') return { kind: 'closed' };
  const tab = tabSwitchView(step.updated);
  if (step.submit) {
    const result = await finalizeAttempt({ attempt, timing: step.updated, reason: 'AUTO_SUBMITTED_TAB_SWITCH', answers: [], requestId });
    return { kind: 'auto_submitted', result, reason: 'AUTO_SUBMITTED_TAB_SWITCH', tab };
  }
  return { kind: 'recorded', tab, confirmationRequired: step.confirmation, duplicate: step.duplicate };
}

export type WarningChoiceOutcome =
  | { kind: 'continued'; tab: TabStateView; repeat: boolean }
  | { kind: 'submitted'; result: FinalizeResult; reason: SubmitReason; tab: TabStateView }
  | { kind: 'rejected'; code: 'NOT_PENDING' | 'INVALID_CHOICE'; tab: TabStateView }
  | { kind: 'closed' };

/** The student answered "Are you sure you want to continue the exam?". YES keeps the same deadline; NO submits at once. */
export async function answerTabWarning(
  attempt: AssessmentAttempt,
  timing: AssessmentTiming,
  choice: unknown,
  atMs = clockNowMs(),
  requestId?: string,
): Promise<WarningChoiceOutcome> {
  const now = new Date(atMs);
  const step = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "AssessmentTiming" WHERE "id" = ${timing.id} FOR UPDATE`;
    const cur = await tx.assessmentTiming.findUniqueOrThrow({ where: { id: timing.id } });
    const att = await tx.assessmentAttempt.findUniqueOrThrow({ where: { id: attempt.id }, select: { status: true } });
    if (att.status !== 'in_progress') return { kind: 'closed' as const };
    const state: TabState = { count: cur.tabSwitchCount, warningState: normalizeWarningState(cur.warningState) };
    const o = onWarningChoice(state, choice);
    if (!o.ok) {
      if (o.reason === 'NOT_PENDING' && choice === 'CONTINUE' && state.warningState === 'ACCEPTED') return { kind: 'continued' as const, row: cur, repeat: true }; // a retried YES
      return { kind: 'rejected' as const, code: o.reason, row: cur };
    }
    const row = await tx.assessmentTiming.update({ where: { id: timing.id }, data: { warningState: o.warningState, warningAnsweredAt: now, warningShownAt: cur.warningShownAt ?? now } });
    return o.action === 'CONTINUE_EXAM' ? { kind: 'continued' as const, row, repeat: false } : { kind: 'submit' as const, row };
  }, { timeout: 10000 });

  if (step.kind === 'closed') return { kind: 'closed' };
  const tab = tabSwitchView(step.row);
  if (step.kind === 'rejected') return { kind: 'rejected', code: step.code, tab };
  if (step.kind === 'continued') return { kind: 'continued', tab, repeat: step.repeat };
  const result = await finalizeAttempt({ attempt, timing: step.row, reason: 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', answers: [], requestId });
  return { kind: 'submitted', result, reason: 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', tab };
}
