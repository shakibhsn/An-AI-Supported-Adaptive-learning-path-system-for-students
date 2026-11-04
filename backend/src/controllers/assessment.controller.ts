import { Response } from 'express';
import type { AssessmentAttempt, AssessmentTiming } from '@prisma/client';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import {
  ASSESSMENT_CONFIG,
  AssessDifficulty,
  selectAssessmentQuestions,
  shuffleOptions,
} from '../services/assessment.service';
import {
  SubmittedAnswer,
  FinalizeResult,
  finalizeAttempt,
  settleIfDue,
  applySaves,
  recordVisibility,
  answerTabWarning,
  timingView,
  tabSwitchView,
  timerInfrastructureReady,
  logTimerInfrastructureMissing,
} from '../services/assessmentSession.service';
import {
  timedAssessmentEnabled,
  normalizeSubmitReason,
  normalizeResultPayload,
  timingConfig,
  normalizeWarningState,
  SubmitReason,
  StoredAnswer,
} from '../services/assessmentTiming.service';
import { nowMs } from '../utils/clock';
import { workedSolutionFor } from '../services/workedSolutions.service';
import { buildReview, nextAction, ServedForReview, SavedResult } from '../services/assessmentReview.service';

function isDifficulty(v: unknown): v is AssessDifficulty {
  return v === 'EASY' || v === 'MEDIUM' || v === 'HARD';
}

/**
 * Best (highest) percentage ever scored on a COMPLETED attempt at a given
 * difficulty - used purely to decide whether the next tier is unlocked.
 * Retrying a lower difficulty later and scoring worse never re-locks a tier
 * already unlocked (Section 6: "If Hard is unlocked... do not force the
 * student back"). Attempts that ended as 'expired' (EXPIRED_EMPTY) are never 'completed',
 * so they cannot affect unlocking.
 */
async function bestCompletedPercentage(userId: string, topicId: string, difficulty: AssessDifficulty): Promise<number | null> {
  const rows = await prisma.assessmentAttempt.findMany({
    where: { userId, topicId, difficulty, status: 'completed' },
    select: { percentage: true },
  });
  if (rows.length === 0) return null;
  return Math.max(...rows.map((r) => r.percentage ?? 0));
}

async function computeUnlockState(userId: string, topicId: string) {
  const easyBest = await bestCompletedPercentage(userId, topicId, 'EASY');
  const mediumBest = await bestCompletedPercentage(userId, topicId, 'MEDIUM');
  const hardBest = await bestCompletedPercentage(userId, topicId, 'HARD');

  const mediumUnlocked = easyBest !== null && easyBest >= ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD;
  const hardUnlocked = mediumBest !== null && mediumBest >= ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD;

  return {
    EASY: { unlocked: true, bestPercentage: easyBest, passThreshold: ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD },
    MEDIUM: { unlocked: mediumUnlocked, bestPercentage: mediumBest, passThreshold: ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD },
    HARD: { unlocked: hardUnlocked, bestPercentage: hardBest, passThreshold: null as number | null },
  };
}

// --- timed-assessment helpers ---------------------------------------------------

/** What a student must be told before every attempt (also returned by the API so the wording is not hardcoded in the page). */
function rulesPayload() {
  const cfg = timingConfig();
  return {
    questionCount: ASSESSMENT_CONFIG.QUESTIONS_PER_ASSESSMENT,
    timeLimitMinutes: { EASY: cfg.timeLimitSeconds.EASY / 60, MEDIUM: cfg.timeLimitSeconds.MEDIUM / 60, HARD: cfg.timeLimitSeconds.HARD / 60 },
    autoSubmitOnTimeout: true,
    // Tab switching: the first time you leave the exam tab you are asked, on return, whether to continue; the second time the exam is submitted at once.
    tabSwitch: { freeWarnings: 1, secondLeaveSubmitsImmediately: true },
    detectionNote: 'Tab and window switching is detected by your browser reporting that this page is hidden. It cannot detect everything (for example a second device or a window beside this one).',
  };
}

async function loadTiming(attemptId: string): Promise<AssessmentTiming | null> {
  return prisma.assessmentTiming.findUnique({ where: { attemptId } });
}

function savedMap(t: AssessmentTiming | null): Record<string, { selectedAnswer?: string; answerText?: string }> {
  const out: Record<string, { selectedAnswer?: string; answerText?: string }> = {};
  for (const [qid, a] of Object.entries((t?.savedAnswers as unknown as Record<string, StoredAnswer>) || {})) {
    out[qid] = { ...(a.selectedAnswer !== undefined ? { selectedAnswer: a.selectedAnswer } : {}), ...(a.answerText !== undefined ? { answerText: a.answerText } : {}) };
  }
  return out;
}

/** The stored result of an ended timed attempt, for idempotent replay (no re-grading, no second mastery update). */
function storedResult(t: AssessmentTiming | null): Record<string, unknown> | null {
  const r = t?.resultSummary as Record<string, unknown> | null | undefined;
  return r && typeof r === 'object' ? normalizeResultPayload(r) : null; // old rows keep their meaning under the new names
}

const TIMER_UNAVAILABLE_MESSAGE = 'The timed assessment is temporarily unavailable, so it could not be started. Nothing has been changed and your progress is safe. Please try again later or tell your instructor.';

/** Timed mode is active only when the flag is on AND the timer table exists. */
async function timedModeActive(): Promise<boolean> {
  return timedAssessmentEnabled() && (await timerInfrastructureReady());
}

/** Flag on but the timer infrastructure is missing: refuse (never start an untimed exam silently), log the cause, show a friendly message. */
function refuseTimerUnavailable(res: Response, requestId?: string) {
  logTimerInfrastructureMissing(requestId);
  return res.status(503).json({ code: 'TIMER_UNAVAILABLE', error: TIMER_UNAVAILABLE_MESSAGE, requestId });
}

/** Respond for a FinalizeResult; when this request lost the claim, replay the winner's stored result or report "still grading". */
async function respondFinalized(res: Response, attemptId: string, result: FinalizeResult, requestId?: string) {
  if (result.kind === 'graded') return res.json({ ...result.payload, learningPath: result.learningPath });
  if (result.kind === 'expired_empty') return res.json(result.payload);
  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  const timing = await loadTiming(attemptId);
  const stored = storedResult(timing);
  if (attempt && (attempt.status === 'completed' || attempt.status === 'expired') && stored) return res.json({ ...stored, learningPath: null, alreadySubmitted: true });
  return res.status(202).json({ status: 'grading', attemptId, message: 'Your assessment is being scored.', requestId });
}

/** Automatic endings (tab switch, declined dialog, deadline) all answer with { autoSubmitted, submitReason, result }. */
async function respondAutoEnded(res: Response, attemptId: string, result: FinalizeResult, reason: SubmitReason) {
  if (result.kind === 'lost') {
    const fresh = await loadTiming(attemptId);
    const stored = storedResult(fresh);
    return stored
      ? res.json({ autoSubmitted: true, submitReason: normalizeSubmitReason(fresh?.submitReason) ?? reason, result: { ...stored, learningPath: null, alreadySubmitted: true } })
      : res.status(202).json({ status: 'grading', attemptId });
  }
  return res.json({ autoSubmitted: true, submitReason: reason, result: result.kind === 'graded' ? { ...result.payload, learningPath: result.learningPath } : result.payload });
}

// GET /api/topics/:topicId/assessment/state
export async function getAssessmentState(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { topicId } = req.params;
  const topic = await prisma.topic.findUnique({ where: { id: topicId } });
  if (!topic) return res.status(404).json({ error: 'Topic not found' });
  const flagOn = timedAssessmentEnabled();
  const timed = flagOn && (await timerInfrastructureReady());
  const timerUnavailable = flagOn && !timed;
  if (timerUnavailable) logTimerInfrastructureMissing(req.id);

  // Expire anything past its end before reporting: a student who comes back after the deadline sees it ended, not "resume".
  if (timed) {
    const open = await prisma.assessmentAttempt.findMany({ where: { userId: req.user.userId, topicId, status: { in: ['in_progress', 'grading'] } }, include: { timing: true } });
    for (const a of open) {
      if (a.timing) await settleIfDue(a, a.timing, nowMs(), req.id).catch(() => undefined);
    }
  }

  const unlockState = await computeUnlockState(req.user.userId, topicId);
  const finished = await prisma.assessmentAttempt.findMany({ where: { userId: req.user.userId, topicId, status: { in: ['completed', 'expired'] } }, orderBy: { startedAt: 'desc' }, select: { id: true, difficulty: true } });
  const lastAttempts: Record<string, string | null> = { EASY: null, MEDIUM: null, HARD: null };
  for (const a of finished) if (lastAttempts[a.difficulty] === null) lastAttempts[a.difficulty] = a.id;

  const activeAttempt = await prisma.assessmentAttempt.findFirst({
    where: { userId: req.user.userId, topicId, status: 'in_progress' },
    orderBy: { startedAt: 'desc' },
    ...(timed ? { include: { timing: true } } : {}),
  });
  const activeTiming = timed ? ((activeAttempt as (AssessmentAttempt & { timing: AssessmentTiming | null }) | null)?.timing ?? null) : null;

  return res.json({
    topicId,
    topicName: topic.name,
    difficulties: unlockState,
    lastAttempts,
    activeAttempt: activeAttempt
      ? { id: activeAttempt.id, difficulty: activeAttempt.difficulty, startedAt: activeAttempt.startedAt, ...(activeTiming ? { timing: timingView(activeTiming), tabSwitch: tabSwitchView(activeTiming) } : {}) }
      : null,
    timed,
    ...(timerUnavailable ? { timerUnavailable: true, timerUnavailableMessage: TIMER_UNAVAILABLE_MESSAGE } : {}),
    ...(timed ? { rules: rulesPayload() } : {}),
  });
}

// POST /api/topics/:topicId/assessment/start  { difficulty, acknowledgedRules? }
// Resume-safe: if the student already has an in_progress attempt at this
// difficulty (e.g. they refreshed the page), returns that SAME attempt and
// question set rather than rolling a new one (Section 5). A brand new
// attempt is only created when there is no active one.
// Timed mode (TIMED_ASSESSMENT_ENABLED): the student must confirm the rules for every new attempt, the server sets the
// deadline, and a legacy in-progress attempt (no deadline) is given a fresh server deadline when it is next resumed.
export async function startAssessment(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { topicId } = req.params;
  const { difficulty, acknowledgedRules } = req.body as { difficulty?: string; acknowledgedRules?: boolean };
  const flagOn = timedAssessmentEnabled();
  const timed = flagOn && (await timerInfrastructureReady());
  // Flag on but no timer table: refuse BEFORE reading or creating anything (no silent untimed exam, existing attempts untouched).
  if (flagOn && !timed) return refuseTimerUnavailable(res, req.id);

  if (!isDifficulty(difficulty)) {
    return res.status(400).json({ error: 'difficulty must be one of EASY, MEDIUM, HARD.' });
  }

  const topic = await prisma.topic.findUnique({ where: { id: topicId } });
  if (!topic) return res.status(404).json({ error: 'Topic not found' });

  const unlockState = await computeUnlockState(req.user.userId, topicId);
  if (!unlockState[difficulty].unlocked) {
    return res.status(403).json({
      error: `${difficulty} is locked.`,
      unlockState,
    });
  }

  const existing = await prisma.assessmentAttempt.findFirst({
    where: { userId: req.user.userId, topicId, difficulty, status: 'in_progress' },
    orderBy: { startedAt: 'desc' },
    ...(timed ? { include: { timing: true } } : {}),
  });
  let existingTiming = timed ? ((existing as (AssessmentAttempt & { timing: AssessmentTiming | null }) | null)?.timing ?? null) : null;
  const cfg = timingConfig();

  // A timed attempt that ran out while the student was away is ended now, and reported as ended (never silently restarted).
  if (timed && existing && existingTiming) {
    const settled = await settleIfDue(existing, existingTiming, nowMs(), req.id);
    if (settled.settled) {
      const payload = settled.result.kind === 'lost' ? storedResult(await loadTiming(existing.id)) : settled.result.payload;
      return res.status(409).json({ code: 'ATTEMPT_ENDED', error: 'Your previous attempt ran out of time and has been submitted.', attemptId: existing.id, result: payload ?? null });
    }
  }

  // Rules must be confirmed before every NEW attempt, and before a legacy attempt receives its (new) timer.
  const needsAck = timed && (!existing || !existingTiming);
  if (needsAck && acknowledgedRules !== true) {
    return res.status(400).json({ code: 'RULES_NOT_ACKNOWLEDGED', error: 'Please review and confirm the assessment rules before starting.', rules: rulesPayload(), difficulty, timeLimitSeconds: cfg.timeLimitSeconds[difficulty] });
  }

  let attempt = existing as AssessmentAttempt | null;
  let timing: AssessmentTiming | null = existingTiming;
  let legacyTimerStarted = false;

  if (!attempt) {
    const pool = await prisma.practiceQuestion.findMany({
      where: { topicId, difficulty, subtopic: { not: null } }, // assessment bank only (has subtopic tagging)
    });
    if (pool.length === 0) {
      return res.status(404).json({ error: `No ${difficulty} assessment questions are available for ${topic.name} yet.` });
    }

    // Avoid questions the student has recently completed an assessment with,
    // when the pool is large enough to still fill a full assessment without them.
    const recentAttempts = await prisma.assessmentAttempt.findMany({
      where: { userId: req.user.userId, topicId, difficulty, status: 'completed' },
      orderBy: { completedAt: 'desc' },
      take: 3,
      select: { questionIds: true },
    });
    const avoidIds = new Set<string>(recentAttempts.flatMap((a) => (a.questionIds as string[]) || []));

    const selected = selectAssessmentQuestions(
      pool.map((q) => ({ id: q.id, questionType: q.questionType as 'MCQ' | 'SHORT_ANSWER' | 'PROBLEM_SOLVING' })),
      avoidIds,
    );
    const questionIds = selected.map((q) => q.id);

    const byId = new Map(pool.map((q) => [q.id, q]));
    // Frozen at creation time (Section 4.4/5): the MCQ shuffle happens ONCE
    // here and is persisted, so a refresh-resume shows the identical option
    // order the student already saw, and grading later uses this exact
    // correctAnswer letter rather than recomputing a different shuffle.
    const servedQuestions = questionIds
      .map((id) => byId.get(id))
      .filter((q): q is NonNullable<typeof q> => !!q)
      .map((q) => {
        if (q.questionType === 'MCQ') {
          const { options, correctAnswer } = shuffleOptions((q.options as { letter: string; text: string }[]) || [], q.correctAnswer);
          return { id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, options, correctAnswer, maxScore: q.maxScore };
        }
        return { id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, maxScore: q.maxScore };
      });

    const startedMs = nowMs();
    attempt = await prisma.assessmentAttempt.create({
      data: {
        userId: req.user.userId,
        courseId: topic.courseId,
        topicId,
        difficulty,
        questionIds,
        servedQuestions: servedQuestions as never,
        status: 'in_progress',
        ...(timed
          ? { timing: { create: { timeLimitSeconds: cfg.timeLimitSeconds[difficulty], startedAt: new Date(startedMs), deadlineAt: new Date(startedMs + cfg.timeLimitSeconds[difficulty] * 1000), deadlineSource: 'NEW' } } }
          : {}),
      },
      ...(timed ? { include: { timing: true } } : {}),
    });
    if (timed) timing = (attempt as AssessmentAttempt & { timing: AssessmentTiming | null }).timing;
  } else if (timed && !timing) {
    // Legacy in-progress attempt (started before timing existed): a fresh SERVER deadline is issued now, and the client is told.
    const startedMs = nowMs();
    try {
      timing = await prisma.assessmentTiming.create({
        data: { attemptId: attempt.id, timeLimitSeconds: cfg.timeLimitSeconds[difficulty], startedAt: new Date(startedMs), deadlineAt: new Date(startedMs + cfg.timeLimitSeconds[difficulty] * 1000), deadlineSource: 'LEGACY_RESUME' },
      });
      legacyTimerStarted = true;
    } catch {
      timing = await loadTiming(attempt.id); // a concurrent resume created it first: use that one deadline
    }
  } else if (timed && timing) {
    // Resume (refresh / returning): the page is visible again. A warning that is still pending is presented NOW (its dialog
    // appears again on the page); the stored switch count and warning state are never reset by a resume.
    const data: { hiddenSince?: null; warningShownAt?: Date } = {};
    if (timing.hiddenSince) data.hiddenSince = null;
    if (normalizeWarningState(timing.warningState) === 'PENDING' && !timing.warningShownAt) data.warningShownAt = new Date(nowMs());
    if (Object.keys(data).length > 0) timing = await prisma.assessmentTiming.update({ where: { id: timing.id }, data });
  }

  const served = attempt.servedQuestions as { id: string; questionType: string; question: string; subtopic: string | null; options?: unknown; maxScore: number }[];
  // Never send correctAnswer to the client (Section 12 - answers withheld
  // until submission, same principle as the diagnostic quiz).
  const orderedQuestions = served.map(({ id, questionType, question, subtopic, options, maxScore }) => ({ id, questionType, question, subtopic, options, maxScore }));

  return res.json({
    attemptId: attempt.id,
    topicId,
    topicName: topic.name,
    difficulty,
    resumed: !!existing,
    questions: orderedQuestions,
    ...(timed && timing
      ? { timed: true, timing: timingView(timing), tabSwitch: tabSwitchView(timing), savedAnswers: savedMap(timing), legacyTimerStarted, rules: rulesPayload() }
      : { timed: false }),
  });
}

interface SubmitBody {
  answers?: SubmittedAnswer[];
  sentAt?: number; // client's estimate of SERVER time when the user acted; only ever buys the latency grace
}

// POST /api/assessment-attempts/:attemptId/submit  { answers }
export async function submitAssessment(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { attemptId } = req.params;
  const body = (req.body || {}) as SubmitBody;
  const { answers } = body;

  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.userId !== req.user.userId) return res.status(404).json({ error: 'Assessment attempt not found.' });

  const timing = (await timedModeActive()) ? await loadTiming(attempt.id) : null; // timer table missing => the normal (untimed) submit of an attempt that already exists
  if (timing) return submitTimed(req, res, attempt, timing, body);

  // ---- untimed (legacy) path: unchanged behaviour ----
  if (attempt.status !== 'in_progress') return res.status(409).json({ error: 'This assessment attempt is already being submitted or has been completed.', requestId: req.id });
  if (!Array.isArray(answers)) return res.status(400).json({ error: 'answers array is required.' });

  // Atomic claim lives in finalizeAttempt: exactly ONE request may grade this attempt. A double-click, retry or
  // second tab loses with 409 instead of grading twice, blending mastery twice and regenerating the path twice.
  const result = await finalizeAttempt({ attempt, timing: null, reason: 'MANUAL', answers, requestId: req.id });
  if (result.kind === 'lost') {
    return res.status(409).json({ error: 'This assessment attempt is already being submitted or has been completed.', requestId: req.id });
  }
  return res.json(result.kind === 'graded' ? { ...result.payload, learningPath: result.learningPath } : result.payload);
}

async function submitTimed(req: AuthenticatedRequest, res: Response, attempt: AssessmentAttempt, timing: AssessmentTiming, body: SubmitBody) {
  const at = nowMs();

  // Already ended (by me earlier, the timer, a tab-switch rule or the sweeper): idempotent replay, nothing is graded twice.
  if (attempt.status === 'completed' || attempt.status === 'expired') {
    const stored = storedResult(timing);
    if (stored) return res.json({ ...stored, learningPath: null, alreadySubmitted: true });
    return res.status(409).json({ error: 'This assessment attempt has already been submitted.', requestId: req.id });
  }

  // Past its end (deadline + grace), or a stale claim: settle it first.
  const settled = await settleIfDue(attempt, timing, at, req.id);
  if (settled.settled) return respondFinalized(res, attempt.id, settled.result, req.id);
  if (attempt.status === 'grading') return res.status(202).json({ status: 'grading', attemptId: attempt.id, message: 'Your assessment is being scored.', requestId: req.id });

  const past = at > timing.deadlineAt.getTime();
  let reason: SubmitReason = past ? 'AUTO_SUBMITTED_TIMEOUT' : 'MANUAL';

  if (Array.isArray(body.answers) && body.answers.length > 0) {
    // Final answers sent with the submit are merged like saves (same validation, same deadline rules).
    const sentAt = typeof body.sentAt === 'number' ? body.sentAt : null;
    const merged = await applySaves(attempt.id, body.answers.map((a) => ({ questionId: a.questionId, selectedAnswer: a.selectedAnswer, answerText: a.answerText })), { answeredAtMs: sentAt, atMs: at });
    if (!merged.ok) {
      if (merged.code === 'INVALID') return res.status(400).json({ error: merged.error, requestId: req.id });
      if (merged.code === 'ATTEMPT_CLOSED') {
        const fresh = await loadTiming(attempt.id);
        const stored = storedResult(fresh);
        return stored ? res.json({ ...stored, learningPath: null, alreadySubmitted: true }) : res.status(202).json({ status: 'grading', attemptId: attempt.id, requestId: req.id });
      }
      if (merged.code === 'DEADLINE_PASSED') reason = 'AUTO_SUBMITTED_TIMEOUT'; // the late body is ignored, the SAVED answers decide
      // CONFIRMATION_REQUIRED: a tab-switch dialog is open; the body is ignored and the SAVED answers are submitted
    }
  }

  const result = await finalizeAttempt({ attempt, timing, reason, answers: [], requestId: req.id });
  return respondFinalized(res, attempt.id, result, req.id);
}

// PUT /api/assessment-attempts/:attemptId/answer  { questionId, selectedAnswer? | answerText?, rev?, answeredAt? }
export async function saveAnswer(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!timedAssessmentEnabled()) return res.status(404).json({ error: 'Not found' });
  if (!(await timerInfrastructureReady())) return refuseTimerUnavailable(res, req.id);
  const { attemptId } = req.params;
  const b = (req.body || {}) as { questionId?: unknown; selectedAnswer?: unknown; answerText?: unknown; rev?: unknown; answeredAt?: unknown };
  if (typeof b.questionId !== 'string' || !b.questionId) return res.status(400).json({ error: 'questionId is required.' });

  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.userId !== req.user.userId) return res.status(404).json({ error: 'Assessment attempt not found.' });
  const timing = await loadTiming(attempt.id);
  if (!timing) return res.status(409).json({ code: 'NOT_TIMED', error: 'This assessment is not timed.' });

  const at = nowMs();
  if (attempt.status === 'in_progress') {
    const settled = await settleIfDue(attempt, timing, at, req.id);
    if (settled.settled) return res.status(409).json({ code: 'ATTEMPT_CLOSED', error: 'The assessment has ended and was submitted.', requestId: req.id });
  }

  const out = await applySaves(
    attempt.id,
    [{ questionId: b.questionId, selectedAnswer: b.selectedAnswer, answerText: b.answerText, rev: typeof b.rev === 'number' ? b.rev : undefined }],
    { answeredAtMs: typeof b.answeredAt === 'number' ? b.answeredAt : null, atMs: at },
  );
  if (!out.ok) {
    const status = out.code === 'INVALID' ? 400 : out.code === 'NOT_FOUND' ? 404 : 409;
    return res.status(status).json({ code: out.code, error: out.error, serverNow: new Date(at).toISOString(), requestId: req.id });
  }
  return res.json({ saved: true, ignored: out.ignored, answeredCount: out.answeredCount, ...timingView(timing, at) });
}

// POST /api/assessment-attempts/:attemptId/visibility  { state: 'hidden'|'visible', eventId, hiddenEventId? }
// First time the student leaves the exam tab: recorded, the warning becomes PENDING (the dialog is shown on return).
// Any later leave: the attempt is submitted inside THIS request (AUTO_SUBMITTED_TAB_SWITCH) - no timer, no second dialog.
export async function reportVisibility(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!timedAssessmentEnabled()) return res.status(404).json({ error: 'Not found' });
  if (!(await timerInfrastructureReady())) return refuseTimerUnavailable(res, req.id);
  const { attemptId } = req.params;
  const { state, eventId, hiddenEventId } = (req.body || {}) as { state?: unknown; eventId?: unknown; hiddenEventId?: unknown };
  if (state !== 'hidden' && state !== 'visible') return res.status(400).json({ error: "state must be 'hidden' or 'visible'." });
  if (typeof eventId !== 'string' || eventId.length < 1 || eventId.length > 80) return res.status(400).json({ error: 'eventId (1-80 characters) is required.' });
  if (hiddenEventId !== undefined && (typeof hiddenEventId !== 'string' || hiddenEventId.length < 1 || hiddenEventId.length > 80)) return res.status(400).json({ error: 'hiddenEventId must be a short string.' });

  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.userId !== req.user.userId) return res.status(404).json({ error: 'Assessment attempt not found.' });
  const timing = await loadTiming(attempt.id);
  if (!timing) return res.status(409).json({ code: 'NOT_TIMED', error: 'This assessment is not timed.' });
  const at = nowMs();

  if (attempt.status === 'completed' || attempt.status === 'expired') {
    const stored = storedResult(timing);
    return res.status(409).json({ code: 'ATTEMPT_CLOSED', error: 'The assessment has ended.', autoSubmitted: timing.autoSubmitted, submitReason: normalizeSubmitReason(timing.submitReason), result: stored });
  }
  const settled = await settleIfDue(attempt, timing, at, req.id);
  if (settled.settled) return respondAutoEnded(res, attempt.id, settled.result, settled.reason);
  if (attempt.status !== 'in_progress') return res.status(202).json({ status: 'grading', attemptId: attempt.id });

  const out = await recordVisibility(attempt, timing, { state, eventId, ...(typeof hiddenEventId === 'string' ? { hiddenEventId } : {}) }, at, req.id);
  if (out.kind === 'auto_submitted') return respondAutoEnded(res, attempt.id, out.result, out.reason);
  if (out.kind === 'closed') {
    const fresh = await loadTiming(attempt.id);
    return res.status(409).json({ code: 'ATTEMPT_CLOSED', error: 'The assessment has ended.', autoSubmitted: fresh?.autoSubmitted ?? false, submitReason: normalizeSubmitReason(fresh?.submitReason), result: storedResult(fresh) });
  }
  return res.json({ recorded: true, duplicate: out.duplicate, confirmationRequired: out.confirmationRequired, tabSwitch: out.tab, ...timingView(timing, at) });
}

// POST /api/assessment-attempts/:attemptId/tab-warning  { choice: 'CONTINUE' | 'SUBMIT' }
// The answer to "Are you sure you want to continue the exam?". CONTINUE keeps the original deadline; SUBMIT ends the exam now.
export async function confirmTabWarning(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!timedAssessmentEnabled()) return res.status(404).json({ error: 'Not found' });
  if (!(await timerInfrastructureReady())) return refuseTimerUnavailable(res, req.id);
  const { attemptId } = req.params;
  const { choice } = (req.body || {}) as { choice?: unknown };

  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.userId !== req.user.userId) return res.status(404).json({ error: 'Assessment attempt not found.' });
  const timing = await loadTiming(attempt.id);
  if (!timing) return res.status(409).json({ code: 'NOT_TIMED', error: 'This assessment is not timed.' });
  const at = nowMs();

  const closedReply = async () => {
    const fresh = await loadTiming(attempt.id);
    return res.status(409).json({ code: 'ATTEMPT_CLOSED', error: 'The assessment has ended.', autoSubmitted: fresh?.autoSubmitted ?? false, submitReason: normalizeSubmitReason(fresh?.submitReason), result: storedResult(fresh) });
  };
  if (attempt.status === 'completed' || attempt.status === 'expired') return closedReply();
  const settled = await settleIfDue(attempt, timing, at, req.id);
  if (settled.settled) return respondAutoEnded(res, attempt.id, settled.result, settled.reason);
  if (attempt.status !== 'in_progress') return res.status(202).json({ status: 'grading', attemptId: attempt.id });

  const out = await answerTabWarning(attempt, timing, choice, at, req.id);
  if (out.kind === 'closed') return closedReply();
  if (out.kind === 'rejected') return res.status(out.code === 'INVALID_CHOICE' ? 400 : 409).json({ code: out.code, error: out.code === 'INVALID_CHOICE' ? "choice must be 'CONTINUE' or 'SUBMIT'." : 'There is no pending question about continuing the exam.', tabSwitch: out.tab });
  if (out.kind === 'submitted') return respondAutoEnded(res, attempt.id, out.result, out.reason);
  return res.json({ continued: true, repeat: out.repeat, tabSwitch: out.tab, ...timingView(timing, at) });
}

// GET /api/assessment-attempts/:attemptId
export async function getAttempt(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { attemptId } = req.params;
  let attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.userId !== req.user.userId) return res.status(404).json({ error: 'Assessment attempt not found.' });

  let timing = (await timedModeActive()) ? await loadTiming(attempt.id) : null;
  const at = nowMs();
  if (timing && (attempt.status === 'in_progress' || attempt.status === 'grading')) {
    await settleIfDue(attempt, timing, at, req.id).catch(() => undefined);
    attempt = (await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } })) || attempt;
    timing = (await loadTiming(attempt.id)) || timing;
  }
  const ended = attempt.status === 'completed' || attempt.status === 'expired';
  return res.json({
    attemptId: attempt.id,
    topicId: attempt.topicId,
    difficulty: attempt.difficulty,
    status: attempt.status,
    timed: !!timing,
    ...(timing ? { timing: timingView(timing, at), tabSwitch: tabSwitchView(timing), savedAnswers: savedMap(timing), submitReason: normalizeSubmitReason(timing.submitReason), autoSubmitted: timing.autoSubmitted } : {}),
    result: ended ? storedResult(timing) : null,
    ...(ended && !timing ? { score: attempt.score, maxScore: attempt.maxScore, percentage: attempt.percentage } : {}),
  });
}


// GET /api/assessment-attempts/:attemptId/review
// Question-by-question review of a FINISHED attempt (completed or expired). Strictly read-only: it reports what was saved
// when the attempt was finalised and never grades, recomputes a score, touches mastery or writes anything. Before the
// attempt ends it refuses (409), so correct answers and explanations can never be read mid-exam.
export async function getAttemptReview(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: req.params.attemptId } });
  if (!attempt || attempt.userId !== req.user.userId) return res.status(404).json({ error: 'Assessment attempt not found.' });
  if (attempt.status !== 'completed' && attempt.status !== 'expired') {
    return res.status(409).json({ code: 'REVIEW_NOT_AVAILABLE', error: 'The answer review opens after you submit the assessment.' });
  }

  const questionIds = attempt.questionIds as string[];
  const courseRow = await prisma.course.findUnique({ where: { id: attempt.courseId }, select: { code: true } });
  const rows = await prisma.practiceQuestion.findMany({ where: { id: { in: questionIds } }, select: { id: true, explanation: true, expectedConcepts: true } });
  const bank = new Map(rows.map((r) => [r.id, { explanation: r.explanation, expectedConcepts: r.expectedConcepts as unknown }]));
  const review = buildReview({
    id: attempt.id, difficulty: attempt.difficulty, status: attempt.status, score: attempt.score, maxScore: attempt.maxScore, percentage: attempt.percentage,
    questionIds, served: attempt.servedQuestions as unknown as ServedForReview[], saved: (attempt.answers as unknown as Record<string, SavedResult> | null),
    subtopicBreakdown: attempt.subtopicBreakdown as unknown as Record<string, { percentage: number }> | null,
  }, bank, (text) => workedSolutionFor(courseRow?.code, text));

  // Mastery: the value this attempt produced when it is stored (timed attempts keep their result); otherwise the CURRENT
  // mastery, labelled as such - an older untimed attempt's own before/after is not stored and is not reconstructed.
  const timing = (await timedModeActive()) ? await loadTiming(attempt.id) : null;
  const stored = storedResult(timing);
  const storedMastery = stored && typeof stored.topicMastery === 'object' && stored.topicMastery ? (stored.topicMastery as { previous: number | null; current: number; status: string }) : null;
  const live = await prisma.topicMastery.findUnique({ where: { userId_topicId: { userId: attempt.userId, topicId: attempt.topicId } }, select: { masteryPercentage: true, status: true } });
  const mastery = !review.scored ? null
    : storedMastery ? { ...storedMastery, source: 'THIS_ATTEMPT' as const }
    : live ? { previous: null, current: live.masteryPercentage, status: live.status, source: 'CURRENT' as const } : null;
  const topic = await prisma.topic.findUnique({ where: { id: attempt.topicId }, select: { name: true } });

  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ...review, subtopicBreakdown: (attempt.subtopicBreakdown as unknown as Record<string, unknown> | null) ?? {}, topicId: attempt.topicId, topicName: topic?.name ?? null, completedAt: attempt.completedAt, mastery, nextAction: nextAction(review) });
}
