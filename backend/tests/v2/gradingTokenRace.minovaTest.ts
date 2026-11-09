/**
 * Daily token budget under REAL concurrency: several database connections claim jobs at the same moment on the real PostgreSQL `minova_test`
 * (the in-memory database has a single connection and cannot race). Run: npx tsx tests/v2/gradingTokenRace.minovaTest.ts
 */
import '../integration/testEnv';
import { prisma } from '../../src/prisma';
import { prismaSql } from '../../src/services/v2/sql';
import { claimJobs, enqueueJobs, tokensUsedOn, budgetDay, runOnce, makeWorkerDeps } from '../../src/services/v2/gradingWorker.service';
import * as qb from '../../src/services/v2/questionBank.service';
import { FULL_ANSWER, allTrue, dev1, dev2, policyOff, rubricForMarks, testCfg } from './fixtures';
import { GradeRequest, GradingProvider } from '../../src/services/v2/gradingProvider';
import { check, finish } from './harness';

(async () => {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  check(dbName === 'minova_test', 'connected to minova_test'); if (dbName !== 'minova_test') process.exit(2);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const sql = prismaSql(prisma as any);
  await sql.query(`INSERT INTO "Course"(id,code,name) VALUES ('rc1','RACE','Race course')`);
  await sql.query(`INSERT INTO "Topic"(id,"courseId",name) VALUES ('rt1','rc1','Race topic')`);
  await sql.query(`INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ('ru1','R','RS1','race-tpd@example.test','h',now())`);
  const vers: string[] = [];
  for (let i = 0; i < 30; i++) {
    const c = await qb.createQuestion(sql, dev1, { courseId: 'rc1', topicId: 'rt1', questionType: 'PROBLEM_SOLVING', stem: `Race question ${i}: explain the concept in your own words.`, difficulty: 'MEDIUM', marks: 5, expectedMinutes: 3, rubric: rubricForMarks(5) });
    await qb.verifyVersion(sql, dev2, c.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff); await qb.setOutline(sql, dev2, c.versionId, 'IN_OUTLINE', 'W1'); await qb.publishVersion(sql, dev2, c.versionId); vers.push(c.versionId);
  }
  const cfg = testCfg({ GRADING_EST_TOKENS_PER_CALL: '1000', GRADING_WORKER_CONCURRENCY: '8', GROQ_MAX_CONCURRENT: '20' });
  const mk = async (id: string, n: number, off: number) => {
    await sql.query(`INSERT INTO "CourseExamAttempt"(id,"userId","courseId","isDevTest",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ($1,'ru1','rc1',true,'grading', now() + interval '1 hour','{}','[]',now())`, [id]);
    await enqueueJobs(sql, 'COURSE', id, vers.slice(off, off + n).map((q) => ({ questionVersionId: q, answerText: FULL_ANSWER, maxMarks: 5 })), cfg);
  };
  await mk('RA1', 15, 0); await mk('RA2', 15, 15);
  const now = new Date(), day = budgetDay(now);
  const tb = { dailyTokens: 7000, estPerCall: 1000 };

  // ---- 10 concurrent connections, each asking for 5 jobs, budget for exactly 7
  const claims = await Promise.all(Array.from({ length: 10 }, (_, i) => claimJobs(sql, 'race' + i, 5, now, () => now, tb)));
  const ids = claims.flat().map((j) => j.id), total = ids.length;
  check(total === 7, '10 simultaneous workers on real PostgreSQL claim exactly 7 jobs for a 7000-token budget (1000 each)', 'claimed ' + total);
  check(new Set(ids).size === total, 'no job was claimed twice');
  check((await tokensUsedOn(sql, day)) === 7000, 'the reservations add up to exactly the budget, never above it');
  const more = await claimJobs(sql, 'late', 5, now, () => now, tb);
  check(more.length === 0, 'a worker arriving afterwards gets nothing');
  const queued = (await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE status='QUEUED'`))[0].n;
  check(queued === 23, 'the other 23 jobs are still queued');

  // ---- two scheduler instances (runOnce) running together with a fake provider that reports 500 tokens per call
  const prov: GradingProvider = { name: 'f', async grade(req: GradeRequest) { return { judgement: { confidence: 0.9, criteria: req.rubric.map((c) => ({ id: c.id, awarded: c.marks, evidence: '' })) }, usage: { inputTokens: 400, outputTokens: 100, totalTokens: 500 } } as any; } };
  const cfg2 = testCfg({ GRADING_EST_TOKENS_PER_CALL: '1000', GRADING_WORKER_CONCURRENCY: '8', GROQ_MAX_CONCURRENT: '20', GRADING_DAILY_TOKEN_BUDGET: '12000' });
  const [r1, r2, r3] = await Promise.all([1, 2, 3].map((i) => runOnce(sql, makeWorkerDeps(cfg2, prov, { workerId: 'sched' + i }))));
  const after = await tokensUsedOn(sql, day);
  // 7 reservations are still open (7000 held), so only 5 more estimates of 1000 fit under 12000 across all three schedulers
  check(r1.claimed + r2.claimed + r3.claimed === 5, 'three schedulers together claim only the 5 calls that still fit (12000 - 7000)', String(r1.claimed + r2.claimed + r3.claimed));
  check(after <= 12000, 'the charged total stays within the daily budget after reconciliation (' + after + ' <= 12000)');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='TOKEN_SETTLE' AND (detail->>'total')::int = 500`))[0].n === 5, 'the five finished calls were reconciled to their real usage (500 each)');
  await prisma.$disconnect();
  finish('daily token budget under real concurrency (minova_test)');
})().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
