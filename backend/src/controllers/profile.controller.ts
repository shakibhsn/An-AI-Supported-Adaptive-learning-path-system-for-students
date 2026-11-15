import { Response } from 'express';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { getActivitySummary } from '../services/activity.service';
import { reasonForWeakTopic, reasonForRevisionTopic } from '../services/recommendation.service';
import { MasteryStatus } from '../services/mastery.service';
import { getTopicCompletion } from '../services/topicCompletion.service';
import { getPrerequisiteMap } from '../services/learningPath.service';
import { MATERIAL_BASE_SELECT } from '../services/materialResource.service';

// GET /api/profile/summary
// Every number here is a real aggregate over the student's own rows - no
// hardcoded/simulated values (Student Profile spec Section 2). Reuses the
// exact same tables/definitions the rest of the app already uses (e.g.
// "topics mastered" = TopicMastery.status === 'Mastered', identical to the
// Mastery Map's definition - Section 14 "data consistency").
export async function getProfileSummary(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const userId = req.user.userId;

  const [masteryRows, activity, assessmentsCompleted, practiceCompleted, coursesTouched] = await Promise.all([
    prisma.topicMastery.findMany({ where: { userId } }),
    getActivitySummary(userId, { range: 'all' }),
    prisma.assessmentAttempt.count({ where: { userId, status: 'completed' } }),
    prisma.practiceAttempt.count({ where: { userId } }),
    prisma.$transaction([
      prisma.diagnosticAttempt.findMany({ where: { userId }, select: { courseId: true }, distinct: ['courseId'] }),
      prisma.topicMastery.findMany({ where: { userId }, select: { courseId: true }, distinct: ['courseId'] }),
      prisma.learningActivity.findMany({ where: { userId }, select: { courseId: true }, distinct: ['courseId'] }),
    ]),
  ]);

  const overallProgress = masteryRows.length > 0
    ? Math.round((masteryRows.reduce((sum, m) => sum + m.masteryPercentage, 0) / masteryRows.length) * 10) / 10
    : null;

  const completion = await getTopicCompletion(userId);
  const coursesStudied = new Set(coursesTouched.flat().map((c) => c.courseId)).size;
  const topicsMastered = masteryRows.filter((m) => m.status === 'Mastered').length;

  return res.json({
    topicsCompleted: completion.overall.completed, // topics whose Final Test the student passed (existing completion rule)
    topicsTotal: completion.overall.total,
    overallProgress, // kept for API compatibility (the pages no longer show it); null if no mastery data yet - never fabricated
    learningTimeSeconds: activity.totalSeconds,
    coursesStudied,
    topicsStudied: masteryRows.length,
    topicsMastered,
    assessmentsCompleted,
    practiceCompleted,
    activityByType: activity.byType, // [{ activityType, totalSeconds, count }] - feeds the Learning Time Summary breakdown
  });
}

// GET /api/profile/activity?limit=15
// Merges every kind of real, timestamped "completed" record the app
// already stores into one chronological feed (Sections 7-8). Nothing here
// is synthesized - each entry is read straight from its own table.
export async function getActivityFeed(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const userId = req.user.userId;
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '15'), 10) || 15, 1), 100);

  const [materials, assessments, practices, followUps, diagnostics, longMaterialViews] = await Promise.all([
    prisma.materialCompletion.findMany({ where: { userId }, include: { material: { select: MATERIAL_BASE_SELECT } }, orderBy: { completedAt: 'desc' }, take: limit }),
    prisma.assessmentAttempt.findMany({ where: { userId, status: 'completed' }, include: { topic: true }, orderBy: { completedAt: 'desc' }, take: limit }),
    prisma.practiceAttempt.findMany({ where: { userId }, include: { topic: true }, orderBy: { completedAt: 'desc' }, take: limit }),
    prisma.followUpAttempt.findMany({ where: { userId }, include: { topic: true }, orderBy: { completedAt: 'desc' }, take: limit }),
    prisma.diagnosticAttempt.findMany({ where: { userId }, include: { course: true }, orderBy: { completedAt: 'desc' }, take: limit }),
    // Only real, meaningfully-long, actually-finished in-app viewing spans -
    // never a claim about exact external YouTube watch time (Section 6).
    prisma.learningActivity.findMany({
      where: { userId, activityType: 'MATERIAL_VIEW', source: 'in_app', endedAt: { not: null }, durationSeconds: { gte: 60 } },
      include: { topic: true, material: { select: MATERIAL_BASE_SELECT } },
      orderBy: { endedAt: 'desc' },
      take: limit,
    }),
  ]);

  type FeedItem = { type: string; label: string; subLabel: string | null; timestamp: string; meta: Record<string, unknown> };
  const items: FeedItem[] = [];

  for (const m of materials) {
    items.push({ type: 'MATERIAL_COMPLETED', label: `Completed: ${m.material.title}`, subLabel: m.material.type, timestamp: m.completedAt.toISOString(), meta: { materialId: m.materialId } });
  }
  for (const a of assessments) {
    items.push({
      type: 'ASSESSMENT',
      label: `${a.difficulty.charAt(0)}${a.difficulty.slice(1).toLowerCase()} Assessment — ${a.topic.name}`,
      subLabel: `Score: ${a.percentage}%`,
      timestamp: (a.completedAt as Date).toISOString(),
      meta: { topic: a.topic.name, difficulty: a.difficulty, percentage: a.percentage },
    });
  }
  for (const p of practices) {
    items.push({
      type: 'PRACTICE',
      label: `Practice Completed — ${p.topic.name}`,
      subLabel: `${p.score}/${p.totalQuestions} correct`,
      timestamp: p.completedAt.toISOString(),
      meta: { topic: p.topic.name, score: p.score, total: p.totalQuestions },
    });
  }
  for (const f of followUps) {
    items.push({
      type: 'FOLLOW_UP',
      label: `Follow-up Assessment — ${f.topic.name}`,
      subLabel: `Score: ${f.newMastery}%`,
      timestamp: f.completedAt.toISOString(),
      meta: { topic: f.topic.name, score: f.newMastery },
    });
  }
  for (const d of diagnostics) {
    items.push({
      type: 'DIAGNOSTIC',
      label: `Diagnostic Assessment — ${d.course.name}`,
      subLabel: `${d.score}/${d.totalQuestions} correct`,
      timestamp: d.completedAt.toISOString(),
      meta: { course: d.course.code, score: d.score, total: d.totalQuestions },
    });
  }
  for (const v of longMaterialViews) {
    const minutes = Math.round(v.durationSeconds / 60);
    items.push({
      type: 'MATERIAL_VIEW',
      label: `Playlist/Video Learning${v.topic ? ` — ${v.topic.name}` : ''}`,
      subLabel: `${minutes} minute${minutes === 1 ? '' : 's'} tracked`,
      timestamp: (v.endedAt as Date).toISOString(),
      meta: { topic: v.topic?.name ?? null, minutes },
    });
  }

  items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return res.json({ items: items.slice(0, limit), hasMore: items.length > limit });
}

// GET /api/profile/focus
// "Current Learning Focus" (Section 5): the next pending topic in each
// course's ACTUAL active adaptive learning path, with the same real,
// data-derived reason string the Mastery Map already computes - never an
// invented explanation.
export async function getCurrentFocus(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const userId = req.user.userId;

  const courses = await prisma.course.findMany();
  const focuses = [];

  for (const course of courses) {
    const path = await prisma.learningPath.findFirst({
      where: { userId, courseId: course.id, status: 'active' },
      include: { items: { include: { topic: true }, orderBy: { sequenceOrder: 'asc' } } },
    });
    if (!path) continue;
    const nextItem = path.items.find((i) => i.status !== 'completed');
    if (!nextItem) continue;

    const mastery = await prisma.topicMastery.findUnique({ where: { userId_topicId: { userId, topicId: nextItem.topicId } } });
    const prereqMap = await getPrerequisiteMap(course.id);
    const unlocks = new Map<string, string>();
    for (const [topic, prereq] of Object.entries(prereqMap)) if (prereq) unlocks.set(prereq, topic);

    const status = mastery?.status as MasteryStatus | undefined;
    const reason = mastery && status && status !== 'Mastered'
      ? reasonForWeakTopic(nextItem.topic.name, mastery.masteryPercentage, status, unlocks.get(nextItem.topic.name))
      : mastery && status === 'Mastered' && unlocks.get(nextItem.topic.name)
        ? reasonForRevisionTopic(nextItem.topic.name, mastery.masteryPercentage, unlocks.get(nextItem.topic.name)!)
        : `${nextItem.topic.name} is next in your adaptive learning path for ${course.code} - no assessment data yet for this topic.`;

    focuses.push({
      courseCode: course.code,
      courseName: course.name,
      topic: nextItem.topic.name,
      topicId: nextItem.topicId,
      isRevision: nextItem.isRevision,
      currentMastery: mastery?.masteryPercentage ?? null,
      reason,
    });
  }

  return res.json({ focuses });
}

// Shared by getAssessmentImprovement (below) and getLearningInsights
// (Phase 6) so both report the exact same improvement numbers from the
// exact same real AssessmentAttempt history - never two independently-
// derived "improvement" signals that could quietly disagree.
async function computeAssessmentImprovements(userId: string, courseId?: string) {
  const attempts = await prisma.assessmentAttempt.findMany({
    where: { userId, status: 'completed', ...(courseId ? { courseId } : {}) },
    include: { topic: true },
    orderBy: { completedAt: 'asc' },
  });

  const byTopic = new Map<string, typeof attempts>();
  for (const a of attempts) {
    const list = byTopic.get(a.topicId) ?? [];
    list.push(a);
    byTopic.set(a.topicId, list);
  }

  return [...byTopic.values()].map((list) => {
    const first = list[0];
    const latest = list[list.length - 1];
    const hasPrevious = list.length >= 2;
    return {
      topic: first.topic.name,
      topicId: first.topicId,
      initialPercentage: hasPrevious ? first.percentage : null,
      latestPercentage: latest.percentage,
      improvement: hasPrevious ? Math.round(((latest.percentage ?? 0) - (first.percentage ?? 0)) * 10) / 10 : null,
      hasPrevious,
      attemptCount: list.length,
    };
  });
}

// GET /api/profile/assessment-improvement
// Section 9: real before/after using the student's ACTUAL AssessmentAttempt
// history per topic (earliest completed vs. most recent completed). A topic
// with only one completed attempt honestly reports "no previous assessment"
// rather than fabricating an improvement number.
export async function getAssessmentImprovement(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const results = await computeAssessmentImprovements(req.user.userId);
  return res.json({ results });
}

// GET /api/profile/insights?courseId=  (Phase 6 - "Learning Insights")
// Deterministic, rule-based statements straight from real stored data - NOT
// an LLM call (that remains the separate, on-demand "Analyze My Progress"
// feature in insights.controller.ts/analyzeProgress). Every insight here is
// the direct output of a query; nothing is inferred, phrased by a model, or
// guessed. If there's no data yet, this returns an empty, honest list -
// never a fabricated "you're doing great" with nothing behind it.
export async function getLearningInsights(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const userId = req.user.userId;
  const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : undefined;

  const [masteryRows, improvements, completedThisWeek] = await Promise.all([
    prisma.topicMastery.findMany({ where: { userId, ...(courseId ? { courseId } : {}) }, include: { topic: true } }),
    computeAssessmentImprovements(userId, courseId),
    prisma.materialCompletion.count({
      where: {
        userId,
        completedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        ...(courseId ? { material: { courseId } } : {}),
      },
    }),
  ]);

  const insights: { type: 'improvement' | 'weak_area' | 'activity'; text: string }[] = [];

  // "You improved in X" - only topics with a REAL earlier assessment to
  // compare against, and only where the number actually went up.
  const improved = improvements.filter((r) => r.hasPrevious && (r.improvement ?? 0) > 0);
  for (const r of improved.slice(0, 3)) {
    insights.push({ type: 'improvement', text: `You improved in ${r.topic} by ${r.improvement} points (now ${r.latestPercentage}%).` });
  }

  // "You still need practice in Y" - real Weak/Critical or Needs Improvement topics.
  const weak = masteryRows.filter((m) => m.status === 'Weak/Critical' || m.status === 'Needs Improvement');
  for (const m of weak.slice(0, 3)) {
    insights.push({ type: 'weak_area', text: `You still need practice in ${m.topic.name} (currently ${Math.round(m.masteryPercentage)}%).` });
  }

  // "You completed N learning activities" - real MaterialCompletion rows, this week.
  if (completedThisWeek > 0) {
    insights.push({ type: 'activity', text: `You completed ${completedThisWeek} learning material${completedThisWeek === 1 ? '' : 's'} this week.` });
  }

  return res.json({ insights, hasData: masteryRows.length > 0 });
}
