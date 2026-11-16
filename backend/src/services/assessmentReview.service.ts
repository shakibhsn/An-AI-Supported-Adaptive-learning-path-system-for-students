/**
 * Question-by-question answer review for a FINISHED assessment attempt.
 *
 * Read-only by construction: this module builds a view from what was SAVED when the attempt was finalised (served
 * questions, per-question scored results, percentage). It never grades, never recomputes a score, never touches mastery
 * and never writes. Viewing a review - once or a hundred times - cannot change any number.
 *
 * Nothing is invented: an MCQ explanation / a written-answer's key points are the bank's stored values; where the bank
 * stores no explanation or worked solution the review says so (`explanation: null`, `solution: null`).
 */
import type { WorkedSolution } from './workedSolutions.service';
import { UNVERIFIED_SOLUTION_NOTE } from './workedSolutions.service';
import { AssessDifficulty, identifyWeakSubtopics, nextDifficulty, passThresholdFor } from './assessment.service';

export type ReviewStatus = 'CORRECT' | 'INCORRECT' | 'PARTIAL' | 'UNANSWERED';

export interface ServedForReview {
  id: string;
  questionType: string;
  question: string;
  subtopic: string | null;
  options?: { letter: string; text: string }[];
  correctAnswer?: string;
  maxScore: number;
}
/** What the bank stores beyond the served snapshot. */
export interface BankForReview { explanation: string | null; expectedConcepts: unknown; }
/** One saved per-question result (shape written by finalizeAttempt). */
export interface SavedResult {
  questionType?: string;
  selectedAnswer?: string | null;
  isCorrect?: boolean;
  answerText?: string;
  earned?: number;
  maxScore?: number;
  feedback?: string;
  source?: 'llm' | 'fallback';
}

export interface ReviewAttemptInput {
  id: string;
  difficulty: string;
  status: string;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  questionIds: string[];
  served: ServedForReview[];
  saved: Record<string, SavedResult> | null;
  subtopicBreakdown: Record<string, { percentage: number }> | null;
}

export const NO_SOLUTION_MESSAGE = 'A verified step-by-step solution is not available for this question yet. The key points below show what a complete answer covers.';
export const NO_EXPLANATION_MESSAGE = 'A verified explanation is not available for this question yet.';

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function buildReview(input: ReviewAttemptInput, bank: Map<string, BankForReview>, solutionFor?: (questionText: string) => WorkedSolution | null) {
  const servedById = new Map(input.served.map((q) => [q.id, q]));
  const saved = input.saved || {};
  const questions = input.questionIds.map((id, index) => {
    const q = servedById.get(id);
    if (!q) return null;
    const res = saved[id];
    const b = bank.get(id);
    const explanation = text(b?.explanation) || null;
    const base = { index: index + 1, questionId: id, questionType: q.questionType, subtopic: q.subtopic, question: q.question, maxScore: q.maxScore };

    if (q.questionType === 'MCQ') {
      const selected = text(res?.selectedAnswer).toUpperCase() || null;
      const options = (q.options || []).map((o) => ({ letter: o.letter, text: o.text }));
      const textOf = (letter: string | null) => (letter ? options.find((o) => o.letter.toUpperCase() === letter)?.text ?? null : null);
      const correct = text(q.correctAnswer).toUpperCase() || null;
      // The saved verdict is the source of truth; it is never re-derived here.
      const status: ReviewStatus = !selected ? 'UNANSWERED' : res?.isCorrect ? 'CORRECT' : 'INCORRECT';
      return {
        ...base, status, earned: res?.earned ?? 0, options,
        selectedAnswer: selected, selectedAnswerText: textOf(selected),
        correctAnswer: correct, correctAnswerText: textOf(correct),
        explanation, explanationAvailable: !!explanation, explanationMessage: explanation ? null : NO_EXPLANATION_MESSAGE,
      };
    }

    const answerText = text(res?.answerText);
    const earned = res?.earned ?? 0;
    const status: ReviewStatus = !answerText ? 'UNANSWERED' : earned >= q.maxScore ? 'CORRECT' : earned <= 0 ? 'INCORRECT' : 'PARTIAL';
    const keyPoints = Array.isArray(b?.expectedConcepts) ? (b!.expectedConcepts as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
    const isProblem = q.questionType !== 'SHORT_ANSWER';
    const worked = isProblem && solutionFor ? solutionFor(q.question) : null;
    return {
      ...base, status, earned,
      submittedAnswer: answerText || null,
      keyPoints,
      evaluationFeedback: text(res?.feedback) || null,
      evaluatedBy: res?.source ?? null,
      explanation, explanationAvailable: !!explanation, explanationMessage: explanation ? null : NO_EXPLANATION_MESSAGE,
      // The bank has no worked solutions; never fabricate one.
      // Only an explicitly UNVERIFIED, separately stored worked solution is ever shown; otherwise none (never invented here).
      solution: worked, solutionAvailable: !!worked, solutionMessage: worked ? UNVERIFIED_SOLUTION_NOTE : isProblem ? NO_SOLUTION_MESSAGE : null,
    };
  }).filter((x): x is NonNullable<typeof x> => x !== null);

  const count = (s: ReviewStatus) => questions.filter((q) => q.status === s).length;
  const difficulty = input.difficulty as AssessDifficulty;
  const threshold = passThresholdFor(difficulty);
  const scored = input.status === 'completed' && input.percentage !== null;
  const passed = scored && threshold !== null ? (input.percentage as number) >= threshold : null;
  const next = passed ? nextDifficulty(difficulty) : null;
  const weak = input.subtopicBreakdown ? identifyWeakSubtopics(input.subtopicBreakdown) : [];

  return {
    attemptId: input.id,
    difficulty,
    status: input.status,
    scored,
    summary: {
      total: questions.length,
      correct: count('CORRECT'), incorrect: count('INCORRECT'), partial: count('PARTIAL'), unanswered: count('UNANSWERED'),
      score: scored ? input.score : null, maxScore: input.maxScore, percentage: scored ? input.percentage : null,
      passThreshold: threshold, passed, unlockedNextDifficulty: next,
    },
    weakSubtopics: weak,
    questions,
  };
}

/** A plain, deterministic next step (no AI): what the saved result implies. */
export function nextAction(review: ReturnType<typeof buildReview>): { type: string; message: string } {
  const s = review.summary;
  if (review.status === 'pending_review') return { type: 'RECHECK', message: 'Your answers are saved, but some written answers have not been marked by the AI yet. Use "Re-check marking" at the top of this page to get your official result.' };
  if (!review.scored) return { type: 'RETRY', message: 'This attempt was not scored. Start a new attempt when you are ready.' };
  if (s.unlockedNextDifficulty) {
    const name = s.unlockedNextDifficulty.charAt(0) + s.unlockedNextDifficulty.slice(1).toLowerCase();
    return { type: 'NEXT_LEVEL', message: `You reached the ${s.passThreshold}% threshold. The ${name} level is available - review any questions you missed first, then continue.` };
  }
  if (s.passThreshold !== null && s.passed === false) {
    return { type: 'REVIEW_AND_RETRY', message: review.weakSubtopics.length ? `Below the ${s.passThreshold}% threshold. Study ${review.weakSubtopics.join(', ')} in Learning Materials, then retry this level.` : `Below the ${s.passThreshold}% threshold. Review the questions you missed in Learning Materials, then retry this level.` };
  }
  return { type: 'REVIEW', message: review.weakSubtopics.length ? `Result recorded. Keep practising ${review.weakSubtopics.join(', ')}.` : 'Result recorded. Keep practising to strengthen this topic.' };
}
