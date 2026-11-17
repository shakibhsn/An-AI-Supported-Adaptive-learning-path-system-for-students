/**
 * Full Topic Exam engine: attempt lifecycle, server-authoritative deadline, autosave, tab-switch integrity, grading,
 * result, achievement and the (single) mastery update. This is the ONLY timed / integrity-checked assessment; Topic
 * Assessments never touch this file.
 *
 * Invariants (each one is covered by tests/topicExam.test.ts):
 *  - the answer key, key points and explanations stay on the server while an attempt is in progress;
 *  - the deadline is the server's; a save is accepted only inside the deadline (+ a 5 s LATENCY grace that never gives
 *    extra answering time - see assessmentTiming.service.mayAcceptSave);
 *  - finalising is claimed atomically (in_progress -> grading), so a manual submit, a timeout and a tab-switch racing each
 *    other produce exactly ONE result and at most ONE mastery update;
 *  - an automatic end with no saved answer is EXPIRED_EMPTY: not scored, no mastery, no achievement, not counted as an attempt;
 *  - mastery / TopicExamResult / learning-path changes happen only for a scored, real (non-developer) attempt that passes;
 *  - developer test attempts (isDevTest) never write any of those.
 */
import type { ExamAttempt } from '@prisma/client';
import { prisma } from '../prisma';
import { nowMs as clockNowMs, now as clockNow } from '../utils/clock';
import { logEvent } from '../utils/logger';
import { shuffleOptions, computeSubtopicBreakdown, identifyWeakSubtopics, keywordFallbackScore } from './assessment.service';
import { evaluateShortAnswer } from './llm.service';
import { mapWithConcurrency } from './aiReliability';
import { blendMastery, classifyStatus } from './mastery.service';
import { regeneratePath } from './learningPath.service';
import { buildReview } from './assessmentReview.service';
import { workedSolutionFor } from './workedSolutions.service';
import { outsideOutlineTexts } from './outsideOutline.service';
import { devToolsAllowedFor } from './userRole.service';
import { providerName } from './codeExecution/registry';
import { codingPoolFor, codingSnapshots, gradeCodingAnswer, CodingServed } from './codingService';
import {
  SubmitReason, TIMING_DEFAULTS, timingConfig, mayAcceptSave, isFinalisableAfterDeadline, normalizeWarningState, onTabHidden, onWarningChoice,
  savesBlockedByWarning, validateAnswerInput, summarizeResults, countSavedAnswers, StoredAnswer, WarningState,
} from './assessmentTiming.service';
import { ExamRules, ExamQuestionType, EXAM_QUESTION_TYPES, loadExamRules, totalRequested, computeFinalTestDuration } from './examConfig.service';
import { getExamUnlock } from './examEligibility.service';
import { selectExamQuestions, PoolQuestion } from './examSelection.service';
import { finalTestGradingMode, newPendingGrading, blankAnswerGrading, needsReviewGrading, usableRubric, parseReference, totals, FtCriterion, FtReference, AnswerGrading } from './finalTestGradingCore';
import { isQueued, isAwaitingGrade, provisionalResult, queueEstimate, analysisFor, hasGradingRecords, recommendationsFor } from './finalTestResult.service';
import { isGeminiConfigured, isGeminiVerified } from './geminiClient';
import { geminiDailyExhausted } from './geminiDailyBudget';

const MAX_PARALLEL_GRADING = 3;
/** An attempt in any of these states is still open: a student cannot start another one beside it. 'pending_review' = submitted, waiting for a human to confirm some marks. */
const OPEN_STATUSES = ['in_progress', 'grading', 'pending_review', 'pending_regrade', 'regrading'];
/**
 * Legacy (synchronous) grading, AI unavailable: a written answer that only got the keyword estimate is NOT an official mark. The attempt is submitted and kept as
 * 'pending_regrade' - the answers are stored, no percentage / pass / achievement / mastery / best-result exists, and it does NOT use up one of the student's attempts
 * (attempts are counted from 'completed' only). The student presses "Re-check marking" when the AI is back: the claim 'pending_regrade' -> 'regrading' is atomic, only the
 * provisional answers are marked again (confirmed AI marks are kept), and the attempt completes through the normal transaction exactly once. 'regrading' is a different
 * status from 'grading' on purpose, so the Final Test queue worker and the stale-claim sweeper never treat these attempts as theirs.
 */
export const PENDING_REGRADE = 'pending_regrade';
export const REGRADING = 'regrading';
export const isRegradeState = (s: string) => s === PENDING_REGRADE || s === REGRADING;
const REGRADE_COOLDOWN_MS = process.env.EXAM_REGRADE_COOLDOWN_MS !== undefined && process.env.EXAM_REGRADE_COOLDOWN_MS !== '' ? Math.max(0, Number(process.env.EXAM_REGRADE_COOLDOWN_MS) || 0) : 20_000;
const lastRegradeAt = new Map<string, number>();
const GRADING_DEADLINE_MS = 60000;

export interface ExamServedQ {
  id: string;
  questionType: string;
  question: string;
  subtopic: string | null;
  options?: { letter: string; text: string }[];
  correctAnswer?: string;
  expectedConcepts?: string[];
  maxScore: number;
  estimatedMinutes?: number; // solving-time estimate used for the complexity-based duration (frozen in the snapshot)
  bankVersionId?: string; // set when the question came from the Developer-managed question bank: the exact published version served
  rubric?: FtCriterion[]; // bank questions only: the marking rubric (kept on the server; never part of clientQuestion)
  reference?: FtReference; // bank questions only: model answer / worked solution for the semantic grader (kept on the server)
  coding?: CodingServed; // CODING only: statement parts + SAMPLE cases (hidden cases are never stored here)
}

type Fail = { ok: false; status: number; code: string; error: string; extra?: Record<string, unknown> };
const fail = (status: number, code: string, error: string, extra?: Record<string, unknown>): Fail => ({ ok: false, status, code, error, extra });
export type Result<T> = ({ ok: true } & T) | Fail;

const isAuto = (r: SubmitReason) => r !== 'MANUAL';

// ------------------------------------------------------------------------------------------------------------
// Views (what the browser may see)
// ------------------------------------------------------------------------------------------------------------

/** The browser's copy of a question: NO answer key, key points or explanation. */
export function clientQuestion(q: ExamServedQ) {
  return { id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, maxScore: q.maxScore, ...(q.questionType === 'MCQ' ? { options: (q.options || []).map((o) => ({ letter: o.letter, text: o.text })) } : {}), ...(q.questionType === 'CODING' && q.coding ? { coding: { ...q.coding, runner: providerName() } } : {}) }; // runner: 'none' | 'fake' - lets the page say plainly that real execution is unavailable
}

export function timingView(a: Pick<ExamAttempt, 'startedAt' | 'deadlineAt'>, atMs = clockNowMs()) {
  const deadline = a.deadlineAt.getTime();
  return { startedAt: a.startedAt.toISOString(), deadlineAt: a.deadlineAt.toISOString(), serverNow: new Date(atMs).toISOString(), remainingMs: Math.max(0, deadline - atMs), graceMs: timingConfig().graceMs };
}

export function tabView(a: Pick<ExamAttempt, 'tabSwitchCount' | 'warningState' | 'warningShownAt'>) {
  const ws = normalizeWarningState(a.warningState);
  return { tabSwitchCount: a.tabSwitchCount, warningState: ws, confirmationRequired: ws === 'PENDING' && !!a.warningShownAt };
}

function savedMap(a: Pick<ExamAttempt, 'savedAnswers'>) {
  const out: Record<string, { selectedAnswer?: string; answerText?: string }> = {};
  for (const [qid, v] of Object.entries((a.savedAnswers as unknown as Record<string, StoredAnswer>) || {})) {
    out[qid] = { ...(v.selectedAnswer !== undefined ? { selectedAnswer: v.selectedAnswer } : {}), ...(v.answerText !== undefined ? { answerText: v.answerText } : {}) };
  }
  return out;
}

export function rulesView(r: ExamRules) {
  return {
    durationMinutes: Math.round(r.durationSeconds / 60), passPercentage: r.passPercentage, maxAttempts: r.maxAttempts, cooldownHours: r.cooldownHours,
    requestedQuestions: totalRequested(r.distribution), distribution: r.distribution,
    integrity: { freeWarnings: 1, secondLeaveSubmitsImmediately: true, note: 'Leaving this tab is detected by your browser reporting the page as hidden. The first time you will be asked on return whether to continue; the second time the exam is submitted immediately. This is a signal, not proof of misconduct.' },
  };
}

// ------------------------------------------------------------------------------------------------------------
// Question pool
// ------------------------------------------------------------------------------------------------------------

/**
 * Final Test questions come from the Developer-managed question bank (ExamQuestion / ExamQuestionVersion): ONLY versions that are VERIFIED, PUBLISHED and
 * IN_OUTLINE, of ACTIVE questions of THIS topic. FINAL_TEST_SOURCE selects the source: "bank" (default: nothing else is ever served), "legacy" (the old
 * practice-question pool, only for the legacy test suites) or "bank_then_legacy". An unpublished, unverified, archived or other-topic question is never served.
 */
export const finalTestSource = (): 'bank' | 'legacy' | 'both' => (process.env.FINAL_TEST_SOURCE === 'legacy' ? 'legacy' : process.env.FINAL_TEST_SOURCE === 'bank_then_legacy' ? 'both' : 'bank');
async function loadBankPool(topicId: string): Promise<PoolQuestion[]> {
  try {
    const rows = (await prisma.$queryRawUnsafe(`SELECT v.id AS "versionId", q."questionType", q.subtopic, v.stem, v.marks, v."expectedMinutes", v.rubric, v."workedSolution" FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id=q."currentPublishedVersionId"
      WHERE q."topicId"=$1 AND q.lifecycle='ACTIVE' AND v."verificationStatus"='VERIFIED' AND v."publicationStatus"='PUBLISHED' AND v."outlineStatus"='IN_OUTLINE' AND q."questionType" IN ('PROBLEM_SOLVING','SHORT_ANSWER')`, topicId)) as any[];
    return rows.map((r) => ({ id: 'bank:' + r.versionId, question: r.stem, questionType: r.questionType, subtopic: r.subtopic ?? null, expectedConcepts: (Array.isArray(r.rubric) ? r.rubric : []).map((c: any) => String(c?.text ?? '')).filter(Boolean), maxScore: Number(r.marks), estimatedMinutes: Number(r.expectedMinutes), rubric: r.rubric, reference: parseReference(r.workedSolution) } as unknown as PoolQuestion));
  } catch { return []; }      // the question-bank tables are not available: no bank questions
}
async function loadPool(topicId: string) {
  const src = finalTestSource();
  const bank = src === 'legacy' ? [] : await loadBankPool(topicId);
  if (src === 'bank') return [...bank, ...((await codingPoolFor(topicId)) as unknown as PoolQuestion[])];
  const rows = await prisma.practiceQuestion.findMany({
    where: { topicId, isFollowUp: false, subtopic: { not: null }, questionType: { in: ['MCQ', 'SHORT_ANSWER', 'PROBLEM_SOLVING'] } },
    select: { id: true, question: true, questionType: true, subtopic: true, options: true, correctAnswer: true, expectedConcepts: true, maxScore: true },
  });
  // questions outside the approved outline are never exam questions (they stay in the bank for practice)
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { name: true, course: { select: { code: true } } } });
  const out = topic ? outsideOutlineTexts(topic.course?.code, topic.name) : new Set<string>();
  const coding = await codingPoolFor(topicId); // [] unless a provider is configured and active problems exist
  return [...bank, ...(rows as unknown as PoolQuestion[]).filter((q) => !out.has(q.question)), ...(coding as unknown as PoolQuestion[])];
}

async function seenQuestionIds(userId: string, topicId: string): Promise<Set<string>> {
  const seen = new Set<string>();
  const topicAttempts = await prisma.assessmentAttempt.findMany({ where: { userId, topicId }, select: { questionIds: true } });
  for (const a of topicAttempts) for (const id of (a.questionIds as string[]) || []) seen.add(id);
  const exams = await prisma.examAttempt.findMany({ where: { userId, topicId, isDevTest: false }, select: { servedQuestions: true } });
  for (const e of exams) for (const q of (e.servedQuestions as unknown as ExamServedQ[]) || []) seen.add(q.id);
  return seen;
}

export async function describeAvailability(topicId: string, rules: ExamRules) {
  const sel = selectExamQuestions(await loadPool(topicId), rules.distribution);
  const planned = sel.selected.length;
  const dur = computeFinalTestDuration(sel.selected, rules.durationSeconds);
  return {
    plannedDurationMinutes: dur.minutes, durationMode: dur.mode, bufferPercent: dur.bufferPercent,
    eligibleCount: sel.eligibleCount,
    plannedQuestions: planned,
    requestedQuestions: totalRequested(rules.distribution),
    shortage: sel.shortage,
    notice: sel.shortage.CODING && sel.shortage.CODING.got === 0 && Object.keys(sel.shortage).length === 1
      ? `This exam currently has ${planned} questions. Coding questions are not available yet.`
      : Object.keys(sel.shortage).length > 0 ? `This exam currently has ${planned} questions; ${totalRequested(rules.distribution)} are configured but not enough eligible questions exist.` : null,
  };
}

// ------------------------------------------------------------------------------------------------------------
// State
// ------------------------------------------------------------------------------------------------------------

async function realCompleted(userId: string, topicId: string) {
  return prisma.examAttempt.findMany({ where: { userId, topicId, isDevTest: false, status: 'completed' }, orderBy: { submittedAt: 'desc' }, select: { id: true, percentage: true, passed: true, submittedAt: true, attemptNumber: true } });
}

export async function getExamState(userId: string, topicId: string) {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { id: true, name: true, courseId: true } });
  if (!topic) return null;
  const rules = await loadExamRules(topicId);
  const unlock = await getExamUnlock(userId, topicId);
  const done = await realCompleted(userId, topicId);
  const result = await prisma.topicExamResult.findUnique({ where: { userId_topicId: { userId, topicId } } });
  let active = await prisma.examAttempt.findFirst({ where: { userId, topicId, isDevTest: false, status: { in: OPEN_STATUSES } }, orderBy: { startedAt: 'desc' } });
  if (active) { await settleIfDue(active.id); active = await prisma.examAttempt.findFirst({ where: { userId, topicId, isDevTest: false, status: { in: OPEN_STATUSES } }, orderBy: { startedAt: 'desc' } }); }
  const used = done.length;
  const passed = !!result?.passed;
  const availability = unlock.unlocked ? await describeAvailability(topicId, rules) : null;
  const last = done[0] || null;
  const cooldownEnds = last && !passed && last.submittedAt ? new Date(last.submittedAt.getTime() + rules.cooldownHours * 3600 * 1000) : null;
  let blocked: { code: string; message: string } | null = null;
  if (!unlock.eligible) blocked = { code: 'NOT_ELIGIBLE', message: unlock.reason || 'This topic does not have a Full Topic Exam.' };
  else if (!unlock.unlocked) blocked = { code: 'LOCKED', message: 'Complete the topic assessments to unlock this exam.' };
  else if (passed) blocked = { code: 'ALREADY_PASSED', message: 'You have already passed this exam.' };
  else if (used >= rules.maxAttempts) blocked = { code: 'ATTEMPTS_EXHAUSTED', message: 'You have used all of your attempts.' };
  else if (cooldownEnds && cooldownEnds.getTime() > clockNowMs()) blocked = { code: 'COOLDOWN', message: `You can retake the exam after ${cooldownEnds.toISOString()}.` };
  else if (availability && availability.plannedQuestions === 0) blocked = { code: 'NO_QUESTIONS', message: 'There are not enough eligible questions to build this exam yet.' };
  return {
    topicId, topicName: topic.name,
    eligible: unlock.eligible, unlocked: unlock.unlocked, reason: unlock.reason, prerequisites: unlock.prerequisites, missing: unlock.missing,
    rules: rulesView(rules), availability,
    attempts: { used, remaining: Math.max(0, rules.maxAttempts - used), passed, bestPercentage: result?.bestPercentage ?? null, achievementTitle: result?.passed ? result.achievementTitle ?? rules.achievementTitle : null, availableAt: cooldownEnds && cooldownEnds.getTime() > clockNowMs() ? cooldownEnds.toISOString() : null },
    canStart: !!active || !blocked, blocked: active ? null : blocked,
    activeAttempt: active && active.status === 'in_progress' ? { id: active.id, ...timingView(active) } : null,
    // submitted, but the result is not confirmed yet (being graded, or waiting for a teacher): the page shows "result pending", not a new start button
    pendingResult: active && (active.status === 'grading' || active.status === 'pending_review' || isRegradeState(active.status)) ? { attemptId: active.id, status: active.status, ...(isRegradeState(active.status) ? { canRegrade: true } : {}) } : null,
    lastAttempt: last ? { id: last.id, percentage: last.percentage, passed: last.passed, submittedAt: last.submittedAt?.toISOString() ?? null } : null,
    // display hint only (the page shows the developer panel when true); every /api/dev call is authorised again by the server
    devTools: await devToolsAllowedFor(userId),
  };
}

// ------------------------------------------------------------------------------------------------------------
// Start
// ------------------------------------------------------------------------------------------------------------

export interface StartOptions { isDevTest?: boolean; skipUnlock?: boolean; ignoreAttemptLimits?: boolean; durationSecondsOverride?: number; distributionOverride?: Record<ExamQuestionType, number>; testingOverrideId?: string }

export async function startExam(userId: string, topicId: string, opts: StartOptions = {}): Promise<Result<{ attemptId: string; resumed: boolean }>> {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { id: true } });
  if (!topic) return fail(404, 'TOPIC_NOT_FOUND', 'Topic not found.');
  const isDev = !!opts.isDevTest;
  const baseRules = await loadExamRules(topicId);
  // only the developer start endpoint can pass a distribution override; students never reach this branch
  const rules = isDev && opts.distributionOverride ? { ...baseRules, distribution: opts.distributionOverride } : baseRules;

  // an unfinished attempt is resumed, never duplicated (after settling it if its time already ran out)
  const open = await prisma.examAttempt.findFirst({ where: { userId, topicId, isDevTest: isDev, status: { in: OPEN_STATUSES } }, orderBy: { startedAt: 'desc' } });
  if (open) {
    await settleIfDue(open.id);
    const again = await prisma.examAttempt.findUnique({ where: { id: open.id } });
    if (again && again.status === 'in_progress') return { ok: true, attemptId: again.id, resumed: true };
  }

  if (!opts.skipUnlock) {
    const unlock = await getExamUnlock(userId, topicId);
    if (!unlock.eligible) return fail(403, 'NOT_ELIGIBLE', unlock.reason || 'This topic does not have a Full Topic Exam.');
    if (!unlock.unlocked) return fail(403, 'LOCKED', 'The Full Topic Exam is locked. Complete the topic assessments first.', { missing: unlock.missing, prerequisites: unlock.prerequisites });
  }
  if (!isDev && !opts.ignoreAttemptLimits) {
    const result = await prisma.topicExamResult.findUnique({ where: { userId_topicId: { userId, topicId } } });
    if (result?.passed) return fail(409, 'ALREADY_PASSED', 'You have already passed this exam.');
    const done = await realCompleted(userId, topicId);
    if (done.length >= rules.maxAttempts) return fail(403, 'ATTEMPTS_EXHAUSTED', 'You have used all of your attempts for this exam.', { attemptsUsed: done.length, maxAttempts: rules.maxAttempts });
    const last = done[0];
    if (last?.submittedAt) {
      const ends = last.submittedAt.getTime() + rules.cooldownHours * 3600 * 1000;
      if (ends > clockNowMs()) return fail(429, 'COOLDOWN', 'Please wait before retaking the exam.', { availableAt: new Date(ends).toISOString() });
    }
  }

  const pool = await loadPool(topicId);
  const sel = selectExamQuestions(pool, rules.distribution, await seenQuestionIds(userId, topicId));
  if (sel.selected.length === 0) return fail(409, 'NO_QUESTIONS', 'There are not enough eligible questions to build this exam yet.', { eligibleCount: sel.eligibleCount });

  const codingSnap = await codingSnapshots(sel.selected.filter((q) => q.questionType === 'CODING').map((q) => q.id));
  const served: ExamServedQ[] = sel.selected.map((q) => {
    if (q.questionType === 'CODING') {
      const c = codingSnap.get(q.id)!;
      const { statement, subtopic, maxScore, ...coding } = c;
      return { id: q.id, questionType: 'CODING', question: statement, subtopic, maxScore, coding };
    }
    if (q.questionType === 'MCQ') {
      const sh = shuffleOptions(q.options as { letter: string; text: string }[], String(q.correctAnswer).trim().toUpperCase());
      return { id: q.id, questionType: 'MCQ', question: q.question, subtopic: q.subtopic, options: sh.options, correctAnswer: sh.correctAnswer, maxScore: q.maxScore ?? 1 };
    }
    return { id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, expectedConcepts: (q.expectedConcepts as string[]).filter((c) => typeof c === 'string' && c.trim()), maxScore: q.maxScore ?? 1, ...(q.estimatedMinutes ? { estimatedMinutes: q.estimatedMinutes } : {}), ...(q.id.startsWith('bank:') ? { bankVersionId: q.id.slice(5), rubric: (q as unknown as { rubric?: FtCriterion[] }).rubric, reference: (q as unknown as { reference?: FtReference }).reference } : {}) };
  });
  const computed = computeFinalTestDuration(served.map((q) => ({ questionType: q.questionType, estimatedMinutes: q.estimatedMinutes })), rules.durationSeconds);
  const durationSeconds = opts.durationSecondsOverride && opts.durationSecondsOverride > 0 ? opts.durationSecondsOverride : computed.seconds;
  const startedAt = clockNow();
  const deadlineAt = new Date(startedAt.getTime() + durationSeconds * 1000);

  const created = await prisma.$transaction(async (tx) => {
    // one writer per student+topic: the check-then-create below cannot race with a second tab/request
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId + ':' + topicId + ':' + (isDev ? 'dev' : 'real')}))`;
    const existing = await tx.examAttempt.findFirst({ where: { userId, topicId, isDevTest: isDev, status: { in: OPEN_STATUSES } } });
    if (existing) return { id: existing.id, resumed: true };
    const n = await tx.examAttempt.count({ where: { userId, topicId, isDevTest: isDev, status: 'completed' } });
    const row = await tx.examAttempt.create({
      data: {
        userId, topicId, attemptNumber: n + 1, isDevTest: isDev, startedAt, deadlineAt,
        configSnapshot: { ...rules, durationSeconds, durationBasis: computed, ...(isDev && opts.testingOverrideId ? { testingOverrideId: opts.testingOverrideId } : {}) } as never, servedQuestions: served as never,
        shortage: (Object.keys(sel.shortage).length ? sel.shortage : null) as never,
      },
    });
    return { id: row.id, resumed: false };
  });
  logEvent('info', 'exam.started', { attemptId: created.id, topicId, isDevTest: isDev, questions: served.length });
  return { ok: true, attemptId: created.id, resumed: created.resumed };
}

// ------------------------------------------------------------------------------------------------------------
// Reading an attempt
// ------------------------------------------------------------------------------------------------------------

export async function getAttemptView(userId: string, attemptId: string) {
  let a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a || a.userId !== userId) return null;
  if (a.status === 'in_progress' || a.status === 'grading') { await settleIfDue(a.id); a = (await prisma.examAttempt.findUnique({ where: { id: attemptId } })) || a; }
  const served = a.servedQuestions as unknown as ExamServedQ[];
  const rules = rulesView(a.configSnapshot as unknown as ExamRules);
  const testingSession = !!(a.configSnapshot as { testingOverrideId?: string } | null)?.testingOverrideId;   // a Developer-granted testing session of a real student (not counted)
  const base = { attemptId: a.id, topicId: a.topicId, status: a.status, isDevTest: a.isDevTest, testingSession, attemptNumber: a.attemptNumber, rules };
  if (a.status === 'in_progress') {
    return { ...base, questions: served.map(clientQuestion), savedAnswers: savedMap(a), rev: a.rev, timing: timingView(a), tab: tabView(a), shortage: a.shortage };
  }
  return { ...base, submitReason: a.submitReason, result: a.status === 'grading' && !isQueued(a) ? null : await resultFor(a) };   // (a pending_regrade attempt shows its provisional view)
}

// ------------------------------------------------------------------------------------------------------------
// Autosave
// ------------------------------------------------------------------------------------------------------------

export interface SaveItem { questionId: string; selectedAnswer?: unknown; answerText?: unknown; rev?: number }
export type SaveOutcome = { ok: true; ignored: boolean; answeredCount: number } | Fail;

export async function applyExamSaves(userId: string, attemptId: string, items: SaveItem[], opts: { answeredAtMs?: number | null; atMs?: number } = {}): Promise<SaveOutcome> {
  const atMs = opts.atMs ?? clockNowMs();
  const cfg = timingConfig();
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; userId: string }[]>`SELECT "status", "userId" FROM "ExamAttempt" WHERE "id" = ${attemptId} FOR UPDATE`;
    if (locked.length === 0 || locked[0].userId !== userId) return fail(404, 'NOT_FOUND', 'Exam attempt not found.') as SaveOutcome;
    if (locked[0].status !== 'in_progress') return fail(409, 'ATTEMPT_CLOSED', 'This exam has already ended.') as SaveOutcome;
    const a = await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    if (savesBlockedByWarning(normalizeWarningState(a.warningState), a.warningShownAt)) return fail(409, 'CONFIRMATION_REQUIRED', 'Please answer the question about continuing the exam first.') as SaveOutcome;
    if (!mayAcceptSave(a.deadlineAt.getTime(), atMs, cfg.graceMs, opts.answeredAtMs)) return fail(409, 'DEADLINE_PASSED', 'The time limit has passed; this answer was not saved.') as SaveOutcome;
    const served = new Map((a.servedQuestions as unknown as ExamServedQ[]).map((q) => [q.id, q]));
    const saved = { ...((a.savedAnswers as unknown as Record<string, StoredAnswer>) || {}) };
    let changed = 0;
    for (const it of items) {
      if (served.get(it.questionId)?.questionType === 'CODING') continue; // coding answers are written ONLY by code/submit (a blank final-submit entry must not erase submitted code)
      const check = validateAnswerInput(served.get(it.questionId), { selectedAnswer: it.selectedAnswer, answerText: it.answerText });
      if (!check.ok) return fail(400, 'INVALID', check.error) as SaveOutcome;
      const prev = saved[it.questionId];
      if (typeof it.rev === 'number' && prev && typeof prev.rev === 'number' && it.rev <= prev.rev) continue; // stale retry
      if (check.entry === null) { if (prev) { delete saved[it.questionId]; changed++; } }
      else { saved[it.questionId] = { ...check.entry, savedAt: new Date(atMs).toISOString(), ...(typeof it.rev === 'number' ? { rev: it.rev } : {}) }; changed++; }
    }
    if (changed > 0) await tx.examAttempt.update({ where: { id: attemptId }, data: { savedAnswers: saved as never, rev: { increment: 1 } } });
    return { ok: true, ignored: changed === 0, answeredCount: countSavedAnswers(saved) } as SaveOutcome;
  }, { timeout: 10000 });
}

// ------------------------------------------------------------------------------------------------------------
// Integrity events
// ------------------------------------------------------------------------------------------------------------

export type IntegrityOutcome = { ok: true; submitted: boolean; tab: ReturnType<typeof tabView>; result?: unknown } | Fail;

export async function recordVisibility(userId: string, attemptId: string, state: 'hidden' | 'visible', eventId: string): Promise<IntegrityOutcome> {
  const decision = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; userId: string }[]>`SELECT "status", "userId" FROM "ExamAttempt" WHERE "id" = ${attemptId} FOR UPDATE`;
    if (locked.length === 0 || locked[0].userId !== userId) return { kind: 'missing' as const };
    if (locked[0].status !== 'in_progress') return { kind: 'closed' as const };
    const a = await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    const ids = (a.eventIds as unknown as string[]) || [];
    if (ids.includes(eventId)) return { kind: 'duplicate' as const, a };
    const nextIds = [...ids.slice(-199), eventId];
    if (state === 'visible') {
      const ws = normalizeWarningState(a.warningState);
      const data: Record<string, unknown> = { eventIds: nextIds as never };
      if (ws === 'PENDING' && !a.warningShownAt) data.warningShownAt = clockNow();
      const u = await tx.examAttempt.update({ where: { id: attemptId }, data: data as never });
      return { kind: 'ok' as const, a: u, submit: false };
    }
    const next = onTabHidden({ count: a.tabSwitchCount, warningState: normalizeWarningState(a.warningState) });
    const u = await tx.examAttempt.update({ where: { id: attemptId }, data: { eventIds: nextIds as never, tabSwitchCount: next.count, warningState: next.warningState } });
    return { kind: 'ok' as const, a: u, submit: next.action === 'SUBMIT' };
  });
  if (decision.kind === 'missing') return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (decision.kind === 'closed') return fail(409, 'ATTEMPT_CLOSED', 'This exam has already ended.');
  if (decision.kind === 'duplicate') return { ok: true, submitted: false, tab: tabView(decision.a) };
  if (decision.submit) {
    const fin = await finalizeExam(attemptId, 'AUTO_SUBMITTED_TAB_SWITCH');
    const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    return { ok: true, submitted: true, tab: tabView(a), result: fin.ok ? fin.result : undefined };
  }
  return { ok: true, submitted: false, tab: tabView(decision.a) };
}

export async function answerWarning(userId: string, attemptId: string, choice: unknown): Promise<IntegrityOutcome> {
  const decision = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; userId: string }[]>`SELECT "status", "userId" FROM "ExamAttempt" WHERE "id" = ${attemptId} FOR UPDATE`;
    if (locked.length === 0 || locked[0].userId !== userId) return { kind: 'missing' as const };
    if (locked[0].status !== 'in_progress') return { kind: 'closed' as const };
    const a = await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    const out = onWarningChoice({ count: a.tabSwitchCount, warningState: normalizeWarningState(a.warningState) }, choice);
    if (!out.ok) return { kind: 'bad' as const, reason: out.reason, a };
    const u = await tx.examAttempt.update({ where: { id: attemptId }, data: { warningState: out.warningState, warningAnsweredAt: clockNow() } });
    return { kind: 'ok' as const, a: u, submit: out.action === 'SUBMIT_DECLINED' };
  });
  if (decision.kind === 'missing') return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (decision.kind === 'closed') return fail(409, 'ATTEMPT_CLOSED', 'This exam has already ended.');
  if (decision.kind === 'bad') return fail(decision.reason === 'INVALID_CHOICE' ? 400 : 409, decision.reason, decision.reason === 'INVALID_CHOICE' ? "choice must be 'CONTINUE' or 'SUBMIT'." : 'There is no pending question to answer.');
  if (decision.submit) {
    const fin = await finalizeExam(attemptId, 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED');
    const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    return { ok: true, submitted: true, tab: tabView(a), result: fin.ok ? fin.result : undefined };
  }
  return { ok: true, submitted: false, tab: tabView(decision.a) };
}

// ------------------------------------------------------------------------------------------------------------
// Submit / finalise
// ------------------------------------------------------------------------------------------------------------

export async function submitExam(userId: string, attemptId: string, finalAnswers: SaveItem[] = []): Promise<Result<{ result: unknown }>> {
  const a0 = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a0 || a0.userId !== userId) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (isAwaitingGrade(a0) || isRegradeState(a0.status)) return { ok: true, result: await resultFor(a0) };   // a second click / retry: the same single provisional result, never a second grading
  if (a0.status === 'completed' || a0.status === 'expired') return { ok: true, result: await resultFor(a0) };
  if (a0.status === 'in_progress' && finalAnswers.length > 0) {
    // the last edits ride along with the submit; they obey the same deadline rules as an autosave
    const saved = await applyExamSaves(userId, attemptId, finalAnswers);
    if (!saved.ok && saved.code !== 'DEADLINE_PASSED' && saved.code !== 'ATTEMPT_CLOSED' && saved.code !== 'CONFIRMATION_REQUIRED') return saved;
  }
  const fin = await finalizeExam(attemptId, 'MANUAL');
  if (fin.ok) return { ok: true, result: fin.result };
  // Another request (a double click, a timeout, a tab-switch) is finalising it right now: wait briefly for ITS result
  // instead of failing, so every caller gets the same single finished result.
  for (let i = 0; i < 100; i++) {
    const a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (a && (a.status === 'completed' || a.status === 'expired')) return { ok: true, result: await resultFor(a) };
    if (!a || a.status === 'in_progress') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return fail(409, 'GRADING_IN_PROGRESS', 'Your exam is being graded. Please check again in a moment.');
}

/** The initial grading record of one written answer in semantic mode: blank = 0 marks; no usable rubric / provider not ready / review-only = straight to a human. */
function queuedInitialGrading(q: ExamServedQ, text: string, mode: 'gemini' | 'review_only', gateReady: boolean, nowIso: string): AnswerGrading {
  if (!text.trim()) return blankAnswerGrading(q.maxScore, nowIso);
  const base = newPendingGrading(q.maxScore, nowIso);
  if (!usableRubric(q.rubric, q.maxScore)) return needsReviewGrading(base, ['NO_USABLE_RUBRIC'], nowIso);
  if (mode === 'review_only') return needsReviewGrading(base, ['REVIEW_ONLY_MODE'], nowIso);
  if (!gateReady) return needsReviewGrading(base, [geminiDailyExhausted() ? 'QUOTA_EXHAUSTED' : 'PROVIDER_NOT_READY'], nowIso);
  return base;
}

/** The graded list of a queued attempt, rebuilt from its STORED records (confirmed marks only) so completion never grades anything again. */
function gradedFromStored(a: ExamAttempt, served: ExamServedQ[]) {
  const stored = (a.results as unknown as Record<string, any>) || {};
  return served.map((q) => {
    const r = stored[q.id] || {};
    if (r.notGraded) return { q, earned: 0, notGraded: true, result: r };
    const g = r.grading as AnswerGrading | undefined;
    const earned = g ? g.awarded ?? 0 : Number(r.earned) || 0;
    const result = g ? { ...r, earned, feedback: g.feedback || r.feedback || '', source: g.provider === 'human' ? 'human' : g.provider === 'none' ? 'none' : 'llm', ...(g.provider && g.provider !== 'none' ? { provider: g.provider } : {}) } : r;
    return { q, earned, notGraded: false, result };
  });
}

function answersFromSaved(a: Pick<ExamAttempt, 'savedAnswers'>) {
  const out = new Map<string, { selectedAnswer?: string; answerText?: string }>();
  for (const [qid, v] of Object.entries((a.savedAnswers as unknown as Record<string, StoredAnswer>) || {})) out.set(qid, { selectedAnswer: v.selectedAnswer, answerText: v.answerText });
  return out;
}

export async function finalizeExam(attemptId: string, requested: SubmitReason, opts: { settled?: boolean; regrade?: boolean } = {}): Promise<Result<{ result: unknown }>> {
  // opts.settled: every answer of a queued attempt is now confirmed (by the grader or a human): complete it from the STORED grading records, no re-grading.
  // opts.regrade: called by regradeExam, which has ALREADY claimed the attempt (pending_regrade -> regrading); confirmed AI marks are kept, only provisional answers are marked again.
  const claim = opts.settled || opts.regrade ? { count: 1 } : await prisma.examAttempt.updateMany({ where: { id: attemptId, status: 'in_progress' }, data: { status: 'grading', gradingStartedAt: clockNow() } });
  if (claim.count !== 1) return fail(409, 'LOST', 'Another request is already finalising this exam.');
  try {
    const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    const served = a.servedQuestions as unknown as ExamServedQ[];
    const rules = a.configSnapshot as unknown as ExamRules;
    const saved = answersFromSaved(a);
    const answeredCount = countSavedAnswers(a.savedAnswers as never);
    const topic = await prisma.topic.findUnique({ where: { id: a.topicId }, select: { name: true, courseId: true } });
    const tab = { tabSwitchCount: a.tabSwitchCount, warningState: normalizeWarningState(a.warningState) as WarningState };
    const common0 = { attemptId: a.id, topicId: a.topicId, topicName: topic?.name, attemptNumber: a.attemptNumber, isDevTest: a.isDevTest, ...tab, studentChoseSubmit: requested === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', shortage: a.shortage };
    const common = (opts.settled && (a.resultSummary as { common?: unknown } | null)?.common ? (a.resultSummary as unknown as { common: typeof common0 }).common : common0);
    // semantic grading is opt-in (FINAL_TEST_GRADING_PROVIDER); unset keeps the previous synchronous behaviour exactly
    const gradingMode = finalTestGradingMode();
    const queuedMode = gradingMode !== 'legacy' && served.some((q) => q.questionType === 'SHORT_ANSWER' || q.questionType === 'PROBLEM_SOLVING');
    const nowIso = clockNow().toISOString();
    const gateReady = isGeminiConfigured() && isGeminiVerified() && !geminiDailyExhausted();

    // automatic end with nothing saved: closed, not scored, no mastery / achievement / attempt used
    if (!opts.settled && !opts.regrade && isAuto(requested) && answeredCount === 0) {
      const maxScore = served.reduce((x, q) => x + q.maxScore, 0);
      const payload = { ...common, status: 'expired', submitReason: 'EXPIRED_EMPTY', autoSubmitted: true, score: null, maxScore, percentage: null, passed: null, passPercentage: rules.passPercentage, notice: 'No answers were saved before the exam ended, so it was not scored and did not use one of your attempts.' };
      await prisma.examAttempt.update({ where: { id: a.id }, data: { status: 'expired', submittedAt: clockNow(), submitReason: 'EXPIRED_EMPTY', autoSubmitted: true, resultSummary: payload as never } });
      logEvent('info', 'exam.expired_empty', { attemptId: a.id });
      return { ok: true, result: payload };
    }

    // grade
    const deadlineAt = Date.now() + GRADING_DEADLINE_MS;
    const prior = opts.regrade ? ((a.results as unknown as Record<string, any>) || {}) : {};   // a regrade keeps every mark that was officially confirmed the first time
    const graded = opts.settled ? gradedFromStored(a, served) : await mapWithConcurrency(served, MAX_PARALLEL_GRADING, async (q) => {
      const sub = saved.get(q.id);
      const kept = prior[q.id];
      if (kept && (kept.source === 'llm' || kept.source === 'tests') && kept.provider !== 'keyword') return { q, earned: Number(kept.earned) || 0, notGraded: false, result: kept };
      if (q.questionType === 'CODING') {
        const g = await gradeCodingAnswer(q.id, q.maxScore, (a.savedAnswers as unknown as Record<string, { answerText?: string; language?: string }>)[q.id]);
        if (!g.graded) return { q, earned: 0, notGraded: true, result: { questionType: q.questionType, notGraded: true, reason: g.reason, answerText: sub?.answerText || '', earned: 0, maxScore: q.maxScore } };
        return { q, earned: g.earned, notGraded: false, result: { questionType: q.questionType, answerText: sub?.answerText || '', language: g.language, passedCases: g.passedCases, totalCases: g.totalCases, earned: g.earned, maxScore: q.maxScore, source: 'tests' } };
      }
      if (q.questionType === 'MCQ') {
        const sel = (sub?.selectedAnswer || '').trim().toUpperCase();
        const isCorrect = !!sel && sel === (q.correctAnswer || '').trim().toUpperCase();
        return { q, earned: isCorrect ? q.maxScore : 0, result: { questionType: q.questionType, selectedAnswer: sel || null, isCorrect, earned: isCorrect ? q.maxScore : 0, maxScore: q.maxScore } };
      }
      if (queuedMode) {   // semantic grading: nothing is graded inside this request; the answer is queued (or sent straight to review when it cannot be graded reliably)
        const text0 = sub?.answerText || '';
        const g = queuedInitialGrading(q, text0, gradingMode as 'gemini' | 'review_only', gateReady, nowIso);
        return { q, earned: g.state === 'GRADED' ? g.awarded ?? 0 : 0, notGraded: false, result: { questionType: q.questionType, answerText: text0, earned: g.state === 'GRADED' ? g.awarded ?? 0 : null, maxScore: q.maxScore, feedback: g.feedback, source: g.state === 'GRADED' ? 'none' : 'queued', grading: g } };
      }
      const text = sub?.answerText || '';
      let earned = 0; let feedback = ''; let source: 'llm' | 'fallback' = 'fallback';
      // provider (additive, older results simply lack it): who actually graded - 'groq', 'gemini' (optional fallback) or 'keyword'
      let provider: 'groq' | 'gemini' | 'anthropic' | 'keyword' | undefined;
      if (text.trim()) {
        const ev = Date.now() < deadlineAt ? await evaluateShortAnswer({ question: q.question, studentAnswer: text, expectedConcepts: q.expectedConcepts || [], maxScore: q.maxScore }, {}) : null;
        if (ev && ev.success) { earned = ev.earnedScore; feedback = ev.feedback; source = 'llm'; provider = ev.provider ?? 'groq'; }
        else { earned = keywordFallbackScore(text, q.expectedConcepts || [], q.maxScore).earned; feedback = 'AI evaluation was temporarily unavailable, so this was scored by keyword match against the expected concepts.'; provider = 'keyword'; }
      }
      return { q, earned, result: { questionType: q.questionType, answerText: text, earned, maxScore: q.maxScore, feedback, source, ...(provider ? { provider } : {}) } };
    });

    if (queuedMode && !opts.settled) {
      const items = graded.filter((g) => !(g as { notGraded?: boolean }).notGraded).map((g) => { const gr = (g.result as { grading?: AnswerGrading }).grading; return gr ? { max: g.q.maxScore, awarded: gr.awarded, state: gr.state } : { max: g.q.maxScore, awarded: g.earned }; });
      const t = totals(items);
      if (t.pending > 0 || t.awaitingReview > 0) {
        const queuedResults: Record<string, unknown> = {};
        for (const g of graded) queuedResults[g.q.id] = g.result;
        await prisma.examAttempt.update({ where: { id: a.id }, data: {
          status: t.pending > 0 ? 'grading' : 'pending_review', results: queuedResults as never,
          resultSummary: { queued: t.pending > 0, common, submitReason: requested, queuedAt: nowIso } as never,
          submittedAt: clockNow(), submitReason: requested, autoSubmitted: isAuto(requested), gradingStartedAt: clockNow(),
        } });
        logEvent('info', 'exam.grading_queued', { attemptId: a.id, pending: t.pending, awaitingReview: t.awaitingReview, isDevTest: a.isDevTest });
        return { ok: true, result: await resultFor(await prisma.examAttempt.findUniqueOrThrow({ where: { id: a.id } })) };
      }
      // everything settled at once (blank answers, multiple choice): complete normally below
    }

    // AI unavailable for some written answer (legacy synchronous grading): NOT an official result. Keep the attempt as 'pending_regrade' with the answers stored; it does
    // not use an attempt, has no percentage / pass / achievement / mastery, and can be marked again later (regradeExam). Developer test attempts keep their own provisional path.
    const keywordPending = graded.filter((g) => (g.result as { provider?: string } | undefined)?.provider === 'keyword').length;
    if (keywordPending > 0 && !a.isDevTest) {
      const pendingResults: Record<string, unknown> = {};
      for (const g of graded) pendingResults[g.q.id] = g.result;
      const moved = await prisma.examAttempt.updateMany({ where: { id: a.id, status: { in: ['grading', 'regrading'] } }, data: {
        status: PENDING_REGRADE, results: pendingResults as never,
        submittedAt: a.submittedAt ?? clockNow(), ...(opts.regrade ? {} : { submitReason: requested, autoSubmitted: isAuto(requested) }),
        resultSummary: { common, regradePending: true, keywordAnswers: keywordPending, savedAt: nowIso } as never,
      } });
      if (moved.count !== 1) throw new Error('Exam attempt was not in a grading state when moving to pending_regrade.');
      logEvent('info', 'exam.pending_regrade', { attemptId: a.id, keywordAnswers: keywordPending, regrade: !!opts.regrade });
      return { ok: true, result: await resultFor(await prisma.examAttempt.findUniqueOrThrow({ where: { id: a.id } })) };
    }

    let earnedTotal = 0; let possibleTotal = 0;
    const results: Record<string, unknown> = {};
    const entries: { subtopic: string | null; earned: number; possible: number }[] = [];
    const byTypeAcc: Record<string, { earned: number; possible: number; correct: number; total: number }> = {};
    let codingUngraded = 0;
    for (const g of graded) {
      results[g.q.id] = g.result;
      if ((g as { notGraded?: boolean }).notGraded) { codingUngraded++; continue; } // never silently scored: left out of the totals
      earnedTotal += g.earned; possibleTotal += g.q.maxScore;
      entries.push({ subtopic: g.q.subtopic, earned: g.earned, possible: g.q.maxScore });
      const t = (byTypeAcc[g.q.questionType] ||= { earned: 0, possible: 0, correct: 0, total: 0 });
      t.earned += g.earned; t.possible += g.q.maxScore; t.total++; if (g.earned >= g.q.maxScore) t.correct++;
    }
    const percentage = possibleTotal > 0 ? Math.round((earnedTotal / possibleTotal) * 1000) / 10 : 0;
    // A written answer that only got the keyword estimate (AI unavailable) is NOT an official mark: like an ungraded coding question it makes the
    // attempt provisional - no pass, no achievement, no best-result or mastery record.
    const keywordEstimated = graded.filter((g) => (g.result as { provider?: string } | undefined)?.provider === 'keyword').length;
    codingUngraded += keywordEstimated;
    const passed = codingUngraded === 0 && percentage >= rules.passPercentage;
    const summary = summarizeResults(served.map((q) => ({ id: q.id, questionType: q.questionType, maxScore: q.maxScore })), results as never);
    const subtopicBreakdown = computeSubtopicBreakdown(entries);
    const weakSubtopics = identifyWeakSubtopics(subtopicBreakdown);
    const byType = Object.fromEntries(Object.entries(byTypeAcc).map(([k, v]) => [k, { ...v, earned: Math.round(v.earned * 100) / 100, percentage: v.possible > 0 ? Math.round((v.earned / v.possible) * 1000) / 10 : 0 }]));
    const reason: SubmitReason = requested;

    // result + (for a real, passing attempt) achievement + the single mastery update, all or nothing
    const applied = await prisma.$transaction(async (tx) => {
      const done = await tx.examAttempt.updateMany({ where: { id: a.id, status: { in: ['grading', 'pending_review', 'regrading'] } }, data: { status: 'completed' } });
      if (done.count !== 1) throw new Error('Exam attempt was not in the grading state when finalising.');
      let mastery: { previous: number | null; current: number; status: string } | null = null;
      let achievement: { title: string; message: string } | null = null;
      let masteryChanged = false;
      if (!a.isDevTest && codingUngraded === 0) { // a provisional attempt (a coding question could not be graded) records no progress
        const prior = await tx.topicExamResult.findUnique({ where: { userId_topicId: { userId: a.userId, topicId: a.topicId } } });
        const better = !prior || percentage > prior.bestPercentage;
        const firstPass = passed && !prior?.passed;
        await tx.topicExamResult.upsert({
          where: { userId_topicId: { userId: a.userId, topicId: a.topicId } },
          create: { userId: a.userId, topicId: a.topicId, bestPercentage: percentage, bestAttemptId: a.id, passed, passedAt: passed ? clockNow() : null, attemptsUsed: 1, achievementTitle: passed ? rules.achievementTitle : null },
          update: { attemptsUsed: { increment: 1 }, ...(better ? { bestPercentage: percentage, bestAttemptId: a.id } : {}), ...(firstPass ? { passed: true, passedAt: clockNow(), achievementTitle: rules.achievementTitle } : {}) },
        });
        if (passed) {
          achievement = { title: rules.achievementTitle, message: rules.passMessage };
          const existing = await tx.topicMastery.findUnique({ where: { userId_topicId: { userId: a.userId, topicId: a.topicId } } });
          const previous = existing?.masteryPercentage ?? null;
          const blended = blendMastery(previous, percentage);
          masteryChanged = previous === null || blended !== previous;
          await tx.topicMastery.upsert({
            where: { userId_topicId: { userId: a.userId, topicId: a.topicId } },
            update: { previousPercentage: previous, masteryPercentage: blended, status: classifyStatus(blended), attempts: { increment: 1 } },
            create: { userId: a.userId, courseId: topic!.courseId, topicId: a.topicId, masteryPercentage: blended, status: classifyStatus(blended), attempts: 1 },
          });
          mastery = { previous, current: blended, status: classifyStatus(blended) };
        }
      }
      const payload = {
        ...common, status: 'completed', submitReason: reason, autoSubmitted: isAuto(reason),
        score: Math.round(earnedTotal * 100) / 100, maxScore: possibleTotal, percentage, passed, passPercentage: rules.passPercentage,
        ...summary, byType, subtopicBreakdown, weakSubtopics, provisional: summary.isProvisional || codingUngraded > 0,
        ...(codingUngraded > 0 ? { codingNotGraded: codingUngraded - keywordEstimated, ...(keywordEstimated > 0 ? { keywordEstimated, gradingStatus: 'PROVISIONAL' } : {}), notice: keywordEstimated > 0 ? 'AI marking was unavailable for some written answers, so this result is a provisional estimate. No pass, mastery or achievement was recorded.' : 'A coding question could not be graded because the code runner was unavailable. This result is provisional and no mastery or achievement was recorded.' } : {}),
        achievement, mastery, masteryApplied: !a.isDevTest && passed && codingUngraded === 0,
      };
      await tx.examAttempt.update({ where: { id: a.id }, data: { submittedAt: a.submittedAt ?? clockNow(), submitReason: reason, autoSubmitted: isAuto(reason), score: earnedTotal, maxScore: possibleTotal, percentage, passed, results: results as never, resultSummary: payload as never, masteryApplied: !a.isDevTest && passed } });
      return { payload, masteryChanged };
    }, { timeout: 15000 });

    if (applied.masteryChanged && !a.isDevTest && topic) {
      try { await regeneratePath(a.userId, topic.courseId); }
      catch (err) { logEvent('error', 'exam.path_regen_failed', { attemptId: a.id, errorMessage: err instanceof Error ? err.message : String(err) }); }
    }
    logEvent('info', 'exam.finalized', { attemptId: a.id, percentage, passed, reason, isDevTest: a.isDevTest });
    return { ok: true, result: await resultFor(await prisma.examAttempt.findUniqueOrThrow({ where: { id: a.id } })) };
  } catch (err) {
    if (opts.regrade) await prisma.examAttempt.updateMany({ where: { id: attemptId, status: REGRADING }, data: { status: PENDING_REGRADE } }).catch(() => undefined);   // a failed regrade goes back to waiting; the answers are never reopened
    else if (!opts.settled) await prisma.examAttempt.updateMany({ where: { id: attemptId, status: 'grading' }, data: { status: 'in_progress' } }).catch(() => undefined);   // a settled completion must never reopen the student's answers
    logEvent('error', 'exam.finalize_failed', { attemptId, errorMessage: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

// ------------------------------------------------------------------------------------------------------------
// Regrading an attempt that was saved as pending_regrade (the AI could not mark some written answers)
// ------------------------------------------------------------------------------------------------------------

/**
 * "Re-check marking". Safe to repeat: an already completed attempt just returns its (single) official result; two simultaneous requests cannot both grade (the claim
 * pending_regrade -> regrading is atomic); confirmed AI marks are kept; if the AI is still unavailable the attempt returns to pending_regrade with the answers intact; when every
 * answer is confirmed it completes through the normal transaction, which is the ONLY place a percentage, pass, achievement, best result, mastery and attempt count are written.
 */
export async function regradeExam(userId: string, attemptId: string): Promise<Result<{ result: unknown }>> {
  const a0 = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a0 || a0.userId !== userId || a0.isDevTest) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (a0.status === 'completed') return { ok: true, result: await resultFor(a0) };
  if (a0.status === REGRADING) return fail(409, 'REGRADE_BUSY', 'The marking is already being re-checked. Please wait a moment.');
  if (a0.status !== PENDING_REGRADE) return fail(409, 'NOT_PENDING_REGRADE', 'This attempt does not need re-checking.');
  const last = lastRegradeAt.get(attemptId) ?? 0;
  if (Date.now() - last < REGRADE_COOLDOWN_MS) return fail(429, 'REGRADE_BUSY', 'A re-check was requested a moment ago. Please wait a few seconds and try again.');
  const claim = await prisma.examAttempt.updateMany({ where: { id: attemptId, userId, status: PENDING_REGRADE }, data: { status: REGRADING, gradingStartedAt: clockNow() } });
  if (claim.count !== 1) return fail(409, 'REGRADE_BUSY', 'The marking is already being re-checked. Please wait a moment.');
  lastRegradeAt.set(attemptId, Date.now());
  return finalizeExam(attemptId, ((a0.submitReason as SubmitReason | null) ?? 'MANUAL'), { regrade: true });
}

// ------------------------------------------------------------------------------------------------------------
// Settling (server-side expiry) and the sweeper
// ------------------------------------------------------------------------------------------------------------

export async function settleIfDue(attemptId: string, atMs = clockNowMs()): Promise<boolean> {
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a) return false;
  const cfg = timingConfig();
  if (isAwaitingGrade(a)) return false; // queued for the semantic grader or waiting for a reviewer: owned by the grading worker, never handed back to the student
  if (isRegradeState(a.status)) {   // waiting for the student's "Re-check marking": never handed back to in_progress; a regrade that died mid-way goes back to waiting
    if (a.status === REGRADING && a.gradingStartedAt && atMs - a.gradingStartedAt.getTime() > cfg.staleGradingMs) await prisma.examAttempt.updateMany({ where: { id: a.id, status: REGRADING }, data: { status: PENDING_REGRADE } });
    return false;
  }
  if (a.status === 'grading' && a.gradingStartedAt && atMs - a.gradingStartedAt.getTime() > cfg.staleGradingMs) {
    await prisma.examAttempt.updateMany({ where: { id: a.id, status: 'grading' }, data: { status: 'in_progress' } }); // a crashed request: hand the claim back
    return settleIfDue(attemptId, atMs);
  }
  if (a.status === 'in_progress' && isFinalisableAfterDeadline(a.deadlineAt.getTime(), atMs, cfg.graceMs)) {
    const r = await finalizeExam(a.id, 'AUTO_SUBMITTED_TIMEOUT');
    return r.ok;
  }
  return false;
}

export async function sweepExams(atMs = clockNowMs()): Promise<number> {
  const cutoff = new Date(atMs - timingConfig().graceMs);
  const due = await prisma.examAttempt.findMany({ where: { OR: [{ status: 'in_progress', deadlineAt: { lte: cutoff } }, { status: 'grading' }, { status: REGRADING }] }, select: { id: true }, take: 50 });
  let n = 0;
  for (const d of due) if (await settleIfDue(d.id, atMs)) n++;
  return n;
}

let sweepTimer: NodeJS.Timeout | null = null;
export function startExamSweeper(intervalMs = Number(process.env.EXAM_SWEEP_INTERVAL_MS) || 5000): void {
  if (sweepTimer) return;
  sweepTimer = setInterval(() => { sweepExams().catch(() => undefined); }, intervalMs); // errors (e.g. tables not migrated yet) are not fatal
  sweepTimer.unref();
}
export function stopExamSweeper(): void { if (sweepTimer) clearInterval(sweepTimer); sweepTimer = null; }

// ------------------------------------------------------------------------------------------------------------
// Result (always safe) and review (answer keys; gated)
// ------------------------------------------------------------------------------------------------------------

export function improvementTips(r: { byType?: Record<string, { percentage: number }>; weakSubtopics?: string[]; subtopicBreakdown?: Record<string, { percentage: number }> }): string[] {
  const tips: string[] = [];
  for (const s of r.weakSubtopics || []) tips.push(`Revisit "${s}"${r.subtopicBreakdown?.[s] ? ` - you scored ${r.subtopicBreakdown[s].percentage}% there` : ''}.`);
  const label: Record<string, string> = { MCQ: 'multiple-choice questions (concepts and definitions)', SHORT_ANSWER: 'short answers (explain ideas in your own words, covering the key points)', PROBLEM_SOLVING: 'problem-solving questions (work through the steps)' };
  for (const [t, v] of Object.entries(r.byType || {})) if (v.percentage < 60 && label[t]) tips.push(`Practise ${label[t]}: you scored ${v.percentage}%.`);
  return tips;
}

async function attemptsInfo(a: ExamAttempt, rules: ExamRules) {
  if (a.isDevTest) return { used: null, remaining: null, exhausted: false, nextAvailableAt: null };
  const done = await realCompleted(a.userId, a.topicId);
  const used = done.length;
  const exhausted = used >= rules.maxAttempts;
  const last = done[0];
  const next = !a.passed && !exhausted && last?.submittedAt ? new Date(last.submittedAt.getTime() + rules.cooldownHours * 3600 * 1000) : null;
  return { used, remaining: Math.max(0, rules.maxAttempts - used), exhausted, nextAvailableAt: next && next.getTime() > clockNowMs() ? next.toISOString() : null };
}

export function reviewAllowed(rules: ExamRules, a: Pick<ExamAttempt, 'isDevTest' | 'passed' | 'status'>, exhausted: boolean): boolean {
  if (a.status !== 'completed') return false;
  if (a.isDevTest) return true;
  if (rules.reviewMode === 'ALWAYS') return true;
  if (rules.reviewMode === 'NEVER') return false;
  return a.passed === true || exhausted;
}

/** What the student sees after submission. Never contains answer keys; the review is a separate, gated call. */
export async function resultFor(a: ExamAttempt) {
  const stored = (a.resultSummary as unknown as Record<string, unknown>) || {};
  const rules = a.configSnapshot as unknown as ExamRules;
  const testingSession = !!(a.configSnapshot as { testingOverrideId?: string } | null)?.testingOverrideId;   // a real student's Developer-granted testing session: never counted
  if (isAwaitingGrade(a)) return provisionalResult(a, { testingSession, attempts: await attemptsInfo(a, rules), queue: await queueEstimate(a) });   // no percentage and no pass / fail until every answer is confirmed
  if (isRegradeState(a.status)) {
    // AI marking was unavailable: the answers are saved, nothing is official, no attempt was used. Only marks the AI/auto-marking really confirmed are shown.
    const served = a.servedQuestions as unknown as ExamServedQ[]; const res = (a.results as unknown as Record<string, any>) || {};
    let confirmedScore = 0; let confirmedOutOf = 0; let totalMax = 0; let waiting = 0;
    for (const q of served) {
      totalMax += q.maxScore; const r = res[q.id] || {};
      const written = q.questionType === 'SHORT_ANSWER' || q.questionType === 'PROBLEM_SOLVING';
      const confirmed = !written || !String(r.answerText ?? '').trim() || (r.provider && r.provider !== 'keyword');
      if (confirmed) { confirmedScore += Number(r.earned) || 0; confirmedOutOf += q.maxScore; } else waiting++;
    }
    return {
      attemptId: a.id, topicId: a.topicId, topicName: ((stored.common || {}) as { topicName?: string }).topicName ?? null, attemptNumber: a.attemptNumber, isDevTest: a.isDevTest, testingSession,
      status: a.status, provisional: true, awaitingGrade: true, gradingStatus: 'PENDING_REGRADE', canRegrade: true, outcome: 'PENDING', passed: null, percentage: null, score: null, maxScore: totalMax,
      confirmed: { score: Math.round(confirmedScore * 100) / 100, outOf: confirmedOutOf }, beingGraded: a.status === REGRADING ? waiting : 0, awaitingReview: 0, passPercentage: rules.passPercentage,
      headline: 'Your answers are saved. AI marking was not available.',
      message: 'This is not an official result and it has not used one of your attempts. Press "Re-check marking" when you are ready; only the written answers that are not marked yet are marked again, and you cannot start another attempt until this one is marked.',
      attempts: await attemptsInfo(a, rules),
    };
  }
  if (a.status === 'expired') return { ...stored, testingSession, reviewAvailable: false, attempts: await attemptsInfo(a, rules) };
  const info = await attemptsInfo(a, rules);
  const passed = a.passed === true;
  const review = reviewAllowed(rules, a, info.exhausted);
  const tips = improvementTips(stored as never);
  return {
    ...stored,
    testingSession,
    attempts: info,
    reviewAvailable: review,
    reviewNote: review ? null : passed ? null : info.exhausted ? null : 'The full answers and solutions open after you pass, or after you have used all of your attempts.',
    outcome: passed ? 'PASSED' : 'NOT_PASSED',
    headline: passed ? 'Congratulations!' : 'Keep going - you are getting closer.',
    message: passed ? rules.passMessage : rules.supportMessage,
    achievement: passed && !testingSession ? { title: rules.achievementTitle, message: rules.passMessage } : null,
    improvement: passed ? [] : tips,
    feedbackSource: hasGradingRecords(a) ? 'AI_SEMANTIC' : 'AUTOMATIC',
    ...(hasGradingRecords(a) ? { analysis: analysisFor(a), recommendations: await recommendationsFor(a) } : {}),
  };
}

export async function getReview(userId: string, attemptId: string): Promise<Result<{ review: unknown }>> {
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a || a.userId !== userId) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (a.status === 'in_progress' || a.status === 'grading' || a.status === 'pending_review' || isRegradeState(a.status)) return fail(409, 'REVIEW_NOT_AVAILABLE', 'The review opens after you submit the exam and it has been marked.');
  const rules = a.configSnapshot as unknown as ExamRules;
  const info = await attemptsInfo(a, rules);
  if (!reviewAllowed(rules, a, info.exhausted)) return fail(403, 'REVIEW_LOCKED', a.status === 'expired' ? 'This attempt was not scored, so there is nothing to review.' : 'The full answers and solutions open after you pass, or after you have used all of your attempts.');

  const served = a.servedQuestions as unknown as ExamServedQ[];
  const ids = served.map((q) => q.id);
  const rows = await prisma.practiceQuestion.findMany({ where: { id: { in: ids } }, select: { id: true, explanation: true, expectedConcepts: true } });
  const bank = new Map(rows.map((r) => [r.id, { explanation: r.explanation, expectedConcepts: r.expectedConcepts as unknown }]));
  const topic = await prisma.topic.findUnique({ where: { id: a.topicId }, select: { name: true, courseId: true } });
  const course = topic ? await prisma.course.findUnique({ where: { id: topic.courseId }, select: { code: true } }) : null;
  const reviews = await prisma.contentReview.findMany({ where: { targetKey: { in: ids } } });
  const statusOf = (type: 'QUESTION' | 'SOLUTION', id: string) => reviews.find((r) => r.targetType === type && r.targetKey === id)?.status || 'UNVERIFIED';

  const built = buildReview({
    id: a.id, difficulty: 'MEDIUM', status: 'completed', score: a.score, maxScore: a.maxScore, percentage: a.percentage,
    questionIds: ids, served: served as never, saved: (a.results as never) || {}, subtopicBreakdown: null,
  }, bank, (text) => workedSolutionFor(course?.code, text));

  const questions = built.questions.map((q) => {
    const solutionStatus = statusOf('SOLUTION', q.questionId);
    const questionStatus = statusOf('QUESTION', q.questionId);
    const hidden = solutionStatus === 'DRAFT'; // DRAFT is never student-facing
    const label = solutionStatus === 'VERIFIED' ? 'Instructor-verified' : 'Unverified: not reviewed by an instructor';
    return {
      ...q, questionStatus, solutionStatus, solutionLabel: label, official: solutionStatus === 'VERIFIED',
      ...(hidden ? { explanation: null, explanationAvailable: false, explanationMessage: 'The solution for this question is being prepared.', solution: null, solutionAvailable: false, solutionMessage: 'The solution for this question is being prepared.' } : {}),
    };
  });
  const r = (a.resultSummary as unknown as Record<string, unknown>) || {};
  return { ok: true, review: { attemptId: a.id, topicId: a.topicId, topicName: topic?.name ?? null, passed: a.passed, percentage: a.percentage, score: a.score, maxScore: a.maxScore, summary: { ...built.summary, passThreshold: rules.passPercentage, passed: a.passed, unlockedNextDifficulty: null }, byType: r.byType ?? null, questions, contentNote: 'Explanations and worked solutions marked "Unverified" were not reviewed by an instructor. Check them against your course material.' } };
}

export { EXAM_QUESTION_TYPES, TIMING_DEFAULTS };
export type { ExamQuestionType };
