/**
 * Topic Assessment progression (Easy -> Medium -> Hard), shared by the assessment hub and the Full Topic Exam unlock.
 * Moved verbatim out of assessment.controller.ts; behaviour and thresholds are unchanged.
 */
import { prisma } from '../prisma';
import { ASSESSMENT_CONFIG, AssessDifficulty } from './assessment.service';

/**
 * Best (highest) percentage ever scored on a COMPLETED attempt at a given
 * difficulty - used purely to decide whether the next tier is unlocked.
 * Retrying a lower difficulty later and scoring worse never re-locks a tier
 * already unlocked (Section 6: "If Hard is unlocked... do not force the
 * student back"). Attempts that ended as 'expired' (EXPIRED_EMPTY) are never 'completed',
 * so they cannot affect unlocking.
 */
export async function bestCompletedPercentage(userId: string, topicId: string, difficulty: AssessDifficulty): Promise<number | null> {
  const rows = await prisma.assessmentAttempt.findMany({
    where: { userId, topicId, difficulty, status: 'completed' },
    select: { percentage: true },
  });
  if (rows.length === 0) return null;
  return Math.max(...rows.map((r) => r.percentage ?? 0));
}

export async function computeUnlockState(userId: string, topicId: string) {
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

