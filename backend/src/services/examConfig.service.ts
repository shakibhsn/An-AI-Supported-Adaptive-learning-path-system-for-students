/**
 * Full Topic Exam rules. Everything is data: an ExamConfig row per topic overrides these defaults, so a future Admin
 * Panel can change duration, pass mark, question mix, attempts, cooldown, review and messages without a code change.
 * With no row (or before the migration is applied) the defaults below apply.
 */
import { prisma } from '../prisma';

export type ExamQuestionType = 'MCQ' | 'SHORT_ANSWER' | 'PROBLEM_SOLVING' | 'CODING';
export const EXAM_QUESTION_TYPES: ExamQuestionType[] = ['MCQ', 'SHORT_ANSWER', 'PROBLEM_SOLVING', 'CODING'];
export type ReviewMode = 'PASS_OR_EXHAUSTED' | 'ALWAYS' | 'NEVER';

export interface ExamRules {
  enabled: boolean;
  durationSeconds: number;
  passPercentage: number;
  distribution: Record<ExamQuestionType, number>;
  maxAttempts: number; // first attempt + retakes
  cooldownHours: number;
  reviewMode: ReviewMode;
  achievementTitle: string;
  passMessage: string;
  supportMessage: string;
}

export const EXAM_DEFAULTS: ExamRules = {
  enabled: true,
  durationSeconds: 60 * 60,
  passPercentage: 80,
  // Long-term target is 30 (15/5/5/5). Coding questions do not exist yet, so the live default asks for none and says so.
  distribution: { MCQ: 15, SHORT_ANSWER: 5, PROBLEM_SOLVING: 5, CODING: 0 },
  maxAttempts: 3,
  cooldownHours: 24,
  reviewMode: 'PASS_OR_EXHAUSTED',
  achievementTitle: 'Topic Master',
  passMessage: "Congratulations! You've successfully mastered this topic. Your hard work and dedication paid off. Keep learning, keep growing, and move forward to the next challenge!",
  supportMessage: "You're making progress. Every attempt shows you exactly what to practise next. Look at the areas below, revisit the learning materials, and come back stronger.",
};

const posInt = (v: unknown, d: number, min = 1) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? Math.floor(v) : d);

export function sanitizeDistribution(raw: unknown): Record<ExamQuestionType, number> {
  const out = { ...EXAM_DEFAULTS.distribution };
  if (raw && typeof raw === 'object') {
    for (const t of EXAM_QUESTION_TYPES) {
      const v = (raw as Record<string, unknown>)[t];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) out[t] = Math.floor(v);
    }
  }
  return out;
}

type RuleRow = Partial<{ enabled: boolean; durationSeconds: number; passPercentage: number; distribution: unknown; maxAttempts: number; cooldownHours: number; reviewMode: string; achievementTitle: string | null; passMessage: string | null; supportMessage: string | null }>;

/** Merge a stored row (or null) over the defaults, rejecting nonsense values instead of trusting them. */
export function mergeExamRules(row: RuleRow | null): ExamRules {
  if (!row) return { ...EXAM_DEFAULTS, distribution: { ...EXAM_DEFAULTS.distribution } };
  const pass = typeof row.passPercentage === 'number' && row.passPercentage > 0 && row.passPercentage <= 100 ? row.passPercentage : EXAM_DEFAULTS.passPercentage;
  const review: ReviewMode = row.reviewMode === 'ALWAYS' || row.reviewMode === 'NEVER' ? row.reviewMode : 'PASS_OR_EXHAUSTED';
  return {
    enabled: row.enabled !== false,
    durationSeconds: posInt(row.durationSeconds, EXAM_DEFAULTS.durationSeconds, 60),
    passPercentage: pass,
    distribution: sanitizeDistribution(row.distribution),
    maxAttempts: posInt(row.maxAttempts, EXAM_DEFAULTS.maxAttempts, 1),
    cooldownHours: typeof row.cooldownHours === 'number' && row.cooldownHours >= 0 ? row.cooldownHours : EXAM_DEFAULTS.cooldownHours,
    reviewMode: review,
    achievementTitle: (row.achievementTitle || '').trim() || EXAM_DEFAULTS.achievementTitle,
    passMessage: (row.passMessage || '').trim() || EXAM_DEFAULTS.passMessage,
    supportMessage: (row.supportMessage || '').trim() || EXAM_DEFAULTS.supportMessage,
  };
}

/**
 * Final Test duration from the questions actually served (complexity-based), not one fixed number: every question carries an estimated solving time
 * (the Developer sets it per question in the question bank; questions without one use the per-type default below) and the total gets a safety buffer.
 * All values are configuration: FINAL_TEST_TYPE_MINUTES (JSON, per question type), FINAL_TEST_BUFFER_PERCENT (default 10), FINAL_TEST_DURATION_MODE
 * ("complexity" default, or "fixed" to use ExamConfig.durationSeconds). The result is clamped to 10 minutes .. 6 hours.
 */
export const DEFAULT_TYPE_MINUTES: Record<ExamQuestionType, number> = { MCQ: 1.5, SHORT_ANSWER: 4, PROBLEM_SOLVING: 9, CODING: 25 };
export function typeMinutes(env: Record<string, string | undefined> = process.env): Record<ExamQuestionType, number> {
  const out = { ...DEFAULT_TYPE_MINUTES };
  try {
    const raw = env.FINAL_TEST_TYPE_MINUTES ? JSON.parse(env.FINAL_TEST_TYPE_MINUTES) : null;
    if (raw && typeof raw === 'object') for (const t of EXAM_QUESTION_TYPES) { const v = (raw as Record<string, unknown>)[t]; if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 240) out[t] = v; }
  } catch { /* invalid JSON: the defaults apply */ }
  return out;
}
export function finalTestBufferPercent(env: Record<string, string | undefined> = process.env): number { const n = Number(env.FINAL_TEST_BUFFER_PERCENT); return Number.isFinite(n) && n >= 0 && n <= 100 && env.FINAL_TEST_BUFFER_PERCENT !== undefined && env.FINAL_TEST_BUFFER_PERCENT !== '' ? n : 10; }
export const finalTestDurationMode = (env: Record<string, string | undefined> = process.env): 'complexity' | 'fixed' => (env.FINAL_TEST_DURATION_MODE === 'fixed' ? 'fixed' : 'complexity');
export function computeFinalTestDuration(qs: { questionType: string; estimatedMinutes?: number | null }[], fixedSeconds: number, env: Record<string, string | undefined> = process.env):
  { seconds: number; minutes: number; sumMinutes: number; bufferPercent: number; mode: 'complexity' | 'fixed' } {
  const mode = finalTestDurationMode(env), buf = finalTestBufferPercent(env);
  if (mode === 'fixed' || !qs.length) return { seconds: fixedSeconds, minutes: Math.round(fixedSeconds / 60), sumMinutes: 0, bufferPercent: buf, mode: 'fixed' };
  const per = typeMinutes(env);
  const sum = qs.reduce((n, q) => n + (typeof q.estimatedMinutes === 'number' && q.estimatedMinutes > 0 ? q.estimatedMinutes : (per[q.questionType as ExamQuestionType] ?? 5)), 0);
  const minutes = Math.min(360, Math.max(10, Math.ceil(sum * (1 + buf / 100))));
  return { seconds: minutes * 60, minutes, sumMinutes: Math.round(sum * 10) / 10, bufferPercent: buf, mode: 'complexity' };
}

/**
 * Complexity classification WITHOUT a database column: derived from the question's own estimated solving time (stored per version and edited by the
 * Developer), with configurable thresholds FINAL_TEST_COMPLEXITY_MINUTES (JSON {"moderate": 5, "complex": 12} by default):
 * under "moderate" minutes = STANDARD, under "complex" = MODERATE, otherwise COMPLEX. Changing the estimate (a new version) changes the class.
 * A stored, independently editable complexity field would need a migration (proposal M7) and is NOT added.
 */
export type Complexity = 'STANDARD' | 'MODERATE' | 'COMPLEX';
export function complexityThresholds(env: Record<string, string | undefined> = process.env): { moderate: number; complex: number } {
  const d = { moderate: 5, complex: 12 };
  try { const r = env.FINAL_TEST_COMPLEXITY_MINUTES ? JSON.parse(env.FINAL_TEST_COMPLEXITY_MINUTES) : null; if (r && Number(r.moderate) > 0 && Number(r.complex) > Number(r.moderate)) return { moderate: Number(r.moderate), complex: Number(r.complex) }; } catch { /* defaults */ }
  return d;
}
export function classifyComplexity(estimatedMinutes: number | null | undefined, env: Record<string, string | undefined> = process.env): Complexity | null {
  const m = Number(estimatedMinutes); if (!Number.isFinite(m) || m <= 0) return null;
  const t = complexityThresholds(env);
  return m < t.moderate ? 'STANDARD' : m < t.complex ? 'MODERATE' : 'COMPLEX';
}

export function totalRequested(d: Record<ExamQuestionType, number>): number {
  return EXAM_QUESTION_TYPES.reduce((a, t) => a + d[t], 0);
}

// ---- schema tolerance: until the migration is applied the exam is simply unavailable (everything else is unaffected) ----
let ready: boolean | null = null;
let checkedAt = 0;
export async function examInfrastructureReady(): Promise<boolean> {
  if (ready === true) return true;
  if (ready === false && Date.now() - checkedAt < 30_000) return false;
  try {
    const rows = (await prisma.$queryRaw`SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema = current_schema() AND table_name IN ('ExamAttempt','ExamConfig','TopicExamSettings','TopicExamResult','UserRole','ContentReview')`) as { c: number }[];
    ready = Number(rows[0]?.c) === 6;
  } catch { ready = false; }
  checkedAt = Date.now();
  return ready;
}
export function resetExamInfrastructureCache() { ready = null; checkedAt = 0; }

export async function loadExamRules(topicId: string): Promise<ExamRules> {
  const row = await prisma.examConfig.findUnique({ where: { topicId } });
  return mergeExamRules(row as RuleRow | null);
}
