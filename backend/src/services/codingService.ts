/**
 * Coding questions for the Full Topic Exam (Phase 5c). Student code is NEVER run by this application: it is handed to the
 * configured CodeExecutionProvider (none | fake). Hidden test cases live only in the database; a browser only ever receives the
 * statement, formats, constraints and SAMPLE cases, and for hidden cases only passed/total.
 */
import { prisma } from '../prisma';
import { nowMs as clockNowMs } from '../utils/clock';
import { logEvent } from '../utils/logger';
import { getProvider, codeExecutionAvailable } from './codeExecution/registry';
import { CODE_LIMITS, RunResult, RunLimits, clampLimits } from './codeExecution/provider';
import { mayAcceptSave, timingConfig } from './assessmentTiming.service';

type Fail = { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Fail => ({ ok: false, status, code, error });

// ---------------------------------------------------------------------------------------------------------------------
// pure helpers (unit-tested)
// ---------------------------------------------------------------------------------------------------------------------

/** Output comparison: line endings and trailing whitespace are ignored; everything else must match exactly. */
export function normalizeOutput(s: string): string {
  return String(s ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n+$/, '');
}
export const outputsMatch = (actual: string, expected: string) => normalizeOutput(actual) === normalizeOutput(expected);

export type CodeInputCheck = { ok: true; language: string; source: string; stdin: string | null } | Fail;
/** Validates a run/submit request against the hard limits and the allowed languages. */
export function validateCodeInput(body: { language?: unknown; source?: unknown; stdin?: unknown }, allowed: string[]): CodeInputCheck {
  if (typeof body.language !== 'string' || !body.language) return fail(400, 'INVALID', 'language is required.');
  const language = body.language.trim().toLowerCase();
  if (!allowed.includes(language)) return fail(400, 'LANGUAGE_NOT_ALLOWED', 'That language is not available for this question.');
  if (typeof body.source !== 'string') return fail(400, 'INVALID', 'source must be text.');
  if (body.source.trim() === '') return fail(400, 'INVALID', 'Write some code first.');
  if (Buffer.byteLength(body.source) > CODE_LIMITS.maxSourceBytes) return fail(413, 'SOURCE_TOO_LARGE', `Your code is too long (max ${CODE_LIMITS.maxSourceBytes / 1024} KB).`);
  let stdin: string | null = null;
  if (body.stdin !== undefined && body.stdin !== null) {
    if (typeof body.stdin !== 'string') return fail(400, 'INVALID', 'stdin must be text.');
    if (Buffer.byteLength(body.stdin) > CODE_LIMITS.maxStdinBytes) return fail(413, 'STDIN_TOO_LARGE', `Input is too long (max ${CODE_LIMITS.maxStdinBytes / 1024} KB).`);
    stdin = body.stdin;
  }
  return { ok: true, language, source: body.source, stdin };
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '\n[truncated]' : s);

// ---------------------------------------------------------------------------------------------------------------------
// provider call with a timeout and a per-user concurrency cap
// ---------------------------------------------------------------------------------------------------------------------

const busy = new Set<string>();
async function runOnce(language: string, source: string, stdin: string, limits: RunLimits): Promise<RunResult> {
  const provider = getProvider();
  try {
    return await Promise.race([
      provider.run({ language, source, stdin, limits }),
      new Promise<RunResult>((resolve) => setTimeout(() => resolve({ status: 'PROVIDER_ERROR', stdout: '', stderr: 'The code runner did not answer in time.', exitCode: null, timeMs: CODE_LIMITS.providerTimeoutMs }), CODE_LIMITS.providerTimeoutMs)),
    ]);
  } catch {
    return { status: 'PROVIDER_ERROR', stdout: '', stderr: 'The code runner failed.', exitCode: null, timeMs: 0 };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// exam integration: selection and snapshot
// ---------------------------------------------------------------------------------------------------------------------

/** Coding candidates for the exam pool. Empty unless a provider is configured AND active, non-draft problems with test cases exist. */
export async function codingPoolFor(topicId: string) {
  if (!codeExecutionAvailable()) return [];
  try {
    const rows = await prisma.codingProblem.findMany({
      where: { topicId, isActive: true, contentStatus: { in: ['UNVERIFIED', 'VERIFIED'] }, testCases: { some: {} } },
      select: { id: true, statement: true, subtopic: true, maxScore: true },
    });
    return rows.map((r) => ({ id: r.id, question: r.statement, questionType: 'CODING', subtopic: r.subtopic, maxScore: r.maxScore, hasTestCases: true }));
  } catch { return []; } // table missing (not migrated): no coding questions, everything else unaffected
}

export interface CodingServed { title: string; inputFormat: string; outputFormat: string; constraints: string; samples: { input: string; output: string }[]; starterCode: Record<string, string>; languages: string[] }
/** What is frozen into the attempt: statement parts and SAMPLE cases only. Hidden cases are never copied. */
export async function codingSnapshots(ids: string[]): Promise<Map<string, CodingServed & { statement: string; subtopic: string | null; maxScore: number }>> {
  const out = new Map<string, CodingServed & { statement: string; subtopic: string | null; maxScore: number }>();
  if (!ids.length) return out;
  const rows = await prisma.codingProblem.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, statement: true, inputFormat: true, outputFormat: true, constraints: true, samples: true, starterCode: true, languages: true, subtopic: true, maxScore: true } });
  for (const r of rows) {
    out.set(r.id, {
      title: r.title, statement: r.statement, inputFormat: r.inputFormat, outputFormat: r.outputFormat, constraints: r.constraints,
      samples: (Array.isArray(r.samples) ? (r.samples as { input?: unknown; output?: unknown }[]) : []).map((s) => ({ input: String(s.input ?? ''), output: String(s.output ?? '') })),
      starterCode: (r.starterCode && typeof r.starterCode === 'object' ? r.starterCode : {}) as Record<string, string>,
      languages: Array.isArray(r.languages) ? (r.languages as unknown[]).filter((x): x is string => typeof x === 'string') : [],
      subtopic: r.subtopic, maxScore: r.maxScore,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// API: run samples / submit / restore
// ---------------------------------------------------------------------------------------------------------------------

type ServedCoding = { id: string; questionType: string; coding?: CodingServed };

async function openAttemptFor(userId: string, attemptId: string, questionId: string) {
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
  if (!a || a.userId !== userId) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (a.status !== 'in_progress') return fail(409, 'ATTEMPT_CLOSED', 'This exam has already ended.');
  if (!mayAcceptSave(a.deadlineAt.getTime(), clockNowMs(), timingConfig().graceMs, null)) return fail(409, 'DEADLINE_PASSED', 'The time limit has passed.');
  const q = (a.servedQuestions as unknown as ServedCoding[]).find((x) => x.id === questionId && x.questionType === 'CODING');
  if (!q) return fail(404, 'NOT_FOUND', 'That coding question is not part of this exam.');
  return { ok: true as const, attempt: a, question: q };
}

async function guardProvider(): Promise<Fail | null> {
  return codeExecutionAvailable() ? null : fail(503, 'CODE_EXEC_UNAVAILABLE', 'Code execution is not available right now.');
}

async function loadProblemForRun(problemId: string) {
  return prisma.codingProblem.findUnique({ where: { id: problemId }, select: { id: true, limits: true, maxScore: true, languages: true, samples: true, testCases: { orderBy: { position: 'asc' }, select: { input: true, expectedOutput: true, weight: true } } } });
}

async function countRuns(attemptId: string) { return prisma.codeSubmission.count({ where: { attemptId } }); }

function caseResult(index: number, input: string, expected: string, r: RunResult) {
  const passed = r.status === 'OK' && outputsMatch(r.stdout, expected);
  return { index, input, expected, actual: truncate(r.stdout, 4000), status: r.status, passed, timeMs: r.timeMs, message: r.status === 'OK' ? null : truncate(r.stderr, 500) };
}

export async function runCode(userId: string, attemptId: string, body: { questionId?: unknown; language?: unknown; source?: unknown; stdin?: unknown }) {
  const unavailable = await guardProvider(); if (unavailable) return unavailable;
  if (typeof body.questionId !== 'string') return fail(400, 'INVALID', 'questionId is required.');
  const o = await openAttemptFor(userId, attemptId, body.questionId); if (!o.ok) return o;
  const problem = await loadProblemForRun(body.questionId);
  if (!problem) return fail(404, 'NOT_FOUND', 'That coding question no longer exists.');
  const allowed = (o.question.coding?.languages || []).filter((l) => getProvider().languages().includes(l));
  const v = validateCodeInput(body, allowed); if (!v.ok) return v;
  if ((await countRuns(attemptId)) >= CODE_LIMITS.maxRunsPerAttempt) return fail(429, 'RUN_LIMIT', `You have used all ${CODE_LIMITS.maxRunsPerAttempt} code runs for this exam.`);
  if (busy.has(userId)) return fail(429, 'BUSY', 'Your previous run is still in progress.');
  busy.add(userId);
  try {
    const limits = clampLimits(problem.limits as Partial<RunLimits>);
    let results; let status: string;
    if (v.stdin !== null) {
      const r = await runOnce(v.language, v.source, v.stdin, limits);
      results = { custom: { input: v.stdin, actual: truncate(r.stdout, 4000), status: r.status, timeMs: r.timeMs, message: r.status === 'OK' ? null : truncate(r.stderr, 500) } };
      status = r.status;
    } else {
      const samples = (o.question.coding?.samples || []);
      const cases = [];
      for (let i = 0; i < samples.length; i++) cases.push(caseResult(i + 1, samples[i].input, samples[i].output, await runOnce(v.language, v.source, samples[i].input, limits)));
      results = { samples: cases, samplesPassed: cases.filter((c) => c.passed).length, samplesTotal: cases.length };
      status = cases.find((c) => c.status !== 'OK')?.status || 'OK';
    }
    await prisma.codeSubmission.create({ data: { attemptId, problemId: problem.id, userId, language: v.language, source: v.source, kind: 'RUN', status, results: results as never } });
    logEvent('info', 'code.run', { attemptId, status, language: v.language });
    return { ok: true as const, status, ...results };
  } finally { busy.delete(userId); }
}

/** Saves the code as the answer (graded at final grading) and reports sample results plus ONLY passed/total for hidden cases. */
export async function submitCode(userId: string, attemptId: string, body: { questionId?: unknown; language?: unknown; source?: unknown }) {
  const unavailable = await guardProvider(); if (unavailable) return unavailable;
  if (typeof body.questionId !== 'string') return fail(400, 'INVALID', 'questionId is required.');
  const o = await openAttemptFor(userId, attemptId, body.questionId); if (!o.ok) return o;
  const problem = await loadProblemForRun(body.questionId);
  if (!problem) return fail(404, 'NOT_FOUND', 'That coding question no longer exists.');
  const allowed = (o.question.coding?.languages || []).filter((l) => getProvider().languages().includes(l));
  const v = validateCodeInput({ language: body.language, source: body.source }, allowed); if (!v.ok) return v;
  if ((await countRuns(attemptId)) >= CODE_LIMITS.maxRunsPerAttempt) return fail(429, 'RUN_LIMIT', `You have used all ${CODE_LIMITS.maxRunsPerAttempt} code runs for this exam.`);
  if (busy.has(userId)) return fail(429, 'BUSY', 'Your previous run is still in progress.');
  busy.add(userId);
  try {
    const limits = clampLimits(problem.limits as Partial<RunLimits>);
    const samples = o.question.coding?.samples || [];
    const sampleResults = [];
    for (let i = 0; i < samples.length; i++) sampleResults.push(caseResult(i + 1, samples[i].input, samples[i].output, await runOnce(v.language, v.source, samples[i].input, limits)));
    const hidden = await gradeAgainstCases(problem.testCases, v.language, v.source, limits);
    const stored = { samples: sampleResults, hidden: { passed: hidden.passedCases, total: hidden.totalCases } };
    const status = hidden.providerFailure ? 'PROVIDER_ERROR' : sampleResults.find((c) => c.status !== 'OK')?.status || 'OK';

    const saved = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ status: string; userId: string; deadlineAt: Date }[]>`SELECT "status", "userId", "deadlineAt" FROM "ExamAttempt" WHERE "id" = ${attemptId} FOR UPDATE`;
      if (locked.length === 0 || locked[0].userId !== userId || locked[0].status !== 'in_progress') return false;
      if (!mayAcceptSave(new Date(locked[0].deadlineAt).getTime(), clockNowMs(), timingConfig().graceMs, null)) return false;
      const a = await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { savedAnswers: true } });
      const map = { ...((a.savedAnswers as unknown as Record<string, unknown>) || {}) };
      map[problem.id] = { answerText: v.source, language: v.language, savedAt: new Date(clockNowMs()).toISOString() };
      await tx.examAttempt.update({ where: { id: attemptId }, data: { savedAnswers: map as never, rev: { increment: 1 } } });
      await tx.codeSubmission.create({ data: { attemptId, problemId: problem.id, userId, language: v.language, source: v.source, kind: 'SUBMIT', status, results: stored as never } });
      return true;
    });
    if (!saved) return fail(409, 'DEADLINE_PASSED', 'The time limit has passed; this answer was not saved.');
    logEvent('info', 'code.submit', { attemptId, status, language: v.language, hiddenPassed: hidden.passedCases, hiddenTotal: hidden.totalCases });
    return { ok: true as const, saved: true, status, samples: sampleResults, samplesPassed: sampleResults.filter((c) => c.passed).length, samplesTotal: sampleResults.length, hidden: stored.hidden };
  } finally { busy.delete(userId); }
}

export async function getSavedCode(userId: string, attemptId: string, questionId: string) {
  const a = await prisma.examAttempt.findUnique({ where: { id: attemptId }, select: { userId: true, savedAnswers: true, servedQuestions: true } });
  if (!a || a.userId !== userId) return fail(404, 'NOT_FOUND', 'Exam attempt not found.');
  if (!(a.servedQuestions as unknown as ServedCoding[]).some((x) => x.id === questionId && x.questionType === 'CODING')) return fail(404, 'NOT_FOUND', 'That coding question is not part of this exam.');
  const s = (a.savedAnswers as unknown as Record<string, { answerText?: string; language?: string }>)[questionId];
  return { ok: true as const, source: s?.answerText ?? null, language: s?.language ?? null };
}

// ---------------------------------------------------------------------------------------------------------------------
// grading
// ---------------------------------------------------------------------------------------------------------------------

async function gradeAgainstCases(cases: { input: string; expectedOutput: string; weight: number }[], language: string, source: string, limits: RunLimits) {
  let passedWeight = 0, totalWeight = 0, passedCases = 0, providerFailure = false;
  for (const c of cases) {
    totalWeight += c.weight;
    const r = await runOnce(language, source, c.input, limits);
    if (r.status === 'PROVIDER_ERROR') { providerFailure = true; continue; }
    if (r.status === 'OK' && outputsMatch(r.stdout, c.expectedOutput)) { passedWeight += c.weight; passedCases++; }
  }
  return { passedWeight, totalWeight, passedCases, totalCases: cases.length, providerFailure };
}

export type CodingGrade = { graded: true; earned: number; passedCases: number; totalCases: number; language: string | null } | { graded: false; reason: string };

/** Final grading of one coding question from the SAVED source. If the provider is unavailable the question is NOT scored. */
export async function gradeCodingAnswer(problemId: string, maxScore: number, saved: { answerText?: string; language?: string } | undefined): Promise<CodingGrade> {
  const source = saved?.answerText;
  if (!source || !source.trim()) return { graded: true, earned: 0, passedCases: 0, totalCases: 0, language: null };
  if (!codeExecutionAvailable()) return { graded: false, reason: 'Code execution was not available when the exam was graded.' };
  const problem = await loadProblemForRun(problemId);
  if (!problem || problem.testCases.length === 0) return { graded: false, reason: 'The test cases for this question are not available.' };
  const language = (saved?.language || '').toLowerCase();
  if (!getProvider().languages().includes(language)) return { graded: false, reason: 'The saved language is not available.' };
  const g = await gradeAgainstCases(problem.testCases, language, source, clampLimits(problem.limits as Partial<RunLimits>));
  if (g.providerFailure) return { graded: false, reason: 'The code runner failed while grading.' };
  const earned = g.totalWeight > 0 ? Math.round((g.passedWeight / g.totalWeight) * maxScore * 100) / 100 : 0;
  return { graded: true, earned, passedCases: g.passedCases, totalCases: g.totalCases, language };
}
