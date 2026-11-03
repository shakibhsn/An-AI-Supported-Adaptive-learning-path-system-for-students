/**
 * AI Learning Advisor (Gemini, with an explicitly approved, clearly labeled Groq fallback).
 *
 * ROLE: read-only advice. This module reads the student's stored progress and
 * writes ONE kind of record - an AIInteraction row of type 'advisor'. It has no
 * code path to mastery, assessment scores, unlocks, prerequisites or the
 * learning path; those stay owned by the adaptive engine.
 *
 * SAFETY RULES enforced here:
 *  - Disabled until BOTH GEMINI_ADVISOR_ENABLED=true AND a verification record
 *    (written by scripts/verifyGemini.ts after a real successful call) exists
 *    for the currently configured GEMINI_MODEL.
 *  - Providers get a minimal, de-identified digest: topic names and numbers.
 *    No name, email, student id, user id or free text.
 *  - Output is validated: only topics from the digest may appear, URLs are
 *    stripped (the advisor must never invent resources), lengths are capped.
 *  - If Gemini fails, Groq may answer ONLY when ADVISOR_GROQ_FALLBACK !== 'false',
 *    and the response says so (provider + notice). Never silent. If both fail,
 *    the caller gets a friendly "unavailable".
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../prisma';
import { getActivitySummary } from './activity.service';
import { AiCallError } from './aiReliability';
import { callGemini, geminiConfig, isGeminiConfigured } from './geminiClient';
import { TOKEN_BUDGETS, callLlm } from './llm.service';
import { logEvent } from '../utils/logger';

export const ADVISOR_SYSTEM_PROMPT = `You are the AI Learning Advisor of an adaptive learning app. You analyse a student's REAL stored progress data and give personalised study advice.

You receive a JSON digest. It is the complete and only truth about the student:
- topics: mastery percentage, status, practice accuracy, activity minutes, follow-up improvement, and each topic's prerequisite topic.
- officialLearningPath: the order decided by the app's own adaptive engine.

STRICT RULES:
- Use only topic names and numbers present in the digest. Never invent a score, duration, topic, or activity. If a value is null, say there is not enough data for it.
- You do NOT decide the learning path, scores, mastery, or what is unlocked. Do not reorder officialLearningPath or claim anything is unlocked/locked. Advice only.
- Do not mention or invent any book, video, website, or URL.
- Explain how weak topics relate to each other using the prerequisite links given (e.g. a weak prerequisite can explain a weak dependent topic).
- Be specific, practical and encouraging; keep every field short.

Return VALID JSON ONLY (no markdown fences), exactly this shape:
{
  "summary": "<2-4 sentences, referencing the actual numbers>",
  "priorityTopics": ["<topic from the digest>"],
  "weakTopicRelationships": [ { "topic": "<topic>", "relatedTopic": "<topic>", "explanation": "<one or two sentences>" } ],
  "studyPlan": [ { "topic": "<topic>", "activity": "<concrete activity>", "minutes": <number> } ],
  "encouragement": "<one specific sentence>"
}`;

// --- gating --------------------------------------------------------------------

interface VerificationRecord { ok: boolean; model: string; verifiedAt: string; latencyMs?: number }

export function verificationFilePath(): string {
  return process.env.GEMINI_VERIFICATION_FILE || path.join(__dirname, '../../.runtime/gemini-verification.json');
}

export function readVerification(): VerificationRecord | null {
  try {
    return JSON.parse(fs.readFileSync(verificationFilePath(), 'utf8')) as VerificationRecord;
  } catch {
    return null;
  }
}

export type AdvisorGate = { ready: true } | { ready: false; reason: 'flag_off' | 'not_configured' | 'unverified' };

export function advisorGate(): AdvisorGate {
  if (process.env.GEMINI_ADVISOR_ENABLED !== 'true') return { ready: false, reason: 'flag_off' };
  if (!isGeminiConfigured()) return { ready: false, reason: 'not_configured' };
  const rec = readVerification();
  if (!rec || !rec.ok || rec.model !== geminiConfig().model) return { ready: false, reason: 'unverified' };
  return { ready: true };
}

// --- digest ----------------------------------------------------------------------

export interface AdvisorDigest {
  course: string;
  activityThisWeekMinutes: number;
  topics: {
    topic: string;
    mastery: number | null;
    status: string;
    practiceAccuracy: number | null;
    activityMinutes: number | null;
    followUpImprovement: number | null;
    prerequisite: string | null;
  }[];
  officialLearningPath: string[];
}

export async function buildAdvisorDigest(userId: string, courseId: string): Promise<AdvisorDigest | null> {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return null;

  const [topics, masteryRows, followUps, attempts, week, activePath] = await Promise.all([
    prisma.topic.findMany({ where: { courseId }, include: { prerequisite: { select: { name: true } } } }),
    prisma.topicMastery.findMany({ where: { userId, courseId } }),
    prisma.followUpAttempt.findMany({ where: { userId, courseId }, orderBy: { completedAt: 'desc' } }),
    prisma.practiceQuestionAttempt.findMany({ where: { userId, topic: { courseId } }, select: { topicId: true, isCorrect: true } }),
    getActivitySummary(userId, { courseId, range: 'week' }),
    prisma.learningPath.findFirst({
      where: { userId, courseId, status: 'active' },
      include: { items: { include: { topic: { select: { name: true } } }, orderBy: { sequenceOrder: 'asc' } } },
    }),
  ]);

  const masteryByTopic = new Map(masteryRows.map((m) => [m.topicId, m]));
  const latestFollowUp = new Map<string, (typeof followUps)[number]>();
  for (const f of followUps) if (!latestFollowUp.has(f.topicId)) latestFollowUp.set(f.topicId, f);
  const accByTopic = new Map<string, { correct: number; total: number }>();
  for (const a of attempts) {
    const e = accByTopic.get(a.topicId) ?? { correct: 0, total: 0 };
    e.total++; if (a.isCorrect) e.correct++;
    accByTopic.set(a.topicId, e);
  }

  const rows = await Promise.all(topics.map(async (t) => {
    const m = masteryByTopic.get(t.id);
    const acc = accByTopic.get(t.id);
    const fu = latestFollowUp.get(t.id);
    const act = m || acc ? await getActivitySummary(userId, { courseId, topicId: t.id }) : { totalSeconds: 0 };
    return {
      topic: t.name,
      mastery: m ? Math.round(m.masteryPercentage * 10) / 10 : null,
      status: m?.status ?? 'Not Started',
      practiceAccuracy: acc && acc.total > 0 ? Math.round((acc.correct / acc.total) * 100) : null,
      activityMinutes: act.totalSeconds > 0 ? Math.round(act.totalSeconds / 60) : null,
      followUpImprovement: fu?.previousMastery != null ? Math.round((fu.newMastery - fu.previousMastery) * 10) / 10 : null,
      prerequisite: t.prerequisite?.name ?? null,
    };
  }));

  return {
    course: course.code,
    activityThisWeekMinutes: Math.round(week.totalSeconds / 60),
    // Only topics the student has actually touched - untouched ones add noise and tempt invention.
    topics: rows.filter((r) => r.mastery !== null || r.activityMinutes !== null || r.practiceAccuracy !== null),
    officialLearningPath: activePath ? activePath.items.map((i) => i.topic.name) : [],
  };
}

export function digestHash(d: AdvisorDigest): string {
  return crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex').slice(0, 16);
}

// --- output validation -----------------------------------------------------------

export interface AdvisorReport {
  summary: string;
  priorityTopics: string[];
  weakTopicRelationships: { topic: string; relatedTopic: string; explanation: string }[];
  studyPlan: { topic: string; activity: string; minutes: number }[];
  encouragement: string;
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(URL_RE, '[link removed]').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Returns a sanitised report, or null if the model output is unusable. Only digest topics may appear. */
export function validateAdvisorReport(raw: unknown, allowedTopics: Set<string>): AdvisorReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const summary = clean(r.summary, 700);
  if (!summary) return null;
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

  const priorityTopics = arr(r.priorityTopics).filter((t): t is string => typeof t === 'string' && allowedTopics.has(t)).slice(0, 8);
  const weakTopicRelationships = arr(r.weakTopicRelationships)
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x?.topic === 'string' && typeof x?.relatedTopic === 'string' && allowedTopics.has(x.topic as string) && allowedTopics.has(x.relatedTopic as string))
    .map((x) => ({ topic: x.topic as string, relatedTopic: x.relatedTopic as string, explanation: clean(x.explanation, 400) }))
    .filter((x) => x.explanation)
    .slice(0, 8);
  const studyPlan = arr(r.studyPlan)
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x?.topic === 'string' && allowedTopics.has(x.topic as string) && clean(x.activity, 300))
    .map((x) => ({ topic: x.topic as string, activity: clean(x.activity, 300), minutes: Math.max(5, Math.min(180, Math.round(Number(x.minutes) || 15))) }))
    .slice(0, 10);

  return { summary, priorityTopics, weakTopicRelationships, studyPlan, encouragement: clean(r.encouragement, 300) };
}

function parseJson(text: string): unknown {
  return JSON.parse(text.trim().replace(/^```(?:json)?/, '').replace(/```$/, '').trim());
}

// --- orchestration ---------------------------------------------------------------

export type AdvisorOutcome =
  | { kind: 'disabled'; reason: 'flag_off' | 'not_configured' | 'unverified' }
  | { kind: 'not_found' }
  | { kind: 'insufficient_data' }
  | { kind: 'rate_capped'; limit: number }
  | { kind: 'unavailable' }
  | { kind: 'ok'; provider: 'gemini' | 'groq'; fallback: boolean; notice?: string; report: AdvisorReport; cached: boolean; generatedAt: string; interactionId: string };

const CACHE_WINDOW_MS = 30 * 60 * 1000;
const HOURLY_CAP = Number(process.env.ADVISOR_MAX_PER_HOUR) || 3;
export const FALLBACK_NOTICE = 'Our AI Learning Advisor (Gemini) is temporarily unavailable, so this advice was generated by our backup assistant (Groq) instead.';

export async function getAdvisorReport(opts: { userId: string; courseId: string; refresh?: boolean; requestId?: string }): Promise<AdvisorOutcome> {
  const gate = advisorGate();
  if (!gate.ready) return { kind: 'disabled', reason: gate.reason };

  const digest = await buildAdvisorDigest(opts.userId, opts.courseId);
  if (!digest) return { kind: 'not_found' };
  if (digest.topics.length === 0) return { kind: 'insufficient_data' };

  const hash = digestHash(digest);
  const marker = `digest:${hash}`;

  // Cache: same data within 30 minutes -> same advice, no provider call.
  if (!opts.refresh) {
    const cached = await prisma.aIInteraction.findFirst({
      where: { userId: opts.userId, courseId: opts.courseId, interactionType: 'advisor', userMessage: marker, createdAt: { gte: new Date(Date.now() - CACHE_WINDOW_MS) } },
      orderBy: { createdAt: 'desc' },
    });
    if (cached) {
      const stored = JSON.parse(cached.aiResponse) as { provider: 'gemini' | 'groq'; fallback: boolean; report: AdvisorReport };
      return { kind: 'ok', provider: stored.provider, fallback: stored.fallback, notice: stored.fallback ? FALLBACK_NOTICE : undefined, report: stored.report, cached: true, generatedAt: cached.createdAt.toISOString(), interactionId: cached.id };
    }
  }

  const recent = await prisma.aIInteraction.count({
    where: { userId: opts.userId, interactionType: 'advisor', createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= HOURLY_CAP) return { kind: 'rate_capped', limit: HOURLY_CAP };

  const allowed = new Set<string>(digest.topics.map((t) => t.topic));
  for (const t of digest.topics) if (t.prerequisite) allowed.add(t.prerequisite);
  for (const p of digest.officialLearningPath) allowed.add(p);
  const user = JSON.stringify(digest, null, 2);

  let provider: 'gemini' | 'groq' = 'gemini';
  let report: AdvisorReport | null = null;

  try {
    const g = await callGemini({ system: ADVISOR_SYSTEM_PROMPT, user, maxTokens: 2500, json: true, requestId: opts.requestId });
    if (g.truncated) throw new AiCallError('truncated_json', 'Advisor response was cut off by the output limit');
    report = validateAdvisorReport(parseJson(g.text), allowed);
    if (!report) throw new AiCallError('bad_response', 'Advisor response failed validation');
  } catch (geminiErr) {
    const kind = geminiErr instanceof AiCallError ? geminiErr.kind : 'bad_response';
    logEvent('warn', 'advisor.gemini_failed', { requestId: opts.requestId, kind });

    if (process.env.ADVISOR_GROQ_FALLBACK === 'false') return { kind: 'unavailable' };
    // Approved fallback: Groq answers THIS advisor request only, and the response is labeled.
    logEvent('warn', 'advisor.fallback_to_groq', { requestId: opts.requestId, reason: kind });
    try {
      const res = await callLlm({ task: 'advisor_fallback', system: ADVISOR_SYSTEM_PROMPT, user, maxTokens: TOKEN_BUDGETS.advisorFallback, jsonMode: true, requestId: opts.requestId });
      if (res.truncated) throw new AiCallError('truncated_json', 'Fallback advisor response was cut off');
      report = validateAdvisorReport(parseJson(res.text), allowed);
      if (!report) throw new AiCallError('bad_response', 'Fallback advisor response failed validation');
      provider = 'groq';
    } catch (groqErr) {
      logEvent('error', 'advisor.both_failed', { requestId: opts.requestId, geminiKind: kind, groqKind: groqErr instanceof AiCallError ? groqErr.kind : 'bad_response' });
      return { kind: 'unavailable' };
    }
  }

  const fallback = provider === 'groq';
  const row = await prisma.aIInteraction.create({
    data: { userId: opts.userId, courseId: opts.courseId, interactionType: 'advisor', userMessage: marker, aiResponse: JSON.stringify({ provider, fallback, report }) },
  });
  return { kind: 'ok', provider, fallback, notice: fallback ? FALLBACK_NOTICE : undefined, report, cached: false, generatedAt: row.createdAt.toISOString(), interactionId: row.id };
}
