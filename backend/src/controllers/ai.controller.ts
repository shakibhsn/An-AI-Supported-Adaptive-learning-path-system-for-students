import { Request, Response } from 'express';
import { MATERIAL_BASE_SELECT } from '../services/materialResource.service';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import * as llm from '../services/llm.service';
import { getActivitySummary } from '../services/activity.service';
import { searchBooksForTopic } from '../services/openLibrary.service';
import { wantsBangla } from '../utils/textCompleteness';
import { advisorGate, getAdvisorReport } from '../services/advisor.service';

const MAX_CHAT_MESSAGE_LENGTH = 2000;

// Conversation context (only THIS student's own rows, same course + topic, recent):
// at most a few turns and a character budget (~1,500 tokens) so history cannot crowd out the answer.
const HISTORY_MAX_TURNS = 4;
const HISTORY_WINDOW_MS = 30 * 60 * 1000;
const HISTORY_REPLY_CHARS = 600;
const HISTORY_TOTAL_CHARS = 4000;
const HISTORY_TYPES = ['chat', 'chat_partial', 'chat_continued'];
const CONTINUE_USER_MARKER = '[continue]';
const CONTINUE_PROMPT = 'Please continue your previous answer from exactly where it stopped. Do not repeat anything you already said. Finish the remaining parts, completing each section.';

/** Removes internal detail (raw provider text) from an AI result before it is sent to the browser. */
function toClient<T extends { error?: string }>(result: T, requestId?: string): Omit<T, 'error'> & { requestId?: string } {
  const { error: _internal, ...safe } = result;
  return { ...safe, requestId };
}

async function loadHistory(userId: string, courseId: string, topicId: string | null, excludeId?: string): Promise<llm.LlmTurn[]> {
  const rows = await prisma.aIInteraction.findMany({
    where: {
      userId, // never another student's conversation
      courseId,
      topicId,
      interactionType: { in: HISTORY_TYPES },
      createdAt: { gte: new Date(Date.now() - HISTORY_WINDOW_MS) },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: HISTORY_MAX_TURNS,
    select: { userMessage: true, aiResponse: true },
  });
  const turns: llm.LlmTurn[] = [];
  let budget = HISTORY_TOTAL_CHARS;
  for (const r of rows) { // newest first; stop when the budget is spent
    const reply = r.aiResponse.slice(0, HISTORY_REPLY_CHARS);
    const cost = r.userMessage.length + reply.length;
    if (cost > budget) break;
    budget -= cost;
    turns.unshift({ role: 'user', content: r.userMessage }, { role: 'assistant', content: reply });
  }
  return turns;
}

function validatePersonalizeInput(weakTopics: unknown, learningPath: unknown): string | null {
  if (weakTopics !== undefined) {
    if (!Array.isArray(weakTopics) || weakTopics.length > 30) return 'weakTopics must be an array of at most 30 items.';
    for (const w of weakTopics as { name?: unknown; mastery?: unknown }[]) {
      if (typeof w?.name !== 'string' || w.name.length > 100 || typeof w.mastery !== 'number') return 'each weakTopics item needs a name (string) and mastery (number).';
    }
  }
  if (learningPath !== undefined) {
    if (!Array.isArray(learningPath) || learningPath.length > 30 || learningPath.some((t) => typeof t !== 'string' || t.length > 100)) return 'learningPath must be an array of at most 30 topic names.';
  }
  return null;
}

export async function personalize(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { courseId, weakTopics, learningPath, studyTimeMinutes, learningPreference, goal } = req.body;

  if (!courseId || typeof courseId !== 'string') return res.status(400).json({ error: 'courseId is required.' });
  const inputProblem = validatePersonalizeInput(weakTopics, learningPath);
  if (inputProblem) return res.status(400).json({ error: inputProblem });

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return res.status(404).json({ error: 'Course not found' });

  // Section 18 / Phase 5: retrieve the trusted materials AND Open Library
  // books for the path's topics and hand them to the LLM. The LLM may
  // recommend from this list but never invent one (capped to the first 5
  // path topics - this is a plan-generation call, not a per-message chat,
  // so a few extra parallel lookups here are fine; Open Library calls are
  // cheap in practice since searchBooksForTopic caches per course+topic).
  const pathTopicNames: string[] = Array.isArray(learningPath) ? learningPath : [];
  const bookLookupTopics = pathTopicNames.slice(0, 5);
  const [materialRows, bookResults] = await Promise.all([
    pathTopicNames.length
      ? prisma.learningMaterial.findMany({
          where: { courseId, isActive: true, topic: { name: { in: pathTopicNames } } },
          select: { ...MATERIAL_BASE_SELECT, topic: { select: { name: true } } },
          orderBy: { sortOrder: 'asc' },
        })
      : Promise.resolve([]),
    // Open Library lookups are spaced 1.1 s apart server-wide, so on a cold cache five of them would delay the plan by about 5 s. Each lookup gets a
    // short budget; one that is not back in time is skipped for THIS plan but keeps running and fills the cache for the next one (no extra requests).
    Promise.all(bookLookupTopics.map(async (topicName) => ({
      topicName,
      result: await Promise.race([
        searchBooksForTopic(course.name, topicName),
        new Promise<{ books: []; unavailable: true }>((resolve) => setTimeout(() => resolve({ books: [], unavailable: true }), Number(process.env.OPEN_LIBRARY_PLAN_BUDGET_MS) || 2500).unref?.()),
      ]),
    }))),
  ]);
  const availableMaterials = [
    ...materialRows.map((m) => ({ title: m.title, type: m.type, topic: m.topic.name, url: m.url })),
    ...bookResults.flatMap(({ topicName, result }) => result.books.map((b) => ({ title: b.title, type: 'BOOK', topic: topicName, url: b.url }))),
  ];

  const result = await llm.personalize({
    course: course.code,
    weakTopics,
    learningPath,
    studyTimeMinutes: studyTimeMinutes ?? 60,
    learningPreference: learningPreference ?? 'Video + Practice',
    goal: goal ?? `Understand ${course.code} fundamentals`,
    availableMaterials,
  }, { requestId: req.id });

  await prisma.aIInteraction.create({
    data: {
      userId: req.user.userId,
      courseId,
      interactionType: 'personalize',
      userMessage: JSON.stringify({ weakTopics, learningPath }),
      aiResponse: JSON.stringify(result),
    },
  });

  return res.json(toClient(result, req.id));
}

export async function chatEndpoint(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { courseId, topic, mastery, learningPath, message, style, continueInteractionId } = req.body as {
    courseId?: string; topic?: string; mastery?: number; learningPath?: string[]; message?: string; style?: llm.ChatStyle; continueInteractionId?: string;
  };
  const isContinue = typeof continueInteractionId === 'string' && continueInteractionId.length > 0;

  // Phase 5: basic input validation - the AI must remain usable/predictable
  // for empty and excessively long input, and must not silently proceed
  // with a missing courseId/topic/message (which would previously have
  // produced a confusing downstream error instead of a clear 400).
  if (!courseId || typeof courseId !== 'string') return res.status(400).json({ error: 'courseId is required.' });
  if (!topic || typeof topic !== 'string') return res.status(400).json({ error: 'topic is required.' });
  if (!isContinue && (!message || typeof message !== 'string' || message.trim().length === 0)) {
    return res.status(400).json({ error: 'message is required.' });
  }
  if (message !== undefined && typeof message !== 'string') return res.status(400).json({ error: 'message must be a string.' });
  if (message && message.length > MAX_CHAT_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `message is too long (max ${MAX_CHAT_MESSAGE_LENGTH} characters).` });
  }

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return res.status(404).json({ error: 'Course not found' });

  const topicRow = await prisma.topic.findFirst({ where: { courseId, name: topic } });

  // Prefer real, server-looked-up data over whatever the client claims
  // (the AI must only see numbers the backend itself verified). Client
  // values are only a fallback for the rare case the student is chatting
  // about a topic before any diagnostic/mastery record exists yet.
  let realMastery = mastery ?? 0;
  let recentPerformance: string | undefined;
  if (topicRow) {
    const masteryRow = await prisma.topicMastery.findUnique({
      where: { userId_topicId: { userId: req.user.userId, topicId: topicRow.id } },
    });
    if (masteryRow) realMastery = masteryRow.masteryPercentage;

    const attempts = await prisma.practiceQuestionAttempt.findMany({
      where: { userId: req.user.userId, topicId: topicRow.id },
      select: { isCorrect: true },
    });
    if (attempts.length > 0) {
      const acc = Math.round((attempts.filter((a) => a.isCorrect).length / attempts.length) * 100);
      recentPerformance = `Practice accuracy on ${topic}: ${acc}% over ${attempts.length} attempts.`;
    }
  }

  let realLearningPath = Array.isArray(learningPath) ? learningPath : [];
  const activePath = await prisma.learningPath.findFirst({
    where: { userId: req.user.userId, courseId, status: 'active' },
    include: { items: { include: { topic: true }, orderBy: { sequenceOrder: 'asc' } } },
  });
  if (activePath) realLearningPath = activePath.items.map((i) => i.topic.name);

  const pathIndex = realLearningPath.indexOf(topic);
  const pathPosition = pathIndex !== -1 && realLearningPath.length > 0
    ? `${pathIndex + 1} of ${realLearningPath.length} in your learning path`
    : undefined;

  // Resource-aware AI (Phase 5): the ONLY resources the model is allowed to
  // reference - real curated materials for this topic plus the Phase 4
  // Open Library integration (through its existing cache, so this costs
  // nothing extra on a repeat question about the same topic).
  const [weakMasteryRows, materialRows, bookResult] = await Promise.all([
    prisma.topicMastery.findMany({
      where: { userId: req.user.userId, courseId, status: { in: ['Weak/Critical', 'Needs Improvement'] }, topicId: { not: topicRow?.id } },
      include: { topic: { select: { name: true } } },
    }),
    topicRow
      ? prisma.learningMaterial.findMany({ where: { topicId: topicRow.id, isActive: true }, select: MATERIAL_BASE_SELECT, take: 5, orderBy: { sortOrder: 'asc' } })
      : Promise.resolve([]),
    topicRow ? searchBooksForTopic(course.name, topicRow.name) : Promise.resolve({ books: [], unavailable: true }),
  ]);

  const weakAreas = weakMasteryRows.map((m) => ({ topic: m.topic.name, mastery: Math.round(m.masteryPercentage) }));
  const availableResources: llm.ChatResource[] = [
    ...materialRows.map((m) => ({ title: m.title, type: m.type, url: m.url, source: 'internal' as const })),
    ...bookResult.books.map((b) => ({ title: b.title, type: 'BOOK', url: b.url, source: 'open_library' as const })),
  ];

  // Completed-activity summary (Phase 5's "completed learning activities"
  // context) - a count/duration, not an invented narrative.
  const [courseActivity, completedMaterialCount] = await Promise.all([
    getActivitySummary(req.user.userId, { courseId, range: 'week' }),
    prisma.materialCompletion.count({ where: { userId: req.user.userId, material: { courseId } } }),
  ]);
  const completedActivitiesSummary = `${completedMaterialCount} material${completedMaterialCount === 1 ? '' : 's'} completed in this course; ${Math.round(courseActivity.totalSeconds / 60)} minutes of activity logged this week.`;

  // --- Conversation context + the optional student-controlled "Continue" ---
  const userId = req.user.userId;
  let history: llm.LlmTurn[] = [];
  let effectiveMessage = message as string;
  let continuedFrom: { id: string; userMessage: string; aiResponse: string } | null = null;

  if (isContinue) {
    // Atomic claim: only the OWNER's still-partial reply can be continued, and only
    // one request at a time can win it - a double-click or retry gets 409, never a
    // second paid continuation.
    const claim = await prisma.aIInteraction.updateMany({
      where: { id: continueInteractionId, userId, courseId, interactionType: 'chat_partial' },
      data: { interactionType: 'chat_continuing' },
    });
    if (claim.count !== 1) {
      return res.status(409).json({ error: 'There is nothing to continue (it was already continued or is no longer available).', requestId: req.id });
    }
    const original = await prisma.aIInteraction.findUnique({ where: { id: continueInteractionId }, select: { id: true, userMessage: true, aiResponse: true } });
    continuedFrom = original;
    history = [
      ...(await loadHistory(userId, courseId, topicRow?.id ?? null, continueInteractionId)),
      { role: 'user', content: original!.userMessage },
      { role: 'assistant', content: original!.aiResponse.slice(0, 3000) },
    ];
    effectiveMessage = CONTINUE_PROMPT;
  } else {
    history = await loadHistory(userId, courseId, topicRow?.id ?? null);
  }

  // Token budget follows the student's language (Bangla needs ~1.6x), judged from this
  // message plus the student's recent messages - not from our English continue prompt.
  const languageSample = [message ?? '', continuedFrom?.userMessage ?? '', ...history.filter((t) => t.role === 'user').slice(-2).map((t) => t.content)].join(' ');

  const result = await llm.chat({
    course: course.code,
    topic,
    mastery: realMastery,
    learningPath: realLearningPath,
    message: effectiveMessage,
    languageSample: wantsBangla(languageSample) ? 'bangla' : undefined,
    style,
    recentPerformance,
    weakAreas,
    availableResources,
    completedActivitiesSummary,
    pathPosition,
    history,
  }, { requestId: req.id });

  let interactionId: string | undefined;
  if (continuedFrom && !result.success) {
    // The continuation failed: hand the claim back so the student can press Continue again.
    await prisma.aIInteraction.updateMany({ where: { id: continuedFrom.id, userId, interactionType: 'chat_continuing' }, data: { interactionType: 'chat_partial' } });
  } else {
    const row = await prisma.aIInteraction.create({
      data: {
        userId,
        courseId,
        topicId: topicRow?.id,
        // 'chat_partial' marks a reply that was cut short and can still be continued.
        interactionType: result.canContinue ? 'chat_partial' : 'chat',
        userMessage: continuedFrom ? CONTINUE_USER_MARKER : (message as string),
        aiResponse: result.reply,
      },
    });
    interactionId = row.id;
    if (continuedFrom) {
      await prisma.aIInteraction.updateMany({ where: { id: continuedFrom.id, userId, interactionType: 'chat_continuing' }, data: { interactionType: 'chat_continued' } });
    }
  }

  await prisma.learningActivity.create({
    data: { userId, courseId, topicId: topicRow?.id, activityType: 'AI_INTERACTION', source: 'in_app', endedAt: new Date(), durationSeconds: 0 },
  }).catch(() => undefined);

  return res.json({ ...toClient(result, req.id), interactionId });
}

// POST /api/ai/analyze-progress  { courseId }  (Sections 8/14 - "Analyze My Progress")
// Assembles ONLY real, backend-queried numbers and hands them to the LLM.
export async function analyzeProgressEndpoint(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { courseId } = req.body as { courseId?: string };
  if (!courseId || typeof courseId !== 'string') return res.status(400).json({ error: 'courseId is required.' });
  const userId = req.user.userId;

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return res.status(404).json({ error: 'Course not found' });

  const [topics, masteryRows, followUps, activityWeek] = await Promise.all([
    prisma.topic.findMany({ where: { courseId } }),
    prisma.topicMastery.findMany({ where: { userId, courseId } }),
    prisma.followUpAttempt.findMany({ where: { userId, courseId }, orderBy: { completedAt: 'desc' } }),
    getActivitySummary(userId, { courseId, range: 'week' }),
  ]);

  const masteryByTopicId = new Map(masteryRows.map((m) => [m.topicId, m]));
  const latestFollowUpByTopicId = new Map<string, (typeof followUps)[number]>();
  for (const f of followUps) if (!latestFollowUpByTopicId.has(f.topicId)) latestFollowUpByTopicId.set(f.topicId, f);

  const topicPayload = await Promise.all(
    topics.map(async (t) => {
      const mastery = masteryByTopicId.get(t.id);
      const [activity, attempts] = await Promise.all([
        getActivitySummary(userId, { courseId, topicId: t.id }),
        prisma.practiceQuestionAttempt.findMany({ where: { userId, topicId: t.id }, select: { isCorrect: true } }),
      ]);
      const followUp = latestFollowUpByTopicId.get(t.id);
      return {
        topic: t.name,
        masteryPercentage: mastery?.masteryPercentage ?? null,
        status: mastery?.status ?? 'Not Started',
        activityMinutes: activity.totalSeconds > 0 ? Math.round(activity.totalSeconds / 60) : null,
        practiceAccuracy: attempts.length > 0 ? Math.round((attempts.filter((a) => a.isCorrect).length / attempts.length) * 100) : null,
        followUpScore: followUp?.newMastery ?? null,
        improvement: followUp?.previousMastery != null ? Math.round((followUp.newMastery - followUp.previousMastery) * 10) / 10 : null,
      };
    }),
  );

  // Only send topics the student has actually touched - an empty/untouched
  // topic contributes nothing but noise (and the "don't invent data" rule
  // means the model shouldn't be commenting on topics with no signal at all).
  const touchedTopics = topicPayload.filter((t) => t.masteryPercentage !== null || t.activityMinutes !== null);

  const result = await llm.analyzeProgress({
    course: course.code,
    topics: touchedTopics,
    activityThisWeekMinutes: Math.round(activityWeek.totalSeconds / 60),
  }, { requestId: req.id });

  await prisma.aIInteraction.create({
    data: {
      userId,
      courseId,
      interactionType: 'analyze_progress',
      userMessage: JSON.stringify({ topicCount: touchedTopics.length }),
      aiResponse: result.analysis,
    },
  });

  return res.json({ ...toClient(result, req.id), data: { topics: touchedTopics, activityThisWeekMinutes: Math.round(activityWeek.totalSeconds / 60) } });
}

// POST /api/ai/advisor  { courseId, refresh? }  - Gemini "AI Learning Advisor" (read-only advice).
// Disabled until verified (see advisor.service.ts). It can never change mastery, scores,
// unlocks or the learning path - it only reads progress and returns advice.
export async function advisorEndpoint(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { courseId, refresh, cacheOnly } = req.body as { courseId?: string; refresh?: boolean; cacheOnly?: boolean };
  if (!courseId || typeof courseId !== 'string') return res.status(400).json({ error: 'courseId is required.' });

  const outcome = await getAdvisorReport({ userId: req.user.userId, courseId, refresh: refresh === true, cacheOnly: cacheOnly === true, requestId: req.id });
  // insights = deterministic weak topics / next step from the student's OWN recorded results (no AI); present in every outcome but not_found.
  switch (outcome.kind) {
    case 'disabled':
      return res.json({ success: false, enabled: false, code: 'ADVISOR_DISABLED', message: 'AI recommendations are not enabled yet. Your priorities below come directly from your recorded results.', insights: outcome.insights, requestId: req.id });
    case 'not_found':
      return res.status(404).json({ error: 'Course not found', requestId: req.id });
    case 'insufficient_data':
      return res.json({ success: true, enabled: true, report: null, message: outcome.insights.message, insights: outcome.insights, requestId: req.id });
    case 'not_generated':
      return res.json({ success: true, enabled: true, report: null, notGenerated: true, message: 'Press "Generate AI recommendations" for a personalised recommendation. Your priorities below come directly from your recorded results.', insights: outcome.insights, requestId: req.id });
    case 'rate_capped':
      return res.status(429).json({ success: false, enabled: true, code: 'ADVISOR_RATE_LIMITED', message: `You can generate up to ${outcome.limit} new recommendations per hour. Please try again later.`, insights: outcome.insights, requestId: req.id });
    case 'unavailable':
      return res.status(503).json({ success: false, enabled: true, code: 'ADVISOR_UNAVAILABLE', message: 'AI recommendations are temporarily unavailable. Your progress and learning path are not affected - please try again in a little while.', insights: outcome.insights, requestId: req.id });
    case 'ok':
      return res.json({ success: true, enabled: true, provider: outcome.provider, fallback: outcome.fallback, notice: outcome.notice, report: outcome.report, cached: outcome.cached, unchanged: outcome.unchanged === true, generatedAt: outcome.generatedAt, interactionId: outcome.interactionId, insights: outcome.insights, requestId: req.id });
  }
}

// GET /api/ai/advisor/status - lets the UI know whether to show the advisor at all (no secrets).
export async function advisorStatusEndpoint(_req: AuthenticatedRequest, res: Response) {
  return res.json({ enabled: advisorGate().ready });
}
