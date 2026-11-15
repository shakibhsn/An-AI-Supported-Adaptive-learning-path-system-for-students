import { Request, Response } from 'express';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { getTopicCompletion } from '../services/topicCompletion.service';

export async function getOverallProgress(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

  const courses = await prisma.course.findMany();
  const completion = await getTopicCompletion(req.user.userId);
  const results = [];
  for (const course of courses) {
    const mastery = await prisma.topicMastery.findMany({
      where: { userId: req.user.userId, courseId: course.id },
    });
    const avg = mastery.length > 0
      ? Math.round((mastery.reduce((sum, m) => sum + m.masteryPercentage, 0) / mastery.length) * 10) / 10
      : null;

    const [materialsCompleted, diagnosticAttempts, practiceAttempts, followUpAttempts] = await Promise.all([
      prisma.materialCompletion.count({ where: { userId: req.user.userId, material: { courseId: course.id } } }),
      prisma.diagnosticAttempt.count({ where: { userId: req.user.userId, courseId: course.id } }),
      prisma.practiceAttempt.count({ where: { userId: req.user.userId, courseId: course.id } }),
      prisma.followUpAttempt.count({ where: { userId: req.user.userId, courseId: course.id } }),
    ]);

    results.push({
      courseId: course.id,
      courseCode: course.code,
      courseName: course.name,
      averageMastery: avg,
      topicsAssessed: mastery.length,
      topicsCompleted: completion.byCourse[course.id]?.completed ?? 0,   // passed the topic's Final Test (existing completion rule)
      topicsTotal: completion.byCourse[course.id]?.total ?? 0,
      materialsCompleted,
      diagnosticAttempts,
      practiceAttempts,
      followUpAttempts,
    });
  }
  return res.json(results);
}

export async function getCourseProgress(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

  const mastery = await prisma.topicMastery.findMany({
    where: { userId: req.user.userId, courseId: req.params.courseId },
    include: { topic: true },
  });

  const progress = mastery.map((m) => ({
    topic: m.topic.name,
    currentMastery: m.masteryPercentage,
    previousMastery: m.previousPercentage,
    status: m.status,
    attempts: m.attempts,
    improvement: m.previousPercentage !== null
      ? Math.round((m.masteryPercentage - m.previousPercentage) * 10) / 10
      : null,
  }));

  return res.json({ courseId: req.params.courseId, progress });
}
