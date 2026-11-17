/**
 * Learning-path (re)generation.
 *
 * Extracted so the diagnostic, practice, and follow-up flows can all
 * regenerate a student's path from their current TopicMastery whenever
 * their mastery changes (Section 21). The deterministic sequencing lives
 * in adaptiveEngine.service.ts - this just wires it to the database.
 */

import { prisma } from '../prisma';
import { rankWeakTopics, TopicScore } from './mastery.service';
import { generateLearningPath, TopicMasterySnapshot } from './adaptiveEngine.service';

export type RegenerateResult =
  | { status: 'ok'; path: Awaited<ReturnType<typeof loadActivePath>> }
  | { status: 'no_mastery' }
  | { status: 'all_mastered' };

async function loadActivePath(userId: string, courseId: string) {
  return prisma.learningPath.findFirst({
    where: { userId, courseId, status: 'active' },
    include: { items: { include: { topic: true }, orderBy: { sequenceOrder: 'asc' } } },
  });
}

// The database (Topic.prerequisiteTopicId) is the single source of truth for
// prerequisites - this works for any course, not just the ones that happen
// to have a hardcoded entry somewhere. Shaped as { topicName -> prereq
// topicName | null } to match exactly what the adaptive engine expects.
export async function getPrerequisiteMap(courseId: string): Promise<Record<string, string | null>> {
  const topics = await prisma.topic.findMany({ where: { courseId } });
  const nameById = new Map(topics.map((t) => [t.id, t.name]));
  const map: Record<string, string | null> = {};
  for (const t of topics) {
    map[t.name] = t.prerequisiteTopicId ? nameById.get(t.prerequisiteTopicId) ?? null : null;
  }
  return map;
}

/** Names of the student's self-reported weak topics for this course that have no mastery record yet ([] when onboarding tables do not exist). */
async function selfReportedUnassessedTopicNames(userId: string, courseId: string, assessed: Set<string>): Promise<string[]> {
  try {
    const ok = await prisma.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public."StudentSelfReportedTopic"') IS NOT NULL AS ok`;
    if (!ok[0]?.ok) return [];
    const rows = await prisma.$queryRaw<{ name: string }[]>`SELECT t."name" FROM "StudentSelfReportedTopic" s JOIN "Topic" t ON t."id" = s."topicId" WHERE s."userId" = ${userId} AND s."courseId" = ${courseId} ORDER BY t."id"`;
    return rows.map((r) => r.name).filter((n) => !assessed.has(n));
  } catch { return []; }
}

export async function regeneratePath(userId: string, courseId: string): Promise<RegenerateResult> {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return { status: 'no_mastery' };

  const masteryRows = await prisma.topicMastery.findMany({
    where: { userId, courseId },
    include: { topic: true },
  });
  if (masteryRows.length === 0) return { status: 'no_mastery' };

  const allMastery: TopicMasterySnapshot[] = masteryRows.map((m) => ({
    topic: m.topic.name,
    score: m.masteryPercentage,
    status: m.status as TopicScore['status'],
  }));

  const shaped: Record<string, TopicScore> = Object.fromEntries(
    allMastery.map((m) => [m.topic, { topic: m.topic, correct: 0, total: 0, score: m.score, status: m.status }]),
  );
  const weakTopics = rankWeakTopics(shaped);

  // Self-reported weak topics (onboarding) that have NO assessed result yet stay in the path, so the first assessment does not silently drop what the student asked
  // for. The engine treats a topic without a mastery record as "needs attention" (its existing rule) and still places every prerequisite first; no mastery value is
  // stored or shown for these topics. No effect at all when onboarding has not been migrated or the student reported nothing.
  const selfNames = await selfReportedUnassessedTopicNames(userId, courseId, new Set(allMastery.map((m) => m.topic)));
  for (const name of selfNames) {
    if (!weakTopics.some((w) => w.topic === name)) weakTopics.push({ topic: name, score: 100, status: 'Developing' });
  }

  // Supersede whatever path is active now, regardless of outcome. Held as a lazy
  // Prisma operation so that, when a new path is created, "supersede old" and
  // "create new" commit together in ONE transaction (two concurrent regenerations
  // can no longer leave two 'active' paths behind).
  const supersedeActive = prisma.learningPath.updateMany({
    where: { userId, courseId, status: 'active' },
    data: { status: 'superseded' },
  });

  if (weakTopics.length === 0) {
    await supersedeActive;
    return { status: 'all_mastered' };
  }

  const prereqMap = await getPrerequisiteMap(courseId);
  const pathItems = generateLearningPath(prereqMap, weakTopics, allMastery);
  const topicByName = new Map(masteryRows.map((m) => [m.topic.name, m.topic]));
  // A path item needs a Topic row. Topics that were never assessed have no mastery row, so the self-reported ones (and the prerequisites they need) are looked up
  // here and ONLY here; a student without self-reported topics gets exactly the path they always got.
  if (selfNames.length) {
    const wanted = new Set<string>();
    for (const n of selfNames) { let cur: string | null = n; while (cur && !wanted.has(cur)) { wanted.add(cur); cur = prereqMap[cur] ?? null; } }
    for (const t of await prisma.topic.findMany({ where: { courseId, name: { in: [...wanted] } } })) if (!topicByName.has(t.name)) topicByName.set(t.name, t);
  }

  await prisma.$transaction([
    supersedeActive,
    prisma.learningPath.create({
      data: {
        userId,
        courseId,
        status: 'active',
        items: {
          create: pathItems
            .filter((item) => topicByName.has(item.topic))
            .map((item) => ({
              topicId: topicByName.get(item.topic)!.id,
              sequenceOrder: item.sequenceOrder,
              isRevision: item.isRevision,
              estimatedMinutes: item.estimatedMinutes,
            })),
        },
      },
    }),
  ]);

  return { status: 'ok', path: await loadActivePath(userId, courseId) };
}
