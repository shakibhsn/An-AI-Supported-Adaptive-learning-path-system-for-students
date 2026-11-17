/**
 * Student onboarding: pick a course, say which topics feel difficult (or pick a starting preference), get an initial learning path, start studying.
 * NO diagnostic assessment is required and NO AI is called: the path comes from the existing deterministic engine (see onboardingPath.ts).
 *
 * Persistence (migration 20261117100000_student_onboarding, four additive tables): onboarding state, server-side course enrollment, the course preference
 * (mode + the initial path it produced) and the student's SELF-REPORTED weak topics. Self-reported weakness is kept apart from assessed mastery on purpose.
 * Raw SQL only (the Prisma client is not regenerated for these tables). Until the migration is applied the whole feature reports `available: false` and the
 * application behaves as before (the sign-in flow falls back to the previous first-time screen).
 *
 * Safety rules enforced HERE (the frontend is never trusted): the course must exist and have topics; every topic id must belong to that course; the mode must be
 * known; a student can only ever read or change their OWN rows (the user id always comes from the verified session); a repeated submission never creates a
 * second enrollment, a second preference or a second initial path (one advisory lock per student + unique keys + "same path" detection).
 */
import { prisma } from '../prisma';
import { logEvent } from '../utils/logger';
import { regeneratePath } from './learningPath.service';
import { buildInitialPath, explainPath, isOnboardingMode, InitialPath, OnboardingMode, PathTopic } from './onboardingPath';
import type { MasteryStatus } from './mastery.service';

const TABLES = ['StudentOnboarding', 'StudentCourseEnrollment', 'StudentCoursePreference', 'StudentSelfReportedTopic'];
let ready = false; let checkedAt = 0; let probing: Promise<boolean> | null = null;
const RECHECK_MS = 30_000;
export async function onboardingReady(): Promise<boolean> {
  if (ready) return true;
  if (probing) return probing;                                 // simultaneous first requests share ONE probe (the second must not be told "not available" while it runs)
  const t = Date.now();
  if (checkedAt !== 0 && t - checkedAt < RECHECK_MS) return false;
  checkedAt = t;
  probing = (async () => {
    try {
      const rows = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int n FROM unnest(ARRAY[${TABLES.map((x) => `'public."${x}"'`).join(',')}]) q WHERE to_regclass(q) IS NOT NULL`);
      ready = Number(rows[0]?.n) === TABLES.length;
    } catch { ready = false; }
    return ready;
  })().finally(() => { probing = null; });
  return probing;
}
/** Test hook: forget the probe result. */
export function resetOnboardingCacheForTests(): void { ready = false; checkedAt = 0; probing = null; }

export type Fail = { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Fail => ({ ok: false, status, code, error });
const MAX_TOPICS = 100;

export interface SelectionInput { courseId?: unknown; mode?: unknown; topicIds?: unknown }
interface Validated { courseId: string; courseName: string; courseCode: string; mode: OnboardingMode; topicIds: string[]; topics: PathTopic[] }

/** Checks everything about a submitted selection against the DATABASE. A client cannot reach another course's topics or an unknown course. */
async function validate(input: SelectionInput): Promise<Validated | Fail> {
  if (typeof input.courseId !== 'string' || !input.courseId) return fail(400, 'COURSE_REQUIRED', 'Choose a course.');
  if (!isOnboardingMode(input.mode)) return fail(400, 'INVALID_MODE', 'Choose which topics you want to improve, or one of the starting options.');
  const raw = input.topicIds === undefined ? [] : input.topicIds;
  if (!Array.isArray(raw) || raw.length > MAX_TOPICS || raw.some((x) => typeof x !== 'string' || !x || x.length > 64)) return fail(400, 'INVALID_TOPICS', 'The topic selection is not valid.');
  const topicIds = [...new Set(raw as string[])];
  const course = await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true, name: true, code: true } });
  const topics = course ? await prisma.topic.findMany({ where: { courseId: course.id }, orderBy: { id: 'asc' }, select: { id: true, name: true, prerequisiteTopicId: true } }) : [];
  if (!course || topics.length === 0) return fail(404, 'COURSE_UNAVAILABLE', 'This course is not available for a learning path yet.');
  const own = new Set(topics.map((t) => t.id));
  if (topicIds.some((id) => !own.has(id))) return fail(400, 'INVALID_TOPICS', 'One or more selected topics do not belong to this course.');
  return { courseId: course.id, courseName: course.name, courseCode: course.code, mode: input.mode, topicIds: input.mode === 'specific' ? topicIds : [], topics: topics.map((t) => ({ id: t.id, name: t.name, prerequisiteId: t.prerequisiteTopicId })) };
}

async function studentFacts(userId: string, courseId: string) {
  const [mastery, passed] = await Promise.all([
    prisma.topicMastery.findMany({ where: { userId, courseId }, select: { topicId: true, masteryPercentage: true, status: true } }),
    prisma.topicExamResult.findMany({ where: { userId, passed: true, topic: { courseId } }, select: { topicId: true } }),
  ]);
  return {
    masteryByTopicId: new Map(mastery.map((m) => [m.topicId, { score: m.masteryPercentage, status: m.status as MasteryStatus }])),
    completedIds: new Set(passed.map((p) => p.topicId)),
    hasPerformanceData: mastery.length > 0,
  };
}

export interface PathView { mode: OnboardingMode; effectiveMode: OnboardingMode; fallbackReason: InitialPath['fallbackReason']; title: string; explanation: string; recommendedStartTopicId: string | null; limitations: string[];
  items: { topicId: string; name: string; sequenceOrder: number; isRevision: boolean; estimatedMinutes: number; reason: string }[]; selfReportedTopics: { id: string; name: string }[]; usesExistingResults: boolean }

function viewOf(v: Validated, p: InitialPath, hasPerformanceData: boolean): PathView {
  const name = new Map(v.topics.map((t) => [t.id, t.name]));
  return {
    mode: p.mode, effectiveMode: p.effectiveMode, fallbackReason: p.fallbackReason, title: `Your Personalized ${v.courseCode.toUpperCase()} Learning Path`, explanation: explainPath(p, v.courseName),
    recommendedStartTopicId: p.recommendedStartTopicId, limitations: p.limitations, items: p.items, usesExistingResults: hasPerformanceData,
    selfReportedTopics: v.topicIds.map((id) => ({ id, name: name.get(id) ?? '' })),
  };
}

/** Preview: builds the path and WRITES NOTHING. Safe to call as often as the student changes a selection. */
export async function previewPath(userId: string, input: SelectionInput): Promise<{ ok: true; path: PathView } | Fail> {
  if (!(await onboardingReady())) return fail(503, 'ONBOARDING_UNAVAILABLE', 'Onboarding is not available yet.');
  const v = await validate(input); if ('ok' in v) return v;
  const facts = await studentFacts(userId, v.courseId);
  const p = buildInitialPath({ topics: v.topics, mode: v.mode, selectedIds: v.topicIds, completedIds: facts.completedIds, masteryByTopicId: facts.masteryByTopicId });
  return { ok: true, path: viewOf(v, p, facts.hasPerformanceData) };
}

/** Saves the selection, enrolls the student, stores the initial path and marks onboarding complete. Idempotent: the same submission twice changes nothing the second time. */
export async function completeOnboarding(userId: string, input: SelectionInput): Promise<{ ok: true; path: PathView; pathId: string | null; state: OnboardingState } | Fail> {
  if (!(await onboardingReady())) return fail(503, 'ONBOARDING_UNAVAILABLE', 'Onboarding is not available yet.');
  const v = await validate(input); if ('ok' in v) return v;
  const facts = await studentFacts(userId, v.courseId);
  const built = buildInitialPath({ topics: v.topics, mode: v.mode, selectedIds: v.topicIds, completedIds: facts.completedIds, masteryByTopicId: facts.masteryByTopicId });

  let pathId: string | null = null;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId + ':onboarding'}))`;            // one writer per student: a double click / second tab cannot race
    await tx.$executeRaw`INSERT INTO "StudentCourseEnrollment" ("userId","courseId","source") VALUES (${userId}, ${v.courseId}, 'onboarding') ON CONFLICT ("userId","courseId") DO NOTHING`;
    await tx.$executeRaw`DELETE FROM "StudentSelfReportedTopic" WHERE "userId" = ${userId} AND "courseId" = ${v.courseId}`;
    for (const id of v.topicIds) await tx.$executeRaw`INSERT INTO "StudentSelfReportedTopic" ("userId","courseId","topicId") VALUES (${userId}, ${v.courseId}, ${id}) ON CONFLICT ("userId","topicId") DO NOTHING`;

    if (!facts.hasPerformanceData) {
      // No assessed results yet: store the initial path. A student who already has results gets the performance-based path instead (below) - their progress is never overwritten.
      const active = await tx.learningPath.findFirst({ where: { userId, courseId: v.courseId, status: 'active' }, include: { items: { orderBy: { sequenceOrder: 'asc' } } } });
      const same = active && active.items.map((i) => i.topicId).join(',') === built.items.map((i) => i.topicId).join(',');
      if (same) pathId = active!.id;
      else if (built.items.length > 0) {
        const done = new Map((active?.items ?? []).map((i) => [i.topicId, i.status]));                  // keep the progress already recorded on the previous path
        if (active) await tx.learningPath.updateMany({ where: { id: active.id }, data: { status: 'superseded' } });
        const created = await tx.learningPath.create({ data: { userId, courseId: v.courseId, status: 'active', items: { create: built.items.map((i) => ({ topicId: i.topicId, sequenceOrder: i.sequenceOrder, isRevision: i.isRevision, estimatedMinutes: i.estimatedMinutes, status: done.get(i.topicId) ?? 'pending' })) } } });
        pathId = created.id;
      } else pathId = active?.id ?? null;
    }
    await tx.$executeRaw`INSERT INTO "StudentCoursePreference" ("userId","courseId","mode","initialPathId") VALUES (${userId}, ${v.courseId}, ${v.mode}, ${pathId})
      ON CONFLICT ("userId","courseId") DO UPDATE SET "mode" = EXCLUDED."mode", "initialPathId" = COALESCE(EXCLUDED."initialPathId", "StudentCoursePreference"."initialPathId"), "updatedAt" = now()`;
    await tx.$executeRaw`INSERT INTO "StudentOnboarding" ("userId","status","completedAt") VALUES (${userId}, 'completed', now())
      ON CONFLICT ("userId") DO UPDATE SET "status" = 'completed', "completedAt" = COALESCE("StudentOnboarding"."completedAt", now()), "updatedAt" = now()`;
  }, { timeout: 15000 });

  if (facts.hasPerformanceData) {
    const r = await regeneratePath(userId, v.courseId);                                                  // the existing engine; includes the student's still-unassessed self-reported topics
    if (r.status === 'ok' && r.path) { pathId = r.path.id; await prisma.$executeRaw`UPDATE "StudentCoursePreference" SET "initialPathId" = ${pathId}, "updatedAt" = now() WHERE "userId" = ${userId} AND "courseId" = ${v.courseId}`; }
  }
  logEvent('info', 'onboarding.completed', { mode: v.mode, selected: v.topicIds.length, items: built.items.length, performanceBased: facts.hasPerformanceData });
  return { ok: true, path: viewOf(v, built, facts.hasPerformanceData), pathId, state: await getState(userId) };
}

export interface OnboardingState {
  available: boolean; completed: boolean; completedAt: string | null;
  /** the student has no onboarding record AND no learning activity at all: show onboarding */
  needsOnboarding: boolean;
  enrolledCourseIds: string[];
  selections: Record<string, { mode: OnboardingMode; topicIds: string[]; initialPathId: string | null; updatedAt: string }>;
}

export async function getState(userId: string): Promise<OnboardingState> {
  const empty: OnboardingState = { available: false, completed: false, completedAt: null, needsOnboarding: false, enrolledCourseIds: [], selections: {} };
  if (!(await onboardingReady())) return empty;
  const [ob, enr, prefs, topics, act] = await Promise.all([
    prisma.$queryRaw<{ status: string; completedAt: Date | null }[]>`SELECT "status", "completedAt" FROM "StudentOnboarding" WHERE "userId" = ${userId}`,
    prisma.$queryRaw<{ courseId: string }[]>`SELECT "courseId" FROM "StudentCourseEnrollment" WHERE "userId" = ${userId} ORDER BY "createdAt"`,
    prisma.$queryRaw<{ courseId: string; mode: string; initialPathId: string | null; updatedAt: Date }[]>`SELECT "courseId", "mode", "initialPathId", "updatedAt" FROM "StudentCoursePreference" WHERE "userId" = ${userId}`,
    prisma.$queryRaw<{ courseId: string; topicId: string }[]>`SELECT "courseId", "topicId" FROM "StudentSelfReportedTopic" WHERE "userId" = ${userId}`,
    prisma.$queryRaw<{ a: boolean }[]>`SELECT (EXISTS (SELECT 1 FROM "TopicMastery" WHERE "userId" = ${userId}) OR EXISTS (SELECT 1 FROM "AssessmentAttempt" WHERE "userId" = ${userId})
      OR EXISTS (SELECT 1 FROM "LearningActivity" WHERE "userId" = ${userId}) OR EXISTS (SELECT 1 FROM "DiagnosticAttempt" WHERE "userId" = ${userId})
      OR EXISTS (SELECT 1 FROM "PracticeQuestionAttempt" WHERE "userId" = ${userId}) OR EXISTS (SELECT 1 FROM "MaterialCompletion" WHERE "userId" = ${userId})
      OR EXISTS (SELECT 1 FROM "ExamAttempt" WHERE "userId" = ${userId})) AS a`,
  ]);
  const completed = ob[0]?.status === 'completed';
  const selections: OnboardingState['selections'] = {};
  for (const p of prefs) selections[p.courseId] = { mode: p.mode as OnboardingMode, topicIds: topics.filter((t) => t.courseId === p.courseId).map((t) => t.topicId), initialPathId: p.initialPathId, updatedAt: p.updatedAt.toISOString() };
  return { available: true, completed, completedAt: ob[0]?.completedAt ? ob[0].completedAt.toISOString() : null, needsOnboarding: !completed && !act[0]?.a, enrolledCourseIds: enr.map((e) => e.courseId), selections };
}

// ---------------------------------------------------------------------------------------------------------------- Developer testing support
/** Only SYNTHETIC accounts (test mail domains) can be inspected or reset through the Developer console; a real student's onboarding is never touched this way. */
export const syntheticDomains = (env: NodeJS.ProcessEnv = process.env): string[] => (env.ONBOARDING_SYNTHETIC_DOMAINS || 'example.test,staging.test').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
export const isSyntheticEmail = (email: string, env: NodeJS.ProcessEnv = process.env): boolean => { const d = email.trim().toLowerCase().split('@')[1] ?? ''; return !!d && syntheticDomains(env).includes(d); };

async function syntheticStudent(email: unknown): Promise<{ ok: true; id: string; email: string } | Fail> {
  if (typeof email !== 'string' || !email.includes('@')) return fail(400, 'EMAIL_REQUIRED', 'Enter the synthetic student email.');
  if (!isSyntheticEmail(email)) return fail(403, 'NOT_SYNTHETIC', 'Only synthetic test accounts (test mail domains) can be inspected or reset here.');
  const u = await prisma.user.findUnique({ where: { email: email.trim() }, select: { id: true, email: true } });
  return u ? { ok: true, id: u.id, email: u.email } : fail(404, 'NOT_FOUND', 'No such account.');
}

export async function devInspect(email: unknown): Promise<{ ok: true; student: { email: string }; state: OnboardingState; courses: { courseId: string; courseCode: string; mode: string; selectedTopics: string[]; initialPath: { sequenceOrder: number; topic: string; status: string }[] | null }[] } | Fail> {
  if (!(await onboardingReady())) return fail(503, 'ONBOARDING_UNAVAILABLE', 'Onboarding is not available yet.');
  const st = await syntheticStudent(email); if (!st.ok) return st;
  const state = await getState(st.id);
  const courses = [];
  for (const [courseId, sel] of Object.entries(state.selections)) {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { code: true } });
    const names = await prisma.topic.findMany({ where: { id: { in: sel.topicIds } }, select: { name: true } });
    const path = sel.initialPathId ? await prisma.learningPath.findUnique({ where: { id: sel.initialPathId }, include: { items: { include: { topic: true }, orderBy: { sequenceOrder: 'asc' } } } }) : null;
    courses.push({ courseId, courseCode: course?.code ?? '', mode: sel.mode, selectedTopics: names.map((n) => n.name), initialPath: path ? path.items.map((i) => ({ sequenceOrder: i.sequenceOrder, topic: i.topic.name, status: i.status })) : null });
  }
  return { ok: true, student: { email: st.email }, state, courses };
}

/** Removes ONLY onboarding rows (state, onboarding enrollments, preferences, self-reported topics) and retires the initial path. Mastery, attempts, results and activity are never touched. */
export async function devReset(email: unknown): Promise<{ ok: true; removed: { onboarding: number; enrollments: number; preferences: number; selfReported: number; pathsRetired: number } } | Fail> {
  if (!(await onboardingReady())) return fail(503, 'ONBOARDING_UNAVAILABLE', 'Onboarding is not available yet.');
  const st = await syntheticStudent(email); if (!st.ok) return st;
  const id = st.id;
  const removed = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id + ':onboarding'}))`;
    const paths = await tx.$queryRaw<{ initialPathId: string }[]>`SELECT "initialPathId" FROM "StudentCoursePreference" WHERE "userId" = ${id} AND "initialPathId" IS NOT NULL`;
    const retired = paths.length ? await tx.learningPath.updateMany({ where: { id: { in: paths.map((p) => p.initialPathId) }, status: 'active' }, data: { status: 'superseded' } }) : { count: 0 };
    const selfReported = await tx.$executeRaw`DELETE FROM "StudentSelfReportedTopic" WHERE "userId" = ${id}`;
    const preferences = await tx.$executeRaw`DELETE FROM "StudentCoursePreference" WHERE "userId" = ${id}`;
    const enrollments = await tx.$executeRaw`DELETE FROM "StudentCourseEnrollment" WHERE "userId" = ${id} AND "source" = 'onboarding'`;
    const onboarding = await tx.$executeRaw`DELETE FROM "StudentOnboarding" WHERE "userId" = ${id}`;
    return { onboarding, enrollments, preferences, selfReported, pathsRetired: retired.count };
  });
  logEvent('info', 'onboarding.dev_reset', removed);
  return { ok: true, removed };
}
