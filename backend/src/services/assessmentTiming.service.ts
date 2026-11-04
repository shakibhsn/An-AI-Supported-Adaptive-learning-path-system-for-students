/**
 * Timed-assessment rules, as pure (database-free, clock-free) functions so every decision is unit-testable.
 * The caller passes `nowMs` from utils/clock (the SERVER clock); nothing here reads a client time as truth.
 *
 * Policy (approved):
 *  - The deadline is the end of the exam. The 5 s latency grace is NOT extra exam time: during it a save is accepted
 *    only if the student's answer was made (client estimate, server-offset) at or before the deadline.
 *  - A page hidden for more than 10 s auto-submits. A short interruption never does.
 *  - Auto-submitted attempts with no saved answer finalise as EXPIRED_EMPTY (no mastery / unlock effect).
 */

import type { AssessDifficulty } from './assessment.service';

export type SubmitReason = 'MANUAL' | 'TIMEOUT' | 'HIDDEN_TIMEOUT' | 'EXPIRED_EMPTY';

export const TIMING_DEFAULTS = {
  TIME_LIMIT_SECONDS: { EASY: 15 * 60, MEDIUM: 20 * 60, HARD: 30 * 60 } as Record<AssessDifficulty, number>,
  GRACE_MS: 5000,
  HIDDEN_LIMIT_MS: 10000,
  // The server measures the hidden gap between two requests, so it can read a few hundred ms longer than the
  // student really was away. This allowance stops a 9.x s absence being punished. Documented, small, configurable.
  HIDDEN_JITTER_MS: 1500,
  STALE_GRADING_MS: 5 * 60 * 1000,
  MAX_TEXT_ANSWER_CHARS: 5000,
};

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d;
};

export function timedAssessmentEnabled(): boolean {
  return String(process.env.TIMED_ASSESSMENT_ENABLED || '').toLowerCase() === 'true';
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
    hiddenLimitMs: num(process.env.ASSESSMENT_HIDDEN_LIMIT_MS, TIMING_DEFAULTS.HIDDEN_LIMIT_MS),
    hiddenJitterMs: num(process.env.ASSESSMENT_HIDDEN_JITTER_MS, TIMING_DEFAULTS.HIDDEN_JITTER_MS),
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

/** Hidden longer than the rule allows, measured by the SERVER between its own two timestamps. */
export function hiddenExceeded(hiddenSinceMs: number | null, nowMs: number, limitMs: number, jitterMs: number): boolean {
  return hiddenSinceMs !== null && nowMs - hiddenSinceMs > limitMs + jitterMs;
}

/** A client "I was hidden for N ms" claim is only trusted when the server never saw the hidden report (beacon lost). */
export function clientReportedHiddenExceeded(hiddenSinceMs: number | null, hiddenForMs: unknown, limitMs: number): boolean {
  return hiddenSinceMs === null && typeof hiddenForMs === 'number' && Number.isFinite(hiddenForMs) && hiddenForMs > limitMs;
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
