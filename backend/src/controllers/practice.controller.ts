import { Request, Response } from 'express';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { calculateTopicScores, classifyStatus, blendMastery, AnswerRecord } from '../services/mastery.service';
import { regeneratePath } from '../services/learningPath.service';
import { recommendDifficulty, Difficulty, AttemptRecord, pickPracticeQuestions, shufflePracticeOptions } from '../services/adaptiveQuestion.service';
import { logEvent } from '../utils/logger';

export async function getPractice(req: Request, res: Response) {
  const { topicId } = req.query;
  // subtopic: null excludes the Randomized Adaptive Assessment question bank
  // (assessmentQuestions.ts - tagged with a subtopic, unlike every other
  // practice question) so this flat, undifferentiated practice list keeps
  // showing exactly what it always showed, unaffected by that separate,
  // level-locked feature living in the same table.
  const where: { courseId: string; topicId?: string; subtopic: null } = { courseId: req.params.courseId, subtopic: null };
  if (typeof topicId === 'string') where.topicId = topicId;

  const questions = await prisma.practiceQuestion.findMany({ where, include: { topic: true } });
  // Unlike diagnostic/follow-up (real assessments - correct answer withheld
  // until submission), practice mode is meant to teach: the frontend shows
  // immediate correct/incorrect feedback with an explanation per question,
  // so the correct answer and explanation are included here deliberately.
  const sanitized = questions.map((q) => ({
    id: q.id,
    topicId: q.topicId,
    topicName: q.topic.name,
    question: q.question,
    options: q.options,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    difficulty: q.difficulty,
    questionType: q.questionType,
  }));
  return res.json(sanitized);
}

// GET /api/topics/:topicId/practice/next?count=5
// Adaptive, topic-scoped practice set (Section 9-11): looks at the student's
// recent PracticeQuestionAttempt history on this topic, recommends a
// difficulty tier via adaptiveQuestion.service, and serves that many
// questions at that tier - preferring ones the student hasn't answered
// correctly recently (Section 19), falling back to the full pool if the
// topic doesn't have enough unseen questions at that tier yet.
export async function getAdaptivePractice(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const topicId = req.params.topicId;
  const count = Math.min(Math.max(parseInt(String(req.query.count ?? '5'), 10) || 5, 1), 10);

  const topic = await prisma.topic.findUnique({ where: { id: topicId } });
  if (!topic) return res.status(404).json({ error: 'Topic not found' });

  const history = await prisma.practiceQuestionAttempt.findMany({
    where: { userId: req.user.userId, topicId },
    orderBy: { attemptedAt: 'asc' },
    select: { difficulty: true, isCorrect: true },
  });

  // "Current" tier = whatever difficulty the student was most recently
  // served on this topic; MEDIUM if this is their first time here.
  const currentDifficulty = (history[history.length - 1]?.difficulty as Difficulty) || 'MEDIUM';
  const recommendation = recommendDifficulty(history as AttemptRecord[], currentDifficulty);

  const recentCorrectQuestionIds = new Set(
    (
      await prisma.practiceQuestionAttempt.findMany({
        where: { userId: req.user.userId, topicId, isCorrect: true },
        orderBy: { attemptedAt: 'desc' },
        take: 15,
        select: { questionId: true },
      })
    ).map((a) => a.questionId),
  );

  // Not every topic necessarily has a question bank at every tier yet (the
  // schema/engine support it - content just grows over time, Section 20).
  // If the recommended tier is empty for this topic, fall back through the
  // other tiers rather than serving nothing; note which tier actually got
  // used so the frontend doesn't claim a difficulty that wasn't really served.
  const fallbackOrder: Difficulty[] = [
    recommendation.recommendedDifficulty,
    ...(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).filter((d) => d !== recommendation.recommendedDifficulty),
  ];
  // subtopic: null - same exclusion as getPractice above, keeps the
  // Randomized Adaptive Assessment bank out of this separate rolling-window
  // engine's pool.
  const fetchPool = (difficulty: Difficulty) =>
    prisma.practiceQuestion.findMany({ where: { topicId, isFollowUp: false, difficulty, subtopic: null }, include: { topic: true } });

  let pool: Awaited<ReturnType<typeof fetchPool>> = [];
  let servedDifficulty: Difficulty = recommendation.recommendedDifficulty;
  for (const d of fallbackOrder) {
    pool = await fetchPool(d);
    if (pool.length > 0) {
      servedDifficulty = d;
      break;
    }
  }

  const chosen = pickPracticeQuestions(pool, recentCorrectQuestionIds, count);

  const shaped = chosen.map((q) => ({
    id: q.id,
    topicId: q.topicId,
    topicName: q.topic.name,
    question: q.question,
    options: shufflePracticeOptions((q.options as { letter: string; text: string }[]) || []),
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    difficulty: q.difficulty,
    questionType: q.questionType,
  }));

  const servedNote = servedDifficulty !== recommendation.recommendedDifficulty
    ? ` (no ${recommendation.recommendedDifficulty} questions exist yet for this topic, so ${servedDifficulty} was served instead)`
    : '';

  return res.json({
    questions: shaped,
    recommendation: { ...recommendation, servedDifficulty, reason: recommendation.reason + servedNote },
  });
}

export async function submitPractice(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const userId = req.user.userId;
  const { courseId, answers: rawAnswers } = req.body as {
    courseId: string;
    topicId?: string;
    answers: { questionId: string; selectedAnswer: string }[];
  };

  if (!courseId || !Array.isArray(rawAnswers) || rawAnswers.length === 0) {
    return res.status(400).json({ error: 'courseId and at least one answer are required.' });
  }
  if (rawAnswers.some((a) => typeof a?.questionId !== 'string' || typeof a?.selectedAnswer !== 'string')) {
    return res.status(400).json({ error: 'Each answer must have a questionId and a selectedAnswer, both strings.' });
  }

  // One answer per question per request: the same question listed twice must not be scored (or recorded) twice.
  const answers = Array.from(new Map(rawAnswers.map((a) => [a.questionId, a])).values());

  const questions = await prisma.practiceQuestion.findMany({
    where: { id: { in: answers.map((a) => a.questionId) } },
    include: { topic: true },
  });
  const questionById = new Map(questions.map((q) => [q.id, q]));
  if (questions.length === 0) return res.status(400).json({ error: 'No valid answers submitted.' });

  // The course comes from the QUESTIONS, not from the client: a question can only be recorded under the course it
  // belongs to. (Previously the client-supplied courseId was stored as-is, so a mismatching id created mastery/attempt
  // rows under the wrong course - or failed with a 500 half-way through the writes.)
  if (questions.some((q) => q.topic.courseId !== courseId)) {
    return res.status(400).json({ error: 'One or more answered questions do not belong to this course.' });
  }

  const scoringInput: AnswerRecord[] = [];
  const topicIdByName = new Map<string, string>();
  const questionAttempts: { userId: string; questionId: string; topicId: string; difficulty: string; isCorrect: boolean }[] = [];
  let totalCorrect = 0;

  for (const ans of answers) {
    const q = questionById.get(ans.questionId);
    if (!q) continue;
    const isCorrect = ans.selectedAnswer.trim().toUpperCase() === q.correctAnswer.trim().toUpperCase();
    if (isCorrect) totalCorrect++;
    scoringInput.push({ topic: q.topic.name, isCorrect });
    topicIdByName.set(q.topic.name, q.topicId);
    questionAttempts.push({ userId, questionId: q.id, topicId: q.topicId, difficulty: q.difficulty, isCorrect });
  }

  const perTopic = calculateTopicScores(scoringInput);

  // All writes succeed or fail TOGETHER: a failed request can no longer leave attempt history without its
  // PracticeAttempt / mastery update (or the reverse). The mastery rule itself (blendMastery / classifyStatus) is unchanged.
  const { results, masteryChanged } = await prisma.$transaction(async (tx) => {
    // Per-question history - powers adaptive difficulty selection (Section 9) and "avoid repeating recently-correct" (Section 19).
    await tx.practiceQuestionAttempt.createMany({ data: questionAttempts });

    const out: { topic: string; correct: number; total: number; practiceScore: number; previousMastery: number | null; newMastery: number; status: string }[] = [];
    let changed = false;
    for (const [topicName, data] of Object.entries(perTopic)) {
      const topicId = topicIdByName.get(topicName)!;

      await tx.practiceAttempt.create({ data: { userId, courseId, topicId, score: data.correct, totalQuestions: data.total } });

      const existing = await tx.topicMastery.findUnique({ where: { userId_topicId: { userId, topicId } } });
      const previous = existing?.masteryPercentage ?? null;
      const blended = blendMastery(previous, data.score);
      if (previous === null || blended !== previous) changed = true;

      await tx.topicMastery.upsert({
        where: { userId_topicId: { userId, topicId } },
        update: { previousPercentage: previous, masteryPercentage: blended, status: classifyStatus(blended), attempts: { increment: 1 } },
        create: { userId, courseId, topicId, masteryPercentage: blended, status: classifyStatus(blended), attempts: 1 },
      });

      out.push({ topic: topicName, correct: data.correct, total: data.total, practiceScore: data.score, previousMastery: previous, newMastery: blended, status: classifyStatus(blended) });
    }
    return { results: out, masteryChanged: changed };
  }, { timeout: 15000 });

  // Practice changed mastery -> keep the adaptive path in sync (Section 21). The answers are already saved, so a
  // path-regeneration hiccup must not turn a successful save into a failed request.
  let regen: Awaited<ReturnType<typeof regeneratePath>> | null = null;
  if (masteryChanged) {
    try { regen = await regeneratePath(userId, courseId); }
    catch (err) { logEvent('error', 'practice.path_regen_failed', { requestId: req.id, errorMessage: err instanceof Error ? err.message : String(err) }); }
  }

  return res.json({
    score: totalCorrect,
    totalQuestions: scoringInput.length,
    results,
    masteryChanged,
    learningPath: regen && regen.status === 'ok' ? regen.path : null,
  });
}
