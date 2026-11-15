/**
 * "Topics Completed" for the student dashboard (replaces the old mastery-percentage metric).
 *
 * Completion rule (the app's existing one): a topic is COMPLETED when the student has a passing real Topic Exam / Final Test result for it, i.e. a
 * TopicExamResult row with passed = true. That table is the achievement record and "only this table feeds progression"; it is written only by real
 * (non-developer, non-testing-session) attempts after the existing 80% policy, so testing sessions and unconfirmed (still grading) attempts never count.
 *
 * Total = every topic that exists in the course, counted live, so adding a course or topic updates the number with no code change.
 * No schema change; read-only; never a fabricated number.
 */
import { prisma } from '../prisma';

export interface TopicCompletion { completed: number; total: number }

/** Per course: completed / total topics for one student, plus the overall figure. */
export async function getTopicCompletion(userId: string): Promise<{ byCourse: Record<string, TopicCompletion>; overall: TopicCompletion }> {
  const [topics, passed] = await Promise.all([
    prisma.topic.findMany({ select: { id: true, courseId: true } }),
    prisma.topicExamResult.findMany({ where: { userId, passed: true }, select: { topicId: true } }),
  ]);
  const passedIds = new Set(passed.map((p) => p.topicId));
  const byCourse: Record<string, TopicCompletion> = {};
  let completed = 0;
  for (const t of topics) {
    const c = (byCourse[t.courseId] ??= { completed: 0, total: 0 });
    c.total += 1;
    if (passedIds.has(t.id)) { c.completed += 1; completed += 1; }       // a result for a topic that no longer exists is simply not counted
  }
  return { byCourse, overall: { completed, total: topics.length } };
}
