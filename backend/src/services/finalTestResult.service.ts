/**
 * What a student sees for a Final Test that used the semantic grader: the provisional view while answers are being graded or wait for a human,
 * the per-question analysis, and the improvement recommendations.
 *
 * Every number comes from the stored grading records (the backend is the source of truth). Recommendations are derived from the student's real
 * results and the topic's real learning materials; nothing is invented and no AI call is made here.
 */
import type { ExamAttempt } from '@prisma/client';
import { prisma } from '../prisma';
import type { ExamServedQ } from './exam.service';
import { AnswerGrading, totals } from './finalTestGradingCore';
import { geminiRpm } from './geminiClient';

type Stored = Record<string, any>;
const storedOf = (a: Pick<ExamAttempt, 'resultSummary'>): Stored => ((a.resultSummary as unknown as Stored) || {});
const resultsOf = (a: Pick<ExamAttempt, 'results'>): Record<string, Stored> => ((a.results as unknown as Record<string, Stored>) || {});
const servedOf = (a: Pick<ExamAttempt, 'servedQuestions'>) => (a.servedQuestions as unknown as ExamServedQ[]) || [];

/** Submitted and waiting for the background grader. */
export const isQueued = (a: Pick<ExamAttempt, 'status' | 'resultSummary'>) => a.status === 'grading' && storedOf(a).queued === true;
/** Submitted, but the final result is not confirmed yet (still being graded, or waiting for a human reviewer). */
export const isAwaitingGrade = (a: Pick<ExamAttempt, 'status' | 'resultSummary'>) => isQueued(a) || a.status === 'pending_review';
/** True when this attempt was graded with the semantic grader (so the extra analysis exists). */
export const hasGradingRecords = (a: Pick<ExamAttempt, 'results'>) => Object.values(resultsOf(a)).some((r) => r && typeof r === 'object' && r.grading);

export interface AnalysisItem {
  questionId: string; number: number; questionType: string; subtopic: string | null; question: string; answerText: string;
  maxMarks: number; awardedMarks: number | null; percentage: number | null;
  status: 'GRADED' | 'BEING_GRADED' | 'AWAITING_REVIEW' | 'REVIEWED';
  correctConcepts: string[]; missingConcepts: string[]; incorrectReasoning: string[]; feedback: string; confirmedByStaff: boolean; statusNote: string | null;
}

/** Per-question analysis. Contains the student's own answer and the grading outcome; never the rubric, the model answer, the prompt or any key. */
export function analysisFor(a: Pick<ExamAttempt, 'results' | 'servedQuestions'>): AnalysisItem[] {
  const res = resultsOf(a);
  return servedOf(a).map((q, i) => {
    const r = res[q.id] || {}; const g = r.grading as AnswerGrading | undefined;
    const base = { questionId: q.id, number: i + 1, questionType: q.questionType, subtopic: q.subtopic ?? null, question: q.question, answerText: String(r.answerText ?? (r.selectedAnswer ?? '')), maxMarks: q.maxScore };
    if (!g) {   // multiple choice (or coding): an exact, immediate mark
      const earned = Number(r.earned) || 0;
      return { ...base, awardedMarks: earned, percentage: q.maxScore > 0 ? Math.round((earned / q.maxScore) * 1000) / 10 : 0, status: 'GRADED' as const, correctConcepts: [], missingConcepts: [], incorrectReasoning: [], feedback: r.isCorrect === true ? 'Correct.' : r.isCorrect === false ? 'Not correct.' : '', confirmedByStaff: false, statusNote: null };
    }
    if (g.state === 'PENDING') return { ...base, awardedMarks: null, percentage: null, status: 'BEING_GRADED' as const, correctConcepts: [], missingConcepts: [], incorrectReasoning: [], feedback: '', confirmedByStaff: false, statusNote: 'This answer is being graded.' };
    if (g.state === 'NEEDS_REVIEW') return { ...base, awardedMarks: null, percentage: null, status: 'AWAITING_REVIEW' as const, correctConcepts: [], missingConcepts: [], incorrectReasoning: [], feedback: '', confirmedByStaff: false, statusNote: 'This answer is waiting for a teacher to confirm the mark. It is not counted as zero.' };
    return {
      ...base, awardedMarks: g.awarded, percentage: g.percentage, status: g.state === 'REVIEWED' ? 'REVIEWED' as const : 'GRADED' as const,
      correctConcepts: g.correctConcepts, missingConcepts: g.missingConcepts, incorrectReasoning: g.incorrectReasoning, feedback: g.feedback, confirmedByStaff: g.state === 'REVIEWED', statusNote: null,
    };
  });
}

/** Progress of grading (counts and the confirmed score so far). */
export function progressFor(a: Pick<ExamAttempt, 'results' | 'servedQuestions'>) {
  const res = resultsOf(a);
  return totals(servedOf(a).map((q) => { const r = res[q.id] || {}; const g = r.grading as AnswerGrading | undefined; return g ? { max: q.maxScore, awarded: g.awarded, state: g.state } : { max: q.maxScore, awarded: Number(r.earned) || 0 }; }));
}

const pendingIn = (results: unknown) => Object.values((results as Record<string, Stored>) || {}).filter((r) => r && typeof r === 'object' && (r.grading as AnswerGrading | undefined)?.state === 'PENDING').length;

export interface QueueEstimate { answersAhead: number; yourAnswersLeft: number; estimatedMinutes: number | null; answersPerMinute: number | null; note: string }
/**
 * Where a queued attempt stands: the answers of attempts submitted EARLIER that are still waiting, this attempt's own waiting answers, and a rough time
 * from the configured Gemini request budget (GEMINI_RPM_LIMIT). Counts only, never another student's identity or answers. null when not queued.
 */
export async function queueEstimate(a: ExamAttempt): Promise<QueueEstimate | null> {
  if (!isQueued(a)) return null;
  const rows = await prisma.examAttempt.findMany({ where: { status: 'grading', resultSummary: { path: ['queued'], equals: true } }, orderBy: [{ gradingStartedAt: 'asc' }, { id: 'asc' }], select: { id: true, results: true }, take: 500 });
  let ahead = 0; let own = pendingIn(a.results);
  for (const r of rows) { if (r.id === a.id) { own = pendingIn(r.results); break; } ahead += pendingIn(r.results); }
  const rpm = geminiRpm.limit > 0 ? geminiRpm.limit : null;
  return {
    answersAhead: ahead, yourAnswersLeft: own, answersPerMinute: rpm,
    estimatedMinutes: rpm && own > 0 ? Math.max(1, Math.ceil((ahead + own) / rpm)) : null,
    note: 'A rough estimate. It can change if the grading service is busy; your answers are saved either way.',
  };
}

/** The provisional result: confirmed marks only, NO percentage and NO pass or fail until every answer is confirmed. */
export function provisionalResult(a: ExamAttempt, extra: Record<string, unknown> = {}) {
  const stored = storedOf(a); const common = (stored.common || {}) as Stored;
  const p = progressFor(a);
  const awaitingStaff = a.status === 'pending_review';
  return {
    attemptId: a.id, topicId: a.topicId, topicName: common.topicName ?? null, attemptNumber: a.attemptNumber, isDevTest: a.isDevTest,
    status: awaitingStaff ? 'pending_review' : 'grading', provisional: true, awaitingGrade: true, outcome: 'PENDING', passed: null, percentage: null, score: null,
    maxScore: p.totalMax, confirmed: { score: p.confirmedAwarded, outOf: p.confirmedMax }, beingGraded: p.pending, awaitingReview: p.awaitingReview,
    passPercentage: (a.configSnapshot as { passPercentage?: number } | null)?.passPercentage ?? null,
    headline: awaitingStaff ? 'Your answers are saved. A teacher is checking some of them.' : 'Your answers are being graded.',
    message: awaitingStaff
      ? `Your final mark and pass result are not decided yet. ${p.awaitingReview} answer${p.awaitingReview === 1 ? ' is' : 's are'} waiting for a teacher to confirm the mark, and no answer has been counted as zero. This attempt has not used one of your attempts yet.`
      : 'This usually takes a few minutes. You can leave this page and come back: your answers are saved and the result will be here.',
    submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null, analysis: analysisFor(a), ...extra,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------------------------------------------------------------

export interface RecMaterial { materialId: string; title: string; type: string; completed: boolean }
export interface RecItem { kind: 'review_concepts' | 'practice_problem_solving' | 'review_theory' | 'foundations' | 'retry' | 'next_topic' | 'well_done'; title: string; detail: string; topicId?: string; topicName?: string; materials: RecMaterial[] }
export interface Recommendations { basedOn: { percentage: number | null; passed: boolean | null; theoryPercentage: number | null; problemSolvingPercentage: number | null; weakSubtopics: string[] }; items: RecItem[]; source: 'evidence' }

const MAT_LIMIT = 4;
/** Recommendations for a CONFIRMED result, from the student's real grading results and real stored materials. */
export async function recommendationsFor(a: ExamAttempt): Promise<Recommendations | null> {
  if (a.status !== 'completed' || a.percentage === null || !hasGradingRecords(a)) return null;
  const stored = storedOf(a); const analysis = analysisFor(a);
  const topic = await prisma.topic.findUnique({ where: { id: a.topicId }, select: { id: true, name: true, courseId: true, prerequisite: { select: { id: true, name: true } } } });
  if (!topic) return null;
  const pct = a.percentage; const passed = a.passed === true;
  const bt = (stored.byType || {}) as Record<string, { percentage: number }>;
  const theory = typeof bt.SHORT_ANSWER?.percentage === 'number' ? bt.SHORT_ANSWER.percentage : null;
  const solving = typeof bt.PROBLEM_SOLVING?.percentage === 'number' ? bt.PROBLEM_SOLVING.percentage : null;
  const weak = Array.isArray(stored.weakSubtopics) ? (stored.weakSubtopics as string[]) : [];

  const mats = await prisma.learningMaterial.findMany({ where: { topicId: topic.id, isActive: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { id: true, title: true, type: true }, take: 20 });
  const done = new Set((await prisma.materialCompletion.findMany({ where: { userId: a.userId, materialId: { in: mats.map((m) => m.id) } }, select: { materialId: true } })).map((c) => c.materialId));
  const toMat = (m: { id: string; title: string; type: string }): RecMaterial => ({ materialId: m.id, title: m.title, type: String(m.type).toLowerCase(), completed: done.has(m.id) });
  const unfinished = mats.filter((m) => !done.has(m.id)).slice(0, MAT_LIMIT).map(toMat);

  const items: RecItem[] = [];
  // 1. ideas the answers actually missed, grouped by subtopic
  const missBySub = new Map<string, Set<string>>();
  for (const q of analysis) for (const c of q.missingConcepts) { const k = q.subtopic || topic.name; (missBySub.get(k) || missBySub.set(k, new Set()).get(k)!).add(c); }
  const top = [...missBySub.entries()].sort((x, y) => y[1].size - x[1].size).slice(0, 3);
  if (top.length) items.push({
    kind: 'review_concepts', title: 'Review the ideas your answers missed',
    detail: top.map(([sub, set]) => `${sub}: ${[...set].slice(0, 3).join('; ')}`).join(' | '), topicId: topic.id, topicName: topic.name, materials: unfinished,
  });
  // 2. theory versus problem solving
  if (theory !== null && solving !== null) {
    if (theory >= 70 && solving < 60) items.push({ kind: 'practice_problem_solving', title: 'Practise problem solving', detail: `Your theory answers were strong (${theory}%), but problem solving scored ${solving}%. Work through step-by-step problems on ${topic.name} and check each intermediate step.`, topicId: topic.id, topicName: topic.name, materials: [] });
    else if (solving >= 70 && theory < 60) items.push({ kind: 'review_theory', title: 'Strengthen the theory', detail: `Your problem solving was strong (${solving}%), but short theory answers scored ${theory}%. Revisit the definitions and the reasons behind them in ${topic.name}.`, topicId: topic.id, topicName: topic.name, materials: unfinished });
  }
  if (weak.length && !top.length) items.push({ kind: 'review_concepts', title: 'Revisit your weaker subtopics', detail: weak.slice(0, 3).join(', '), topicId: topic.id, topicName: topic.name, materials: unfinished });
  // 3. outcome-based guidance
  if (pct < 50) items.push({
    kind: 'foundations', title: 'Rebuild the foundations before the next attempt',
    detail: topic.prerequisite ? `Review ${topic.prerequisite.name}, the topic this one builds on, and the basics of ${topic.name} before attempting the Final Test again.` : `Review the basics of ${topic.name} using the materials below before attempting the Final Test again.`,
    topicId: topic.prerequisite?.id ?? topic.id, topicName: topic.prerequisite?.name ?? topic.name, materials: unfinished,
  });
  else if (!passed) items.push({ kind: 'retry', title: 'You are close: fix the gaps, then retake', detail: `You scored ${pct}%. Work on the points above, then retake the Final Test when your next attempt is available.`, topicId: topic.id, topicName: topic.name, materials: [] });
  else {
    const dependents = await prisma.topic.findMany({ where: { prerequisiteTopicId: topic.id }, select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 5 });
    const mastered = new Set((await prisma.topicMastery.findMany({ where: { userId: a.userId, topicId: { in: dependents.map((d) => d.id) }, masteryPercentage: { gte: 80 } }, select: { topicId: true } })).map((m) => m.topicId));
    const next = dependents.find((d) => !mastered.has(d.id));
    items.push(next
      ? { kind: 'next_topic', title: 'Move on to the next topic', detail: `You passed with ${pct}%. ${next.name} builds on this topic and is the natural next step.`, topicId: next.id, topicName: next.name, materials: [] }
      : { kind: 'well_done', title: 'Well done', detail: `You passed with ${pct}%. Keep practising to retain it, and pick your next topic from your course page.`, topicId: topic.id, topicName: topic.name, materials: [] });
  }
  return { basedOn: { percentage: pct, passed, theoryPercentage: theory, problemSolvingPercentage: solving, weakSubtopics: weak }, items, source: 'evidence' };
}
