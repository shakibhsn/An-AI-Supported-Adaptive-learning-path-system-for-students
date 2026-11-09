/**
 * Runtime wiring for the v2 (Option B) features: feature flag, readiness probe, shared SQL client, grading provider, background tick.
 * Everything is OFF unless COURSE_EXAM_V2_ENABLED=true AND all 17 v2 tables exist. With the flag off (the default) no route is mounted and no timer starts.
 */
import { prisma } from '../../prisma';
import { logEvent } from '../../utils/logger';
import { prismaSql, SqlClient } from './sql';
import { GradingConfig, loadGradingConfig } from './gradingBudget';
import { GradingProvider } from './gradingProvider';
import { groqGradingProvider } from './groqTransport';
import { WorkerDeps, makeWorkerDeps, runOnce } from './gradingWorker.service';
import { expireOverdue, finalizeIfReady } from './courseExam.service';
import { expireOverdueTesting, finalizeTestingIfReady } from './testingExam.service';

export const v2Enabled = (env: NodeJS.ProcessEnv = process.env): boolean => env.COURSE_EXAM_V2_ENABLED === 'true';
export const V2_TABLES = ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog', 'CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent', 'TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'] as const;

export const db: SqlClient = prismaSql(prisma as any);

let ready: boolean | null = null, checkedAt = 0;
/** True only when all 17 tables exist. Cached for 30 s (positive and negative) so a missing schema never causes a query storm. */
export async function v2Ready(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && ready !== null && now - checkedAt < 30000) return ready;
  try {
    const rows = (await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public' AND tablename = ANY($1::text[])`, [...V2_TABLES])) as { n: number }[];
    ready = Number(rows[0].n) === V2_TABLES.length;
  } catch { ready = false; }
  checkedAt = now;
  return ready;
}
export const resetV2Ready = () => { ready = null; checkedAt = 0; };

export const gradingConfig = (): GradingConfig => loadGradingConfig();
let provider: GradingProvider = groqGradingProvider;
/** Tests replace the provider; production always uses the Groq transport. */
export const setGradingProviderForTests = (p: GradingProvider) => { provider = p; workerDeps = null; };

let workerDeps: WorkerDeps | null = null;
const deps = (): WorkerDeps => (workerDeps ??= makeWorkerDeps(gradingConfig(), provider));

/** Finalises every attempt whose grading jobs have settled (so no student has to be online). */
export async function settleAttempts(client: SqlClient = db): Promise<number> {
  let n = 0;
  const open = await client.query<{ id: string; kind: 'COURSE' | 'TESTING' }>(`SELECT id,'COURSE' AS kind FROM "CourseExamAttempt" WHERE status IN ('grading','review_pending') UNION ALL SELECT id,'TESTING' FROM "TestingExamAttempt" WHERE status IN ('grading','review_pending')`);
  for (const a of open) {
    try { const r = a.kind === 'COURSE' ? await finalizeIfReady(client, a.id) : await finalizeTestingIfReady(client, a.id); if (r.status === 'completed') n++; }
    catch (e) { logEvent('error', 'v2.settle_failed', { attemptKind: a.kind, errorMessage: (e as Error).message }); }
  }
  return n;
}

let ticking = false;
/** One scheduler tick: submit overdue attempts, grade due jobs, settle finished attempts. Overlapping ticks are skipped. */
export async function tickV2(client: SqlClient = db): Promise<{ expired: number; graded: number; settled: number } | null> {
  if (ticking) return null;
  ticking = true;
  try {
    const cfg = gradingConfig();
    const expired = (await expireOverdue(client, cfg)) + (await expireOverdueTesting(client, cfg));
    const stats = await runOnce(client, deps());
    const settled = await settleAttempts(client);
    return { expired, graded: stats.done + stats.review, settled };
  } finally { ticking = false; }
}

let timer: NodeJS.Timeout | null = null;
/** Starts the background tick when the flag is on and the tables exist. Safe to call on every start; harmless otherwise. */
export function startV2Worker(): void {
  if (!v2Enabled() || timer) return;
  const every = Math.max(1000, Number(process.env.GRADING_TICK_MS) || 5000);
  timer = setInterval(() => {
    v2Ready().then((ok) => (ok ? tickV2() : null)).catch((e) => logEvent('error', 'v2.tick_failed', { errorMessage: (e as Error).message }));
  }, every);
  timer.unref();
  v2Ready(true).then((ok) => logEvent(ok ? 'info' : 'warn', ok ? 'v2.worker_started' : 'v2.tables_missing', { everyMs: every, workerConcurrency: gradingConfig().workerConcurrency })).catch(() => undefined);
}
export function stopV2Worker(): void { if (timer) { clearInterval(timer); timer = null; } }
