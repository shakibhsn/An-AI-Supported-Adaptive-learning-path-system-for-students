/**
 * RPM + TPM + RPD + TPD enforced TOGETHER with the proposed pilot budgets (15 / 4000 / 500 / 100000, estimate 1100 per call, concurrency 2) over
 * simulated time, with a fake clock and a fake provider that reports 1100 tokens per call. Shows which limit binds and that none is ever exceeded.
 */
import { check, withDb } from './harness';
import { FULL_ANSWER, fakeClock, rubricAwareProvider, seedPublished, testCfg } from './fixtures';
import { enqueueJobs, makeWorkerDeps, runOnce, tokensUsedOn } from '../../src/services/v2/gradingWorker.service';
import { GradeRequest, GradingProvider } from '../../src/services/v2/gradingProvider';

withDb('RPM, TPM, RPD and TPD together (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const seeded = await seedPublished(sql, 'c1', ['t1'], 12, 0, 'bt');
  const qs = seeded.byType.PROBLEM_SOLVING;
  const clock = fakeClock(Date.UTC(2026, 10, 30, 8, 0, 0));
  const base = rubricAwareProvider();
  const prov: GradingProvider & { calls: number } = { name: 'fake', calls: 0, async grade(req: GradeRequest) { prov.calls++; const r: any = await base.grade(req); return { judgement: r.judgement, usage: { inputTokens: 700, outputTokens: 400, totalTokens: 1100 } }; } };
  // 160 queued answers (more than one day of TPD budget allows)
  for (let a = 0; a < 16; a++) {
    const id = 'BT' + a;
    await raw.query(`INSERT INTO "CourseExamAttempt"(id,"userId","courseId","isDevTest",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ($1,'u1','c1',true,'grading', now() + interval '1 hour','{}','[]',now())`, [id]);
    await enqueueJobs(sql, 'COURSE', id, qs.slice(0, 10).map((q) => ({ questionVersionId: q, answerText: FULL_ANSWER, maxMarks: 5 })), testCfg(), clock.now);
  }
  const cfg = testCfg({ GRADING_RPM_BUDGET: '15', GRADING_TPM_BUDGET: '4000', GRADING_DAILY_REQUEST_BUDGET: '500', GRADING_DAILY_TOKEN_BUDGET: '100000', GRADING_WORKER_CONCURRENCY: '2', GRADING_EST_TOKENS_PER_CALL: '1100', GROQ_MAX_CONCURRENT: '6', GRADING_HEADER_AUTOTUNE: 'false' });
  check(cfg.workerConcurrency === 2 && cfg.rpmBudget === 15 && cfg.tpmBudget === 4000 && cfg.dailyRequestBudget === 500 && cfg.dailyTokenBudget === 100000, 'the pilot budgets are loaded as configured');
  const deps = makeWorkerDeps(cfg, prov, { clock: clock.now, rand: () => 0.5 });

  // simulate 20 hours (08:00 -> 04:00 next day... but stop before UTC midnight) in 10-second ticks
  const startMs = clock.now().getTime(), until = Date.UTC(2026, 10, 30, 23, 59, 0);
  let ticks = 0; while (clock.now().getTime() < until) { await runOnce(sql, deps); clock.advance(10000); ticks++; }
  const today = '2026-11-30';
  const callsToday = (await sql.query<any>(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='CALL' AND to_char(at,'YYYY-MM-DD')=$1`, [today]))[0].n;
  const charged = await tokensUsedOn(sql, today);
  check(callsToday === Math.floor(100000 / 1100), 'TPD is the binding limit: exactly floor(100000 / 1100) = ' + Math.floor(100000 / 1100) + ' calls were made in the day', 'calls ' + callsToday);
  check(charged <= 100000 && charged === callsToday * 1100, 'tokens charged (' + charged + ') never exceeded the 100,000 daily budget');
  check(callsToday <= 500, 'RPD (500) was never exceeded');
  // per-minute: the busiest rolling 60 s
  const times = (await sql.query<any>(`SELECT extract(epoch from at)::float t FROM "GradingEvent" WHERE event='CALL' ORDER BY at`)).map((r: any) => r.t);
  let maxIn60 = 0; for (let i = 0, j = 0; i < times.length; i++) { while (times[i] - times[j] >= 60) j++; maxIn60 = Math.max(maxIn60, i - j + 1); }
  check(maxIn60 <= 15 && maxIn60 * 1100 <= 4000 + 1100, 'busiest minute: ' + maxIn60 + ' calls (RPM 15; and TPM 4000 / 1100 allows 3)');
  check(maxIn60 === 3, 'TPM (4000 with an 1100 estimate = 3 calls per minute) is the per-minute binding limit');
  const left = (await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE status='QUEUED'`))[0].n;
  check(left === 160 - callsToday, 'every answer that did not fit today is still safely QUEUED (' + left + '), none lost or failed');
  const reviewed = (await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE status IN ('NEEDS_REVIEW','FAILED')`))[0].n;
  check(reviewed === 0, 'budget exhaustion sends nothing to review and fails nothing');
  const s = await runOnce(sql, deps);
  check(s.claimed === 0 && s.tokenBudgetLimited, 'at the end of the day the worker reports the token budget as the reason it is idle');

  // the next UTC day: grading resumes and the new day starts from zero
  clock.t = Date.UTC(2026, 10, 30, 23, 59, 30);
  let resumed = false; const before = prov.calls;
  for (let i = 0; i < 40 && !resumed; i++) { clock.advance(5000); await runOnce(sql, deps); resumed = prov.calls > before; }
  check(resumed && (await tokensUsedOn(sql, '2026-12-01')) >= 1100, 'after UTC midnight grading resumes by itself and is counted on the new day');
  void ticks; void startMs;
});
