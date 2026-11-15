/**
 * ADAPTIVE LEARNING INTELLIGENCE (Gemini) - the "AI Learning Advisor".
 *
 * Responsibilities (project architecture):
 *   Gemini = Adaptive Learning Intelligence: interprets the student's REAL recorded learning evidence and recommends what to do next.
 *   Groq   = AI Learning Assistant (the chat tutor, llm.service chat()); it is NOT the source of adaptive recommendations by default.
 *
 * ROLE: read-only advice. This module reads the student's stored progress and writes ONE kind of record - an AIInteraction row of type
 * 'advisor' (existing table, JSON text). It has no code path to mastery, assessment scores, unlocks, prerequisites or the learning path;
 * those stay owned by the adaptive engine.
 *
 * GROUNDING (no invented data):
 *  - The evidence digest is built ONLY from stored records: TopicMastery, Easy/Medium/Hard AssessmentAttempt, Topic Final Test
 *    ExamAttempt (official, not developer tests), practice answers, StudyGuard LearningActivity time, MaterialCompletion, FollowUpAttempt,
 *    the active LearningPath and the course's active LearningMaterial list.
 *  - Weak topics and a rule-based next step are computed HERE, deterministically, from that evidence (insights). The model interprets
 *    them; it cannot add a topic, score, time or material: anything not in the digest is dropped by validateAdvisorReport().
 *  - Materials are offered to the model as short refs (M1, M2, ...) without URLs; the server maps a valid ref back to the real material.
 *  - Providers receive no name, email, student id, user id or free text.
 *
 * SAFETY / COST:
 *  - Disabled until GEMINI_ADVISOR_ENABLED=true AND the CURRENT GEMINI_MODEL has a successful verification record (scripts/verifyGemini.ts).
 *    The deterministic insights are returned even when the AI part is disabled, so the student still sees their real priorities.
 *  - Cache by evidence fingerprint: unchanged evidence -> the stored recommendation is reused (no provider call), also on "refresh" within
 *    30 minutes. New assessment/practice/study activity changes the fingerprint (study time is bucketed to 5 minutes so a running timer
 *    alone does not trigger new calls). At most ADVISOR_MAX_PER_HOUR new reports per student per hour.
 *  - Groq may answer an advisor request ONLY when ADVISOR_GROQ_FALLBACK=true (explicit opt-in), and the response says so. If the AI part
 *    fails, the caller gets a friendly "unavailable" plus the deterministic insights.
 */

import crypto from 'crypto';
import { prisma } from '../prisma';
import { getActivitySummary } from './activity.service';
import { AiCallError } from './aiReliability';
import { ASSESSMENT_CONFIG } from './assessment.service';
import { MASTERY_THRESHOLDS } from './mastery.service';
import { callGemini, geminiAdaptiveGate, geminiVerificationFilePath, readGeminiVerification } from './geminiClient';
import { TOKEN_BUDGETS, adaptiveProvider, callLlm } from './llm.service';
import { logEvent } from '../utils/logger';

export const ADVISOR_SYSTEM_PROMPT = `You are the Adaptive Learning Intelligence of a university learning app. You analyse a student's REAL recorded learning evidence and recommend what to do next.

You receive a JSON digest. It is the complete and only truth about the student:
- topics: mastery percentage and status, Easy/Medium/Hard assessment results (best percentage and attempts; pass marks given), Topic Final Test results, practice accuracy and number of practice answers, StudyGuard study minutes, materials completed, follow-up improvement, and each topic's prerequisite.
- weakTopics: weak topics ALREADY identified by the app from these results, with the reasons. Do not add or remove weak topics.
- ruleBasedNextStep: the app's own suggested next step. You may agree or choose a different step, but explain why using the evidence.
- materials: the ONLY learning materials you may recommend, each with a ref (M1, M2, ...), its topic, type and whether the student completed it.
- officialLearningPath: the order decided by the app's adaptive engine.
- previousRecommendation (optional): what was recommended last time. Do not repeat it unchanged unless the evidence shows it still has not been done; if you repeat it, say why.

STRICT RULES:
- Use only topic names, numbers and material refs present in the digest. Never invent a score, duration, topic, activity, material, book, video, website or URL.
- Never claim the student completed, watched or passed something unless the digest records it. If a value is null, say there is not enough data.
- You do NOT decide scores, mastery, unlocks or the learning path. Do not reorder officialLearningPath or claim anything is unlocked/locked. Advice only.
- nextStep.action must be one of: "revise" (study materials again), "practise" (practice questions), "attempt_assessment" (the next Easy/Medium/Hard level or the Topic Final Test), "study_new" (start a new topic of the path).
- Keep every field short, specific and encouraging. No predictions of grades or CGPA.

Return VALID JSON ONLY (no markdown fences), exactly this shape:
{
  "summary": "<2-4 sentences, referencing the actual numbers>",
  "nextStep": { "topic": "<topic from the digest>", "action": "<revise|practise|attempt_assessment|study_new>", "reason": "<one or two sentences grounded in the evidence>" },
  "priorityTopics": ["<topic from weakTopics or the digest>"],
  "recommendedMaterials": [ { "ref": "<M-ref from materials>", "why": "<one sentence>" } ],
  "nextGoal": "<one realistic, measurable goal for the next study session, e.g. reach 80% in the Easy assessment of X>",
  "weakTopicRelationships": [ { "topic": "<topic>", "relatedTopic": "<topic>", "explanation": "<one or two sentences>" } ],
  "studyPlan": [ { "topic": "<topic>", "activity": "<concrete activity>", "minutes": <number> } ],
  "encouragement": "<one specific sentence>"
}`;

// --- gating --------------------------------------------------------------------

// The verification record helpers live in geminiClient.ts (shared with the optional Groq->Gemini fallback); same file, same rules.
export const verificationFilePath = geminiVerificationFilePath;
export const readVerification = readGeminiVerification;

export type AdvisorGate = { ready: true } | { ready: false; reason: 'flag_off' | 'not_configured' | 'unverified' };
/** Groq as adaptive provider (ADAPTIVE_PROVIDER=groq) needs only the existing Groq configuration; Gemini needs flag + key + verified model. */
export function advisorGate(): AdvisorGate {
  if (adaptiveProvider() === 'groq') return (process.env.LLM_PROVIDER || 'xai').toLowerCase() !== 'anthropic' && process.env.XAI_API_KEY ? { ready: true } : { ready: false, reason: 'not_configured' };
  return geminiAdaptiveGate();
}

// --- evidence digest ---------------------------------------------------------------

type LevelResult = { bestPercentage: number; attempts: number; passMark: number | null } | null;
export interface TopicEvidence {
  topic: string;
  mastery: number | null;
  status: string;
  assessments: { EASY: LevelResult; MEDIUM: LevelResult; HARD: LevelResult };
  finalTest: { attempts: number; bestPercentage: number | null; passed: boolean } | null;
  practiceAccuracy: number | null;
  practiceAnswers: number;
  activityMinutes: number | null;
  materialsCompleted: number;
  materialsAvailable: number;
  followUpImprovement: number | null;
  prerequisite: string | null;
}
export interface DigestMaterial { ref: string; topic: string; title: string; type: string; difficulty: string; durationMinutes: number | null; completed: boolean }
export interface WeakTopic { topic: string; mastery: number | null; reasons: string[] }
export type NextAction = 'revise' | 'practise' | 'attempt_assessment' | 'study_new';
export interface RuleStep { topic: string; action: NextAction; reason: string }
export interface AdvisorDigest {
  course: string;
  activityThisWeekMinutes: number;
  topics: TopicEvidence[];
  weakTopics: WeakTopic[];
  ruleBasedNextStep: RuleStep | null;
  materials: DigestMaterial[];
  officialLearningPath: string[];
  evidence: { assessmentsCompleted: number; finalTestsTaken: number; practiceAnswers: number; studyMinutes: number; materialsCompleted: number };
  previousRecommendation?: { topic: string; action: string; generatedAt: string } | null;
}

const PASS_MARK: Record<'EASY' | 'MEDIUM' | 'HARD', number | null> = { EASY: ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD, MEDIUM: ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD, HARD: null };
const FINAL_PASS = 80;
const bucket5 = (minutes: number) => Math.round(minutes / 5) * 5;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Weak topics from recorded results only (deterministic, explainable). */
export function identifyWeakTopics(topics: TopicEvidence[]): WeakTopic[] {
  const out: WeakTopic[] = [];
  for (const t of topics) {
    const reasons: string[] = [];
    if (t.mastery !== null && t.mastery < MASTERY_THRESHOLDS.DEVELOPING) reasons.push(`mastery ${t.mastery}% (${t.status})`);
    for (const lvl of ['EASY', 'MEDIUM'] as const) { const a = t.assessments[lvl]; if (a && a.passMark !== null && a.bestPercentage < a.passMark) reasons.push(`${lvl} assessment best ${a.bestPercentage}% (pass mark ${a.passMark}%)`); }
    if (t.finalTest && !t.finalTest.passed) reasons.push(`Topic Final Test not passed yet (best ${t.finalTest.bestPercentage ?? 0}%)`);
    if (t.practiceAccuracy !== null && t.practiceAnswers >= 5 && t.practiceAccuracy < 50) reasons.push(`practice accuracy ${t.practiceAccuracy}% over ${t.practiceAnswers} answers`);
    if (reasons.length) out.push({ topic: t.topic, mastery: t.mastery, reasons });
  }
  return out.sort((a, b) => (a.mastery ?? 101) - (b.mastery ?? 101) || b.reasons.length - a.reasons.length);
}

/** A rule-based next step from the evidence (shown even without AI; the model may refine it). */
export function ruleBasedNextStep(topics: TopicEvidence[], weak: WeakTopic[], path: string[]): RuleStep | null {
  const byName = new Map(topics.map((t) => [t.topic, t]));
  const order = [...weak.map((w) => w.topic), ...path.filter((p) => !weak.some((w) => w.topic === p))];
  for (const name of order) {
    const t = byName.get(name); if (!t) continue;
    const e = t.assessments.EASY, m = t.assessments.MEDIUM, h = t.assessments.HARD;
    if (t.materialsAvailable > 0 && t.materialsCompleted === 0 && (t.mastery === null || t.mastery < MASTERY_THRESHOLDS.DEVELOPING) && (t.activityMinutes ?? 0) < 15) return { topic: name, action: 'revise', reason: `No materials completed for ${name} yet${t.mastery !== null ? ` and mastery is ${t.mastery}%` : ''}.` };
    if (!e) return { topic: name, action: 'attempt_assessment', reason: `The Easy assessment of ${name} has not been attempted yet.` };
    if (e.passMark !== null && e.bestPercentage < e.passMark) return { topic: name, action: t.practiceAnswers < 10 ? 'practise' : 'revise', reason: `Easy best is ${e.bestPercentage}% (pass mark ${e.passMark}%).` };
    if (!m) return { topic: name, action: 'attempt_assessment', reason: `Easy is passed (${e.bestPercentage}%); the Medium assessment is next.` };
    if (m.passMark !== null && m.bestPercentage < m.passMark) return { topic: name, action: 'practise', reason: `Medium best is ${m.bestPercentage}% (pass mark ${m.passMark}%).` };
    if (!h) return { topic: name, action: 'attempt_assessment', reason: `Medium is passed (${m.bestPercentage}%); the Hard assessment is next.` };
    if (!t.finalTest || !t.finalTest.passed) return { topic: name, action: 'attempt_assessment', reason: t.finalTest ? `The Topic Final Test is not passed yet (best ${t.finalTest.bestPercentage ?? 0}%).` : `Easy, Medium and Hard are done; the Topic Final Test is next.` };
  }
  const fresh = path.find((p) => { const t = byName.get(p); return t && t.mastery === null && !t.assessments.EASY; });
  return fresh ? { topic: fresh, action: 'study_new', reason: `${fresh} is the next topic of your learning path and has not been started.` } : null;
}

export async function buildAdvisorDigest(userId: string, courseId: string): Promise<AdvisorDigest | null> {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return null;

  const [topics, masteryRows, followUps, practice, week, activePath, assessments, finals, materials, completions] = await Promise.all([
    // Every list below has a TOTAL order (ties broken by id). The digest is hashed to decide whether the evidence is unchanged, and Postgres does not
    // guarantee row order, so an unordered or tied query could give the same evidence a different hash and cause a needless second provider call.
    prisma.topic.findMany({ where: { courseId }, include: { prerequisite: { select: { name: true } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
    prisma.topicMastery.findMany({ where: { userId, courseId }, orderBy: [{ topicId: 'asc' }, { id: 'asc' }] }),
    prisma.followUpAttempt.findMany({ where: { userId, courseId }, orderBy: [{ completedAt: 'desc' }, { id: 'desc' }] }),
    prisma.practiceQuestionAttempt.findMany({ where: { userId, topic: { courseId } }, select: { topicId: true, isCorrect: true } }),
    getActivitySummary(userId, { courseId, range: 'week' }),
    prisma.learningPath.findFirst({ where: { userId, courseId, status: 'active' }, include: { items: { include: { topic: { select: { name: true } } }, orderBy: { sequenceOrder: 'asc' } } } }),
    prisma.assessmentAttempt.findMany({ where: { userId, courseId, status: 'completed' }, select: { topicId: true, difficulty: true, percentage: true } }),
    prisma.examAttempt.findMany({ where: { userId, isDevTest: false, topic: { courseId }, status: 'completed' }, select: { topicId: true, percentage: true, passed: true } }),
    prisma.learningMaterial.findMany({ where: { courseId, isActive: true }, orderBy: [{ topicId: 'asc' }, { sortOrder: 'asc' }, { title: 'asc' }, { id: 'asc' }], select: { id: true, topicId: true, title: true, type: true, difficulty: true, durationMinutes: true } }),
    prisma.materialCompletion.findMany({ where: { userId, material: { courseId } }, select: { materialId: true } }),
  ]);

  const masteryByTopic = new Map(masteryRows.map((m) => [m.topicId, m]));
  const latestFollowUp = new Map<string, (typeof followUps)[number]>();
  for (const f of followUps) if (!latestFollowUp.has(f.topicId)) latestFollowUp.set(f.topicId, f);
  const acc = new Map<string, { correct: number; total: number }>();
  for (const a of practice) { const e = acc.get(a.topicId) ?? { correct: 0, total: 0 }; e.total++; if (a.isCorrect) e.correct++; acc.set(a.topicId, e); }
  const done = new Set(completions.map((c) => c.materialId));
  const level = (topicId: string, d: 'EASY' | 'MEDIUM' | 'HARD'): LevelResult => {
    const rows = assessments.filter((a) => a.topicId === topicId && a.difficulty === d && typeof a.percentage === 'number');
    return rows.length ? { bestPercentage: r1(Math.max(...rows.map((r) => r.percentage as number))), attempts: rows.length, passMark: PASS_MARK[d] } : null;
  };

  const evidenceRows: TopicEvidence[] = await Promise.all(topics.map(async (t) => {
    const m = masteryByTopic.get(t.id); const a = acc.get(t.id); const fu = latestFollowUp.get(t.id);
    const fin = finals.filter((f) => f.topicId === t.id);
    const mats = materials.filter((x) => x.topicId === t.id);
    const touched = !!(m || a || fin.length || assessments.some((x) => x.topicId === t.id) || mats.some((x) => done.has(x.id)));
    const act = touched ? await getActivitySummary(userId, { courseId, topicId: t.id }) : { totalSeconds: 0 };
    return {
      topic: t.name,
      mastery: m ? r1(m.masteryPercentage) : null,
      status: m?.status ?? 'Not Started',
      assessments: { EASY: level(t.id, 'EASY'), MEDIUM: level(t.id, 'MEDIUM'), HARD: level(t.id, 'HARD') },
      finalTest: fin.length ? { attempts: fin.length, bestPercentage: fin.some((f) => typeof f.percentage === 'number') ? r1(Math.max(...fin.map((f) => f.percentage ?? 0))) : null, passed: fin.some((f) => f.passed === true || (f.percentage ?? 0) >= FINAL_PASS && f.passed !== false) } : null,
      practiceAccuracy: a && a.total > 0 ? Math.round((a.correct / a.total) * 100) : null,
      practiceAnswers: a?.total ?? 0,
      activityMinutes: act.totalSeconds > 0 ? bucket5(act.totalSeconds / 60) : null,
      materialsCompleted: mats.filter((x) => done.has(x.id)).length,
      materialsAvailable: mats.length,
      followUpImprovement: fu?.previousMastery != null ? r1(fu.newMastery - fu.previousMastery) : null,
      prerequisite: t.prerequisite?.name ?? null,
    };
  }));

  const officialLearningPath = activePath ? activePath.items.map((i) => i.topic.name) : [];
  const weakTopics = identifyWeakTopics(evidenceRows);
  const next = ruleBasedNextStep(evidenceRows, weakTopics, officialLearningPath.length ? officialLearningPath : evidenceRows.map((t) => t.topic));
  // Materials offered to the model: weak topics, the next-step topic and the path head; at most 4 per topic, 24 in total. No URLs.
  const focus = new Set([...weakTopics.map((w) => w.topic), ...(next ? [next.topic] : []), ...officialLearningPath.slice(0, 2)]);
  const nameById = new Map(topics.map((t) => [t.id, t.name]));
  const perTopic = new Map<string, number>(); const offered: DigestMaterial[] = [];
  for (const mat of materials) {
    const tn = nameById.get(mat.topicId) as string; if (!focus.has(tn)) continue;
    const n = perTopic.get(tn) ?? 0; if (n >= 4 || offered.length >= 24) continue; perTopic.set(tn, n + 1);
    offered.push({ ref: `M${offered.length + 1}`, topic: tn, title: mat.title.slice(0, 120), type: mat.type, difficulty: mat.difficulty, durationMinutes: mat.durationMinutes ?? null, completed: done.has(mat.id) });
    (offered[offered.length - 1] as any)._id = mat.id;   // stripped before it is sent anywhere (see providerDigest)
  }
  // Only topics with evidence, plus the topics of the path / next step (names only otherwise add noise and tempt invention).
  const keep = new Set([...officialLearningPath, ...(next ? [next.topic] : [])]);
  const topicsOut = evidenceRows.filter((r) => r.mastery !== null || r.activityMinutes !== null || r.practiceAccuracy !== null || r.assessments.EASY || r.finalTest || r.materialsCompleted > 0 || keep.has(r.topic));
  return {
    course: course.code,
    activityThisWeekMinutes: bucket5(week.totalSeconds / 60),
    topics: topicsOut,
    weakTopics,
    ruleBasedNextStep: next,
    materials: offered,
    officialLearningPath,
    evidence: {
      assessmentsCompleted: assessments.length,
      finalTestsTaken: finals.length,
      practiceAnswers: practice.length,
      studyMinutes: bucket5(evidenceRows.reduce((s, t) => s + (t.activityMinutes ?? 0), 0)),
      materialsCompleted: completions.length,
    },
  };
}

/** The exact object sent to a provider: no internal ids. */
export function providerDigest(d: AdvisorDigest): AdvisorDigest {
  return { ...d, materials: d.materials.map(({ ref, topic, title, type, difficulty, durationMinutes, completed }) => ({ ref, topic, title, type, difficulty, durationMinutes, completed })) };
}
/** Fingerprint of the EVIDENCE (the previous recommendation is excluded so it never invalidates the cache by itself). */
export function digestHash(d: AdvisorDigest): string {
  const { previousRecommendation: _p, ...rest } = providerDigest(d);
  return crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 16);
}
/** Enough real evidence for a reliable recommendation? */
export function hasEnoughEvidence(d: AdvisorDigest): boolean {
  return d.evidence.assessmentsCompleted > 0 || d.evidence.practiceAnswers >= 5 || d.topics.some((t) => t.mastery !== null);
}
export const INSUFFICIENT_MESSAGE = 'Not enough learning activity yet for reliable recommendations. Take the course diagnostic or the Easy assessment of at least one topic, or answer at least 5 practice questions in this course, then come back. (Study time alone is not enough to judge your understanding.)';

/** Deterministic, student-facing insights (no AI): always available. */
export interface AdaptiveInsights { dataSufficient: boolean; message?: string; weakTopics: WeakTopic[]; suggestedNext: RuleStep | null; evidence: AdvisorDigest['evidence'] }
export function insightsOf(d: AdvisorDigest): AdaptiveInsights {
  const ok = hasEnoughEvidence(d);
  return { dataSufficient: ok, ...(ok ? {} : { message: INSUFFICIENT_MESSAGE }), weakTopics: d.weakTopics.slice(0, 6), suggestedNext: ok ? d.ruleBasedNextStep : null, evidence: d.evidence };
}

// --- output validation -----------------------------------------------------------

export interface RecommendedMaterial { materialId: string; ref: string; title: string; topic: string; type: string; why: string; completed: boolean }
export interface AdvisorReport {
  summary: string;
  nextStep: { topic: string; action: NextAction; reason: string } | null;
  priorityTopics: string[];
  recommendedMaterials: RecommendedMaterial[];
  nextGoal: string;
  weakTopicRelationships: { topic: string; relatedTopic: string; explanation: string }[];
  studyPlan: { topic: string; activity: string; minutes: number }[];
  encouragement: string;
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(URL_RE, '[link removed]').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const ACTIONS = new Set<NextAction>(['revise', 'practise', 'attempt_assessment', 'study_new']);

/** Returns a sanitised report, or null if the model output is unusable. Only digest topics and digest material refs may appear. */
export function validateAdvisorReport(raw: unknown, allowedTopics: Set<string>, materials: DigestMaterial[] = []): AdvisorReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const summary = clean(r.summary, 700);
  if (!summary) return null;
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const ns = r.nextStep as Record<string, unknown> | undefined;
  const nextStep = ns && typeof ns.topic === 'string' && allowedTopics.has(ns.topic) && ACTIONS.has(ns.action as NextAction) && clean(ns.reason, 400)
    ? { topic: ns.topic, action: ns.action as NextAction, reason: clean(ns.reason, 400) } : null;
  const priorityTopics = arr(r.priorityTopics).filter((t): t is string => typeof t === 'string' && allowedTopics.has(t)).slice(0, 8);
  const byRef = new Map(materials.map((m) => [m.ref, m]));
  const seen = new Set<string>();
  const recommendedMaterials = arr(r.recommendedMaterials)
    .map((x) => x as Record<string, unknown>)
    .filter((x) => typeof x?.ref === 'string' && byRef.has(x.ref) && !seen.has(x.ref as string) && seen.add(x.ref as string))
    .map((x) => { const m = byRef.get(x.ref as string) as DigestMaterial & { _id?: string }; return { materialId: m._id ?? '', ref: m.ref, title: m.title, topic: m.topic, type: m.type, completed: m.completed, why: clean(x.why, 300) }; })
    .filter((x) => x.materialId)
    .slice(0, 5);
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
  return { summary, nextStep, priorityTopics, recommendedMaterials, nextGoal: clean(r.nextGoal, 300), weakTopicRelationships, studyPlan, encouragement: clean(r.encouragement, 300) };
}

function parseJson(text: string): unknown {
  return JSON.parse(text.trim().replace(/^```(?:json)?/, '').replace(/```$/, '').trim());
}

// --- orchestration ---------------------------------------------------------------

export type AdvisorOutcome =
  | { kind: 'disabled'; reason: 'flag_off' | 'not_configured' | 'unverified'; insights?: AdaptiveInsights }
  | { kind: 'not_found' }
  | { kind: 'insufficient_data'; insights: AdaptiveInsights }
  | { kind: 'rate_capped'; limit: number; insights: AdaptiveInsights }
  | { kind: 'unavailable'; insights: AdaptiveInsights }
  | { kind: 'not_generated'; insights: AdaptiveInsights }
  | { kind: 'ok'; provider: 'gemini' | 'groq'; fallback: boolean; notice?: string; report: AdvisorReport; cached: boolean; unchanged?: boolean; generatedAt: string; interactionId: string; insights: AdaptiveInsights };

const REFRESH_COOLDOWN_MS = 30 * 60 * 1000;          // same evidence: even "refresh" reuses a report this recent
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;    // same evidence: reuse a stored report for up to 7 days
const HOURLY_CAP = Number(process.env.ADVISOR_MAX_PER_HOUR) || 3;
export const FALLBACK_NOTICE = 'Our Adaptive Learning Intelligence (Gemini) is temporarily unavailable, so this advice was generated by our backup assistant (Groq) instead.';

type Stored = { provider: 'gemini' | 'groq'; fallback: boolean; report: AdvisorReport };
const parseStored = (s: string): Stored | null => { try { const x = JSON.parse(s) as Stored; return x && x.report ? x : null; } catch { return null; } };
/** Older stored reports (before nextStep/materials existed) get the new fields as empty values. */
const normalise = (rep: Partial<AdvisorReport>): AdvisorReport => ({ summary: rep.summary ?? '', nextStep: rep.nextStep ?? null, recommendedMaterials: rep.recommendedMaterials ?? [], nextGoal: rep.nextGoal ?? '', priorityTopics: rep.priorityTopics ?? [], weakTopicRelationships: rep.weakTopicRelationships ?? [], studyPlan: rep.studyPlan ?? [], encouragement: rep.encouragement ?? '' });

export async function getAdvisorReport(opts: { userId: string; courseId: string; refresh?: boolean; cacheOnly?: boolean; requestId?: string }): Promise<AdvisorOutcome> {
  const gate = advisorGate();
  // The student only ever sees their OWN evidence: userId comes from the verified session, never from the request body.
  const digest = await buildAdvisorDigest(opts.userId, opts.courseId);
  if (!digest) return { kind: 'not_found' };
  const insights = insightsOf(digest);
  if (!gate.ready) return { kind: 'disabled', reason: gate.reason, insights };
  if (!insights.dataSufficient) return { kind: 'insufficient_data', insights };

  const hash = digestHash(digest);
  const marker = `digest:${hash}`;
  const sameEvidence = await prisma.aIInteraction.findFirst({
    where: { userId: opts.userId, courseId: opts.courseId, interactionType: 'advisor', userMessage: marker, createdAt: { gte: new Date(Date.now() - CACHE_MAX_AGE_MS) } },
    orderBy: { createdAt: 'desc' },
  });
  const sameStored = sameEvidence ? parseStored(sameEvidence.aiResponse) : null;
  // Unchanged evidence -> the stored recommendation (no provider call). A refresh only regenerates once the cooldown has passed.
  if (sameEvidence && sameStored && (!opts.refresh || Date.now() - sameEvidence.createdAt.getTime() < REFRESH_COOLDOWN_MS)) {
    return { kind: 'ok', provider: sameStored.provider, fallback: sameStored.fallback, notice: sameStored.fallback ? FALLBACK_NOTICE : undefined, report: normalise(sameStored.report), cached: true, unchanged: !!opts.refresh, generatedAt: sameEvidence.createdAt.toISOString(), interactionId: sameEvidence.id, insights };
  }

  // Opening a page must never spend AI capacity: with cacheOnly the stored report is returned when there is one, otherwise only the free,
  // result-based insights come back and the student chooses to generate the AI recommendation.
  if (opts.cacheOnly) return { kind: 'not_generated', insights };

  const recent = await prisma.aIInteraction.count({ where: { userId: opts.userId, interactionType: 'advisor', createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } } });
  if (recent >= HOURLY_CAP) return { kind: 'rate_capped', limit: HOURLY_CAP, insights };

  // Tell the model what it said last time (for this course) so it does not repeat itself without a reason.
  const last = await prisma.aIInteraction.findFirst({ where: { userId: opts.userId, courseId: opts.courseId, interactionType: 'advisor' }, orderBy: { createdAt: 'desc' } });
  const lastStored = last ? parseStored(last.aiResponse) : null;
  const forModel: AdvisorDigest = { ...providerDigest(digest), previousRecommendation: lastStored?.report?.nextStep ? { topic: lastStored.report.nextStep.topic, action: lastStored.report.nextStep.action, generatedAt: last!.createdAt.toISOString() } : null };

  const allowed = new Set<string>(digest.topics.map((t) => t.topic));
  for (const t of digest.topics) if (t.prerequisite) allowed.add(t.prerequisite);
  for (const p of digest.officialLearningPath) allowed.add(p);
  for (const w of digest.weakTopics) allowed.add(w.topic);
  const user = JSON.stringify(forModel, null, 2);

  let provider: 'gemini' | 'groq' = 'gemini';
  let report: AdvisorReport | null = null;
  if (adaptiveProvider() === 'groq') {
    // Groq is the configured adaptive provider: ONE Groq call, the same evidence digest and the same validation. No Gemini call at all.
    try {
      const res = await callLlm({ task: 'adaptive_recommendation', system: ADVISOR_SYSTEM_PROMPT, user, maxTokens: TOKEN_BUDGETS.adaptiveRecommendation, jsonMode: true, requestId: opts.requestId });
      if (res.truncated) throw new AiCallError('truncated_json', 'Adaptive recommendation was cut off by the output limit');
      report = validateAdvisorReport(parseJson(res.text), allowed, digest.materials);
      if (!report) throw new AiCallError('bad_response', 'Adaptive recommendation failed validation');
    } catch (groqErr) {
      logEvent('warn', 'advisor.groq_failed', { requestId: opts.requestId, kind: groqErr instanceof AiCallError ? groqErr.kind : 'bad_response' });
      return { kind: 'unavailable', insights };   // the result-based insights are still shown
    }
    const row = await prisma.aIInteraction.create({ data: { userId: opts.userId, courseId: opts.courseId, interactionType: 'advisor', userMessage: marker, aiResponse: JSON.stringify({ provider: 'groq', fallback: false, report }) } });
    return { kind: 'ok', provider: 'groq', fallback: false, report, cached: false, generatedAt: row.createdAt.toISOString(), interactionId: row.id, insights };
  }
  try {
    const g = await callGemini({ task: 'adaptive_recommendation', system: ADVISOR_SYSTEM_PROMPT, user, maxTokens: 2500, json: true, requestId: opts.requestId });
    if (g.truncated) throw new AiCallError('truncated_json', 'Advisor response was cut off by the output limit');
    report = validateAdvisorReport(parseJson(g.text), allowed, digest.materials);
    if (!report) throw new AiCallError('bad_response', 'Advisor response failed validation');
  } catch (geminiErr) {
    const kind = geminiErr instanceof AiCallError ? geminiErr.kind : 'bad_response';
    logEvent('warn', 'advisor.gemini_failed', { requestId: opts.requestId, kind });
    // Groq is the tutor, not the adaptive engine: it answers an advisor request only when explicitly configured, and labelled.
    if (process.env.ADVISOR_GROQ_FALLBACK !== 'true') return { kind: 'unavailable', insights };
    logEvent('warn', 'advisor.fallback_to_groq', { requestId: opts.requestId, reason: kind });
    try {
      const res = await callLlm({ task: 'advisor_fallback', system: ADVISOR_SYSTEM_PROMPT, user, maxTokens: TOKEN_BUDGETS.advisorFallback, jsonMode: true, requestId: opts.requestId });
      if (res.truncated) throw new AiCallError('truncated_json', 'Fallback advisor response was cut off');
      report = validateAdvisorReport(parseJson(res.text), allowed, digest.materials);
      if (!report) throw new AiCallError('bad_response', 'Fallback advisor response failed validation');
      provider = 'groq';
    } catch (groqErr) {
      logEvent('error', 'advisor.both_failed', { requestId: opts.requestId, geminiKind: kind, groqKind: groqErr instanceof AiCallError ? groqErr.kind : 'bad_response' });
      return { kind: 'unavailable', insights };
    }
  }

  const fallback = provider === 'groq';
  const row = await prisma.aIInteraction.create({
    data: { userId: opts.userId, courseId: opts.courseId, interactionType: 'advisor', userMessage: marker, aiResponse: JSON.stringify({ provider, fallback, report }) },
  });
  return { kind: 'ok', provider, fallback, notice: fallback ? FALLBACK_NOTICE : undefined, report, cached: false, generatedAt: row.createdAt.toISOString(), interactionId: row.id, insights };
}
