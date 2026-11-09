import { SqlClient, iso } from '../../src/services/v2/sql';
import * as qb from '../../src/services/v2/questionBank.service';
import { GradeRequest, GradingProvider, ProviderError } from '../../src/services/v2/gradingProvider';
import { loadGradingConfig } from '../../src/services/v2/gradingBudget';
import { Rubric } from '../../src/services/v2/rubric';

export const dev1: qb.Actor = { id: 'dev1', role: 'DEVELOPER' }, dev2: qb.Actor = { id: 'dev2', role: 'DEVELOPER' }, admin: qb.Actor = { id: 'admin1', role: 'ADMIN' };
export const allTrue: qb.Checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
export const policyOff: qb.QuestionBankPolicy = { exceptionEnabled: false, production: false, exceptionDailyCap: 25 };

export const rubricForMarks = (marks: number): Rubric => marks === 5
  ? [{ id: 'c1', text: 'First criterion about alpha1', marks: 2, keywords: ['alpha1', 'beta1'], minKeywords: 1 }, { id: 'c2', text: 'Second criterion about alpha2', marks: 2, keywords: ['alpha2', 'beta2'], minKeywords: 1 }, { id: 'c3', text: 'Third criterion about alpha3', marks: 1, keywords: ['alpha3', 'beta3'], minKeywords: 1 }]
  : [{ id: 'c1', text: 'First criterion about alpha1', marks: 1, keywords: ['alpha1', 'beta1'], minKeywords: 1 }, { id: 'c2', text: 'Second criterion about alpha2', marks: 1, keywords: ['alpha2', 'beta2'], minKeywords: 1 }];
export const FULL_ANSWER = 'alpha1 alpha2 alpha3 are all explained here in detail';

export interface Seeded { versionIds: string[]; byType: Record<string, string[]> }

/** Creates `ps` Problem-Solving (5 marks) and `sa` Short-answer (2 marks) questions per topic, verified by another reviewer, in outline and published. */
export async function seedPublished(sql: SqlClient, courseId: string, topicIds: string[], ps: number, sa: number, tag = 'x'): Promise<Seeded> {
  const out: Seeded = { versionIds: [], byType: { PROBLEM_SOLVING: [], SHORT_ANSWER: [] } };
  for (const t of topicIds) for (const [type, n, marks, mins] of [['PROBLEM_SOLVING', ps, 5, 3.5], ['SHORT_ANSWER', sa, 2, 1.5]] as const) for (let i = 0; i < n; i++) {
    const c = await qb.createQuestion(sql, dev1, { courseId, topicId: t, questionType: type, stem: `Fixture ${tag} ${t} ${type} item ${i}: explain the concept in your own words.`, difficulty: 'MEDIUM', marks, expectedMinutes: mins, rubric: rubricForMarks(marks) });
    await qb.verifyVersion(sql, dev2, c.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff);
    await qb.setOutline(sql, dev2, c.versionId, 'IN_OUTLINE', 'Week 1');
    await qb.publishVersion(sql, dev2, c.versionId);
    out.versionIds.push(c.versionId); out.byType[type].push(c.versionId);
  }
  return out;
}

/** A deterministic stand-in for the model: awards a criterion in full when the answer contains its first keyword, quoting it as evidence. */
export function rubricAwareProvider(o: { confidence?: number; failFirst?: ProviderError[] } = {}): GradingProvider & { calls: number } {
  const queue = [...(o.failFirst ?? [])];
  const p: any = { name: 'rubric-aware-fake', calls: 0, async grade(req: GradeRequest) {
    p.calls++;
    if (queue.length) throw queue.shift();
    const a = req.answer.toLowerCase();
    return { judgement: { confidence: o.confidence ?? 0.9, criteria: req.rubric.map((c) => { const k = (c.keywords ?? [])[0]; const hit = !!k && a.includes(k.toLowerCase()); return { id: c.id, awarded: hit ? c.marks : 0, evidence: hit ? k : '' }; }) }, tokens: 900 };
  } };
  return p;
}

export const testCfg = (over: Record<string, string> = {}) => loadGradingConfig({ GRADING_RPM_BUDGET: '1000', GRADING_TPM_BUDGET: '10000000', GRADING_WORKER_CONCURRENCY: '4', GROQ_MAX_CONCURRENT: '10', GRADING_BACKOFF_BASE_MS: '1000', GRADING_BACKOFF_MAX_MS: '8000', ...over });

/** A mutable fake clock. */
export function fakeClock(start = Date.UTC(2026, 10, 10, 9, 0, 0)) { const c = { t: start, now: () => new Date(c.t), advance: (ms: number) => { c.t += ms; } }; return c; }
export const isoOf = (ms: number) => iso(new Date(ms));
