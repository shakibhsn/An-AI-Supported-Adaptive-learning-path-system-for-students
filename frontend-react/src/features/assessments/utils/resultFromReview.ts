import type { AssessmentResult, AssessmentReview } from '@/types/api';

/** A result rebuilt from the saved review (reopening a finished attempt, or after a refresh), exactly as the classic openAssessReview did. */
export function resultFromReview(rv: AssessmentReview): AssessmentResult {
  return { attemptId: rv.attemptId, difficulty: rv.difficulty, status: rv.status, score: rv.summary.score, maxScore: rv.summary.maxScore, percentage: rv.summary.percentage, passed: rv.summary.passed, passThreshold: rv.summary.passThreshold, unlockedNextDifficulty: rv.summary.unlockedNextDifficulty, subtopicBreakdown: rv.subtopicBreakdown || {}, weakSubtopics: rv.weakSubtopics || [] };
}
