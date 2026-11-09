/**
 * Developer testing tools for the Full Topic Exam (Phase 5a). Reached ONLY through requireDeveloper.
 * Test attempts are ordinary ExamAttempt rows with isDevTest = true, run through the SAME engine; isDevTest makes every
 * progress-writing step a no-op (mastery, TopicExamResult, achievement, learning path). Nothing here can touch a real attempt:
 * every query is scoped to userId = caller AND isDevTest = true.
 */
import { prisma } from '../prisma';
import { nowMs as clockNowMs } from '../utils/clock';
import { logEvent } from '../utils/logger';
import { ExamQuestionType, loadExamRules, sanitizeDistribution, totalRequested, examInfrastructureReady } from './examConfig.service';
import { getExamUnlock, getTopicEligibility } from './examEligibility.service';
import { describeAvailability, startExam, getAttemptView, applyExamSaves, settleIfDue, ExamServedQ, SaveItem } from './exam.service';
import { devToolsEnabled, getRole, Role } from './userRole.service';
import { codeExecutionAvailable } from './codeExecution/registry';

type Fail = { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Fail => ({ ok: false, status, code, error });

export const DEV_LIMITS = { minSeconds: 10, maxSeconds: 3600, maxQuestions: 60, overrideDefaultMinutes: 60, overrideMaxMinutes: 24 * 60 };

export async function whoAmI(userId: string) {
  const role: Role = await getRole(userId);
  return { allowed: devToolsEnabled() && (role === 'DEVELOPER' || role === 'ADMIN'), role, toolsEnabled: devToolsEnabled(), examReady: await examInfrastructureReady() };
}

async function activeOverride(userId: string, topicId: string) {
  const o = await prisma.devExamOverride.findUnique({ where: { userId_topicId: { userId, topicId } } });
  return o && o.unlockedForTesting && o.expiresAt.getTime() > clockNowMs() ? o : null;
}

/** Previews a (possibly locked) exam without starting anything. */
export async function preview(userId: string, topicId: string) {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { id: true, name: true } });
  if (!topic) return null;
  const rules = await loadExamRules(topicId);
  const [eligibility, unlock, availability, override] = await Promise.all([getTopicEligibility(topicId), getExamUnlock(userId, topicId), describeAvailability(topicId, rules), activeOverride(userId, topicId)]);
  return {
    topicId, topicName: topic.name, eligibility, unlock, availability,
    config: { durationSeconds: rules.durationSeconds, passPercentage: rules.passPercentage, distribution: rules.distribution, maxAttempts: rules.maxAttempts, cooldownHours: rules.cooldownHours },
    override: override ? { expiresAt: override.expiresAt.toISOString() } : null,
  };
}

export async function setOverride(userId: string, topicId: string, enabled: boolean, minutes?: number) {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { id: true } });
  if (!topic) return fail(404, 'TOPIC_NOT_FOUND', 'Topic not found.');
  if (!enabled) {
    await prisma.devExamOverride.deleteMany({ where: { userId, topicId } }); // only the caller's own row
    return { ok: true as const, override: null };
  }
  const m = Math.min(Math.max(Math.floor(Number(minutes) || DEV_LIMITS.overrideDefaultMinutes), 1), DEV_LIMITS.overrideMaxMinutes);
  const expiresAt = new Date(clockNowMs() + m * 60000);
  await prisma.devExamOverride.upsert({ where: { userId_topicId: { userId, topicId } }, create: { userId, topicId, expiresAt }, update: { expiresAt, unlockedForTesting: true } });
  return { ok: true as const, override: { expiresAt: expiresAt.toISOString() } };
}

export async function startTest(userId: string, role: Role, topicId: string, body: { durationSeconds?: unknown; distribution?: unknown }) {
  let durationSecondsOverride: number | undefined;
  if (body.durationSeconds !== undefined) {
    const d = Number(body.durationSeconds);
    if (!Number.isFinite(d) || d < DEV_LIMITS.minSeconds || d > DEV_LIMITS.maxSeconds) return fail(400, 'INVALID', `durationSeconds must be between ${DEV_LIMITS.minSeconds} and ${DEV_LIMITS.maxSeconds}.`);
    durationSecondsOverride = Math.floor(d);
  }
  let distributionOverride: Record<ExamQuestionType, number> | undefined;
  if (body.distribution !== undefined) {
    distributionOverride = sanitizeDistribution(body.distribution);
    if (!codeExecutionAvailable()) distributionOverride.CODING = 0; // coding only when a provider (the local fake) is configured
    const total = totalRequested(distributionOverride);
    if (total < 1 || total > DEV_LIMITS.maxQuestions) return fail(400, 'INVALID', `distribution must request between 1 and ${DEV_LIMITS.maxQuestions} questions.`);
  }
  const unlocked = role === 'ADMIN' || !!(await activeOverride(userId, topicId));
  const r = await startExam(userId, topicId, { isDevTest: true, skipUnlock: unlocked, ignoreAttemptLimits: true, durationSecondsOverride, distributionOverride });
  if (!r.ok) return r;
  const view = await getAttemptView(userId, r.attemptId);
  logEvent('info', 'dev.test_started', { userId, topicId, attemptId: r.attemptId, unlockedByOverride: unlocked });
  return { ok: true as const, resumed: r.resumed, view };
}

async function ownDevAttempt(userId: string, attemptId: string) {
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  return a && a.userId === userId && a.isDevTest ? a : null;
}

type AutofillMode = 'all' | 'p80' | 'p60' | 'none';
const MODE_FRACTION: Record<AutofillMode, number> = { all: 1, p80: 0.8, p60: 0.6, none: 0 };

/** Saves answers from the server-side key so a developer can reach an exact score. Only the caller's own in-progress test attempt. */
export async function autofill(userId: string, attemptId: string, mode: unknown) {
  if (typeof mode !== 'string' || !(mode in MODE_FRACTION)) return fail(400, 'INVALID', 'mode must be one of all, p80, p60, none.');
  const a = await ownDevAttempt(userId, attemptId);
  if (!a) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (a.status !== 'in_progress') return fail(409, 'ATTEMPT_CLOSED', 'This test attempt has already ended.');
  const served = a.servedQuestions as unknown as ExamServedQ[];
  const frac = MODE_FRACTION[mode as AutofillMode];
  const items: SaveItem[] = [];
  // per type, answer round(frac * n) questions fully/correctly; the others are answered wrongly (MCQ) or left empty
  for (const type of ['MCQ', 'SHORT_ANSWER', 'PROBLEM_SOLVING']) {
    const qs = served.filter((q) => q.questionType === type);
    const good = Math.round(frac * qs.length);
    qs.forEach((q, i) => {
      if (type === 'MCQ') {
        if (mode === 'none') return;
        const correct = (q.correctAnswer || '').toUpperCase();
        const wrong = (q.options || []).map((o) => o.letter.toUpperCase()).find((l) => l !== correct) || correct;
        items.push({ questionId: q.id, selectedAnswer: i < good ? correct : wrong });
      } else if (i < good) {
        items.push({ questionId: q.id, answerText: (q.expectedConcepts || []).join('. ') + '.' });
      }
    });
  }
  const out = await applyExamSaves(userId, attemptId, items);
  if (!out.ok) return out;
  return { ok: true as const, answered: out.answeredCount, mode };
}

/** Moves the deadline into the past (own test attempt only); the REAL settle path then submits it. */
export async function expireNow(userId: string, attemptId: string) {
  const a = await ownDevAttempt(userId, attemptId);
  if (!a) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (a.status !== 'in_progress') return fail(409, 'ATTEMPT_CLOSED', 'This test attempt has already ended.');
  await prisma.examAttempt.updateMany({ where: { id: a.id, userId, isDevTest: true, status: 'in_progress' }, data: { deadlineAt: new Date(clockNowMs() - 60000) } });
  await settleIfDue(a.id);
  return { ok: true as const, view: await getAttemptView(userId, a.id) };
}

/** Reset: deletes ONLY the caller's own dev-test attempts for the topic. The predicate cannot match a real attempt. */
export async function resetTestAttempts(userId: string, topicId: string, confirm: unknown) {
  if (confirm !== true) return fail(400, 'CONFIRM_REQUIRED', 'Send { "confirm": true } to delete your developer test attempts for this topic.');
  const r = await prisma.examAttempt.deleteMany({ where: { userId, topicId, isDevTest: true } });
  logEvent('info', 'dev.test_reset', { userId, topicId, removed: r.count });
  return { ok: true as const, removed: r.count };
}

