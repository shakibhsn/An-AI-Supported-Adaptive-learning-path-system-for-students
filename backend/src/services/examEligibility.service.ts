/**
 * Which topics have a Full Topic Exam, and when it unlocks for a student.
 *
 * Eligibility is DATA (TopicExamSettings; no row = eligible, active, visible) so an admin can change it later; no topic
 * name appears in code. A topic that is not eligible/active/visible never shows an exam and never blocks anything.
 *
 * Unlock (per topic): Easy >= 80 %  AND  Medium >= 85 %  AND  at least one genuinely SUBMITTED Hard attempt (any score).
 * "Submitted" means a completed attempt; opening an assessment, an in-progress attempt or an expired-empty attempt never counts.
 * The thresholds come from the existing assessment configuration - nothing is redefined here.
 */
import { prisma } from '../prisma';
import { ASSESSMENT_CONFIG } from './assessment.service';
import { bestCompletedPercentage } from './assessmentProgress.service';
import { loadExamRules } from './examConfig.service';

export interface TopicEligibility { eligible: boolean; reason: string | null }

export async function getTopicEligibility(topicId: string): Promise<TopicEligibility & { exists: boolean }> {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { id: true } });
  if (!topic) return { exists: false, eligible: false, reason: 'Topic not found.' };
  const s = await prisma.topicExamSettings.findUnique({ where: { topicId } });
  if (s && !s.examEligible) return { exists: true, eligible: false, reason: 'This topic does not have a Full Topic Exam.' };
  if (s && (!s.isActive || !s.studentVisible)) return { exists: true, eligible: false, reason: 'This topic is not currently available.' };
  const rules = await loadExamRules(topicId);
  if (!rules.enabled) return { exists: true, eligible: false, reason: 'The Full Topic Exam is not available for this topic right now.' };
  return { exists: true, eligible: true, reason: null };
}

export interface ExamUnlock {
  eligible: boolean;
  unlocked: boolean;
  reason: string | null;
  prerequisites: {
    easy: { required: number; best: number | null; met: boolean };
    medium: { required: number; best: number | null; met: boolean };
    hard: { submitted: boolean; best: number | null; met: boolean };
  };
  missing: string[];
}

export async function getExamUnlock(userId: string, topicId: string): Promise<ExamUnlock> {
  const el = await getTopicEligibility(topicId);
  const easy = await bestCompletedPercentage(userId, topicId, 'EASY');
  const medium = await bestCompletedPercentage(userId, topicId, 'MEDIUM');
  const hard = await bestCompletedPercentage(userId, topicId, 'HARD');
  const easyMet = easy !== null && easy >= ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD;
  const mediumMet = medium !== null && medium >= ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD;
  const hardMet = hard !== null;
  const missing: string[] = [];
  if (!easyMet) missing.push(`Pass the Easy assessment with at least ${ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD}%${easy !== null ? ` (your best so far: ${easy}%)` : ''}.`);
  if (!mediumMet) missing.push(`Pass the Medium assessment with at least ${ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD}%${medium !== null ? ` (your best so far: ${medium}%)` : ''}.`);
  if (!hardMet) missing.push('Complete and submit the Hard assessment.');
  return {
    eligible: el.eligible,
    unlocked: el.eligible && easyMet && mediumMet && hardMet,
    reason: el.reason,
    prerequisites: {
      easy: { required: ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD, best: easy, met: easyMet },
      medium: { required: ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD, best: medium, met: mediumMet },
      hard: { submitted: hardMet, best: hard, met: hardMet },
    },
    missing,
  };
}
