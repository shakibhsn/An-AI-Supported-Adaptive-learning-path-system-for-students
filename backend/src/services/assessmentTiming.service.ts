/**
 * Timed-assessment rules, as pure (database-free, clock-free) functions so every decision is unit-testable.
 * The caller passes `nowMs` from utils/clock (the SERVER clock); nothing here reads a client time as truth.
 *
 * Policy (approved):
 *  - The deadline is the end of the exam. The 5 s latency grace is NOT extra exam time: during it a save is accepted
 *    only if the student's answer was made (client estimate, server-offset) at or before the deadline.
 *  - Tab switching (Page Visibility): the FIRST time the student leaves the exam tab nothing is submitted; when they return
 *    they must answer "continue?" (YES keeps going, NO submits). Leaving a SECOND time submits immediately, with no dialog
 *    and no waiting period. The first leave has no time limit of its own; the main deadline keeps running throughout.
 *  - Auto-submitted attempts with no saved answer finalise as EXPIRED_EMPTY (no mastery / unlock effect).
 */

import type { AssessDifficulty } from './assessment.service';

export type SubmitReason =
  | 'MANUAL'
  | 'AUTO_SUBMITTED_TIMEOUT'
  | 'AUTO_SUBMITTED_TAB_SWITCH' // second leave of the exam tab
  | 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED' // student answered NO to "continue the exam?" (stored as an automatic submission)
  | 'EXPIRED_EMPTY';

const CURRENT_REASONS: ReadonlySet<string> = new Set(['MANUAL', 'AUTO_SUBMITTED_TIMEOUT', 'AUTO_SUBMITTED_TAB_SWITCH', 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', 'EXPIRED_EMPTY']);

/**
 * Values written before the rename. Nothing is rewritten in the database; every READ (and every request body) goes
 * through normalizeSubmitReason so old rows / old clients keep their meaning and no submission history is lost.
 */
const LEGACY_REASONS: Record<string, SubmitReason> = {
  TIMEOUT: 'AUTO_SUBMITTED_TIMEOUT',
  HIDDEN_TIMEOUT: 'AUTO_SUBMITTED_TAB_SWITCH',
};
export function normalizeSubmitReason(raw: unknown): SubmitReason | null {
  if (typeof raw !== 'string') return null;
  if (CURRENT_REASONS.has(raw)) return raw as SubmitReason;
  return LEGACY_REASONS[raw] ?? null;
}
/** Normalises the reason fields inside a stored result payload (resultSummary JSON) without touching anything else. */
export function normalizeResultPayload<T extends Record<string, unknown>>(payload: T): T {
  const r = normalizeSubmitReason(payload.submitReason);
  return r ? { ...payload, submitReason: r } : payload;
}

export const TIMING_DEFAULTS = {
  TIME_LIMIT_SECONDS: { EASY: 15 * 60, MEDIUM: 20 * 60, HARD: 30 * 60 } as Record<AssessDifficulty, number>,
  GRACE_MS: 5000,
  STALE_GRADING_MS: 5 * 60 * 1000,
  MAX_TEXT_ANSWER_CHARS: 5000,
};

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d;
};

/**
 * Topic Assessments (Easy / Medium / Hard) are NEVER timed and have no tab-switch restrictions (product decision).
 * This is the single switch that the whole Topic Assessment timed path hangs off, and it is permanently off: the
 * TIMED_ASSESSMENT_ENABLED environment variable is intentionally ignored. The timing/integrity helpers in this file are
 * shared and are used by the Full Topic Exam (services/exam*.ts), which is the only timed, integrity-checked exam.
 */
export function timedAssessmentEnabled(): boolean {
  return false;
}

/** Read per call so an operator (or test) can change them without a rebuild. Limits are backend-configured, never frontend constants. */
export function timingConfig() {
  return {
    timeLimitSeconds: {
      EASY: num(process.env.ASSESSMENT_TIME_EASY_SECONDS, TIMING_DEFAULTS.TIME_LIMIT_SECONDS.EASY),
      MEDIUM: num(process.env.ASSESSMENT_TIME_MEDIUM_SECONDS, TIMING_DEFAULTS.TIME_LIMIT_SECONDS.MEDIUM),
      HARD: num(process.env.ASSESSMENT_TIME_HARD_SECONDS, TIMING_DEFAULTS.TIME_LIMIT_SECONDS.HARD),
    } as Record<AssessDifficulty, number>,
    graceMs: num(process.env.ASSESSMENT_GRACE_MS, TIMING_DEFAULTS.GRACE_MS),
    staleGradingMs: num(process.env.ASSESSMENT_STALE_GRADING_MS, TIMING_DEFAULTS.STALE_GRADING_MS),
  };
}

export function remainingMs(deadlineMs: number, nowMs: number): number {
  return Math.max(0, deadlineMs - nowMs);
}

export type SaveWindow = 'open' | 'grace' | 'closed';

/** open: before the deadline. grace: within the latency grace after it. closed: later. */
export function saveWindow(deadlineMs: number, nowMs: number, graceMs: number): SaveWindow {
  if (nowMs <= deadlineMs) return 'open';
  if (nowMs <= deadlineMs + graceMs) return 'grace';
  return 'closed';
}

/**
 * May a save that ARRIVES at nowMs be accepted?
 * - open window: yes.
 * - grace window: only when the student's answer was made at or before the deadline AND not in the future.
 *   (answeredAtMs is the client's estimate of SERVER time; it can only ever buy the 5 s latency allowance.)
 * - closed: never.
 */
export function mayAcceptSave(deadlineMs: number, nowMs: number, graceMs: number, answeredAtMs?: number | null): boolean {
  const w = saveWindow(deadlineMs, nowMs, graceMs);
  if (w === 'open') return true;
  if (w === 'closed') return false;
  return typeof answeredAtMs === 'number' && Number.isFinite(answeredAtMs) && answeredAtMs <= deadlineMs && answeredAtMs <= nowMs;
}

/** Has the end-of-exam passed far enough that the server finalises on its own (deadline + grace, so in-flight saves can land)? */
export function isFinalisableAfterDeadline(deadlineMs: number, nowMs: number, graceMs: number): boolean {
  return nowMs >= deadlineMs + graceMs;
}

// --- tab switching (replaces the earlier "hidden for more than 10 s" rule) ----------------------------------

export type WarningState = 'NONE' | 'PENDING' | 'ACCEPTED' | 'DECLINED';
export interface TabState { count: number; warningState: WarningState }

export function normalizeWarningState(raw: unknown): WarningState {
  return raw === 'PENDING' || raw === 'ACCEPTED' || raw === 'DECLINED' ? raw : 'NONE';
}

/**
 * The student LEFT the exam tab (a new, de-duplicated hidden event).
 *  - Nothing recorded yet: this is the first leave. count 1, the warning becomes PENDING; the dialog is shown when they return.
 *  - Anything recorded already (after YES, or even before they answered the dialog): the SECOND leave => submit now.
 * No timers are involved: the decision depends only on the stored state, so refresh/reconnect cannot reset it.
 */
export function onTabHidden(s: TabState): TabState & { action: 'WARN_ON_RETURN' | 'SUBMIT' } {
  if (s.count === 0 && s.warningState === 'NONE') return { count: 1, warningState: 'PENDING', action: 'WARN_ON_RETURN' };
  return { count: s.count + 1, warningState: s.warningState, action: 'SUBMIT' };
}

export type WarningChoice = 'CONTINUE' | 'SUBMIT';
export type ChoiceOutcome =
  | { ok: true; warningState: 'ACCEPTED' | 'DECLINED'; action: 'CONTINUE_EXAM' | 'SUBMIT_DECLINED' }
  | { ok: false; reason: 'NOT_PENDING' | 'INVALID_CHOICE' };

/** The student answered the "Are you sure you want to continue the exam?" dialog. Only valid while it is pending. */
export function onWarningChoice(s: TabState, choice: unknown): ChoiceOutcome {
  if (choice !== 'CONTINUE' && choice !== 'SUBMIT') return { ok: false, reason: 'INVALID_CHOICE' };
  if (s.warningState !== 'PENDING') return { ok: false, reason: 'NOT_PENDING' };
  return choice === 'CONTINUE' ? { ok: true, warningState: 'ACCEPTED', action: 'CONTINUE_EXAM' } : { ok: true, warningState: 'DECLINED', action: 'SUBMIT_DECLINED' };
}

/**
 * Answer saves are refused only while the dialog is actually being shown (shownAt set) and unanswered.
 * Answers typed just BEFORE leaving still land: the dialog does not exist until the student returns.
 */
export function savesBlockedByWarning(warningState: WarningState, warningShownAt: Date | null | undefined): boolean {
  return warningState === 'PENDING' && !!warningShownAt;
}

// --- answers -------------------------------------------------------------------

export interface StoredAnswer {
  selectedAnswer?: string;
  answerText?: string;
  savedAt: string;
  rev?: number;
}

export function isAnsweredEntry(a: { selectedAnswer?: unknown; answerText?: unknown } | undefined | null): boolean {
  if (!a) return false;
  if (typeof a.selectedAnswer === 'string' && a.selectedAnswer.trim() !== '') return true;
  if (typeof a.answerText === 'string' && a.answerText.trim() !== '') return true;
  return false;
}

export function countSavedAnswers(saved: Record<string, StoredAnswer> | null | undefined): number {
  return Object.values(saved || {}).filter((a) => isAnsweredEntry(a)).length;
}

export type SaveCheck = { ok: true; entry: { selectedAnswer?: string; answerText?: string } | null } | { ok: false; error: string };

/** Validate one answer against the frozen served question. `entry: null` means "clear this answer". */
export function validateAnswerInput(
  served: { id: string; questionType: string; options?: { letter: string }[] } | undefined,
  input: { selectedAnswer?: unknown; answerText?: unknown },
  maxText = TIMING_DEFAULTS.MAX_TEXT_ANSWER_CHARS,
): SaveCheck {
  if (!served) return { ok: false, error: 'That question is not part of this assessment.' };
  if (served.questionType === 'MCQ') {
    if (input.answerText !== undefined) return { ok: false, error: 'This is a multiple-choice question.' };
    const sel = input.selectedAnswer;
    if (sel === undefined || sel === null || sel === '') return { ok: true, entry: null };
    if (typeof sel !== 'string') return { ok: false, error: 'selectedAnswer must be a string.' };
    const letters = (served.options || []).map((o) => o.letter.toUpperCase());
    if (!letters.includes(sel.trim().toUpperCase())) return { ok: false, error: 'That option does not exist for this question.' };
    return { ok: true, entry: { selectedAnswer: sel.trim().toUpperCase() } };
  }
  if (input.selectedAnswer !== undefined) return { ok: false, error: 'This question needs a written answer.' };
  const text = input.answerText;
  if (text === undefined || text === null) return { ok: true, entry: null };
  if (typeof text !== 'string') return { ok: false, error: 'answerText must be a string.' };
  if (text.length > maxText) return { ok: false, error: `Answer is too long (max ${maxText} characters).` };
  if (text.trim() === '') return { ok: true, entry: null };
  return { ok: true, entry: { answerText: text } };
}

// --- result summary --------------------------------------------------------------

export interface ServedLite { id: string; questionType: string; maxScore: number }
export interface ResultLite { selectedAnswer?: string | null; answerText?: string; isCorrect?: boolean; earned: number; maxScore: number; source?: string }

export interface ResultSummary {
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  attemptedEarned: number;
  attemptedPossible: number;
  /** Accuracy over the questions the student actually answered (earned / possible on those). null if none answered. */
  attemptedAccuracy: number | null;
  isProvisional: boolean;
}

/**
 * Counts and "attempted accuracy" for the result screen. Never invents marks: an unanswered question contributes
 * 0 earned to the official score (unchanged) and is excluded from attempted accuracy.
 * correct = full marks on the question; incorrect = answered but less than full marks; unanswered = nothing saved.
 */
export function summarizeResults(served: ServedLite[], results: Record<string, ResultLite | undefined>): ResultSummary {
  let answered = 0, correct = 0, incorrect = 0, unanswered = 0, attEarned = 0, attPossible = 0;
  let provisional = false;
  for (const q of served) {
    const r = results[q.id];
    const didAnswer = !!r && (q.questionType === 'MCQ' ? !!(r.selectedAnswer && String(r.selectedAnswer).trim()) : !!(r.answerText && r.answerText.trim()));
    if (!didAnswer) { unanswered++; continue; }
    answered++;
    attEarned += r!.earned;
    attPossible += r!.maxScore;
    if (r!.earned >= r!.maxScore) correct++; else incorrect++;
    if (q.questionType !== 'MCQ' && r!.source === 'fallback') provisional = true;
  }
  return {
    totalQuestions: served.length,
    answeredCount: answered,
    correctCount: correct,
    incorrectCount: incorrect,
    unansweredCount: unanswered,
    attemptedEarned: Math.round(attEarned * 100) / 100,
    attemptedPossible: attPossible,
    attemptedAccuracy: attPossible > 0 ? Math.round((attEarned / attPossible) * 1000) / 10 : null,
    isProvisional: provisional,
  };
}
