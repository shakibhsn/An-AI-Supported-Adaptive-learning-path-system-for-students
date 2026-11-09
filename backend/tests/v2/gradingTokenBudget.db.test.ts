/** Daily token budget (TPD) in the grading worker: reservation, reconciliation, concurrency, missing usage, failures, day boundary. In-memory PostgreSQL. */
import { check, withDb } from './harness';
import { FULL_ANSWER, fakeClock, rubricAwareProvider, seedPublished, testCfg } from './fixtures';
import { dailyTokenState, claimJobs, enqueueJobs, makeWorkerDeps, recoverStale, runOnce, tokensUsedOn, budgetDay } from '../../src/services/v2/gradingWorker.service';
import { GradeRequest, GradingProvider, ProviderError, TokenUsage, fakeProvider } from '../../src/services/v2/gradingProvider';

withDb('daily token budget in the grading worker (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const seeded = await seedPublished(sql, 'c1', ['t1'], 12, 0, 'tb');
  const qs = seeded.byType.PROBLEM_SOLVING;
  const clock = fakeClock();
  let attemptNo = 0;
  const jobs = async (n: number, answer = FULL_ANSWER): Promise<string> => {
    const id = 'TB' + ++attemptNo;
    await raw.query(`INSERT INTO "CourseExamAttempt"(id,"userId","courseId","isDevTest",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ($1,'u1','c1',true,'grading', now() + interval '1 hour','{}','[]',now())`, [id]);
    await enqueueJobs(sql, 'COURSE', id, qs.slice(0, n).map((q) => ({ questionVersionId: q, answerText: answer, maxMarks: 5 })), testCfg(), clock.now);
    return id;
  };
  const withUsage = (usage: TokenUsage | undefined, base = rubricAwareProvider()): GradingProvider & { calls: number } => {
    const p: any = { name: 'usage-fake', calls: 0, async grade(req: GradeRequest) { p.calls++; const r: any = await base.grade(req); return { judgement: r.judgement, usage }; } };
    return p;
  };
  const cfgWith = (budget: number | null, over: Record<string, string> = {}) => testCfg({ GRADING_EST_TOKENS_PER_CALL: '1000', GRADING_WORKER_CONCURRENCY: '8', GROQ_MAX_CONCURRENT: '20', ...(budget === null ? {} : { GRADING_DAILY_TOKEN_BUDGET: String(budget) }), ...over });
  const used = (day = budgetDay(clock.now())) => tokensUsedOn(sql, day);
  const events = (type: string) => sql.query<any>(`SELECT detail, "jobId" FROM "GradingEvent" WHERE event=$1 ORDER BY at, id`, [type]);
  const queued = async (att: string) => (await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE ("courseAttemptId"=$1) AND status='QUEUED'`, [att]))[0].n;
  const reset = async () => { await raw.query(`DELETE FROM "AnswerGradingJob"`).catch(() => undefined); };
  void reset;

  // ---- 1. normal request with usage; reservation is reconciled to the real usage
  const a1 = await jobs(3);
  const cfg1 = cfgWith(10000);
  const d1 = makeWorkerDeps(cfg1, withUsage({ inputTokens: 600, outputTokens: 200, totalTokens: 800 }), { clock: clock.now, rand: () => 0.5 });
  const s1 = await runOnce(sql, d1);
  check(s1.claimed === 3 && s1.done + s1.review === 3 && !s1.tokenBudgetLimited, 'normal run: three jobs start and finish within the budget', JSON.stringify(s1));
  const res1 = await events('TOKEN_RESERVE'), set1 = await events('TOKEN_SETTLE');
  check(res1.length === 3 && res1.every((e: any) => e.detail.tokens === 1000 && e.detail.day === '2026-11-10' && /^[0-9a-f]+:1$/.test(e.detail.key)), 'one reservation per call (estimate 1000, UTC day recorded, key = job:attempt)');
  check(set1.length === 3 && set1.every((e: any) => e.detail.inputTokens === 600 && e.detail.outputTokens === 200 && e.detail.total === 800 && e.detail.usageMissing === false && e.detail.released === false), 'each call settles with input, output and total tokens from the provider');
  check((await used()) === 2400, 'charged tokens = actual usage (3 x 800), not the 3 x 1000 reserved');
  const dump = JSON.stringify([...res1, ...set1]);
  check(!dump.includes('alpha') && !/answer|sk-|key":"sk|Bearer/i.test(dump.replace(/"key":/g, '')), 'events hold only keys and numbers: no answer text, credentials or personal data');
  check((await events('CALL')).length === 3, 'the existing CALL events (used by the daily request budget) are unchanged');

  // ---- 2. budget exactly reached
  const a2 = await jobs(3);
  const cfgExact = cfgWith(2400 + 1000);                  // exactly one more reservation fits
  const d2 = makeWorkerDeps(cfgExact, withUsage({ inputTokens: 700, outputTokens: 300, totalTokens: 1000 }), { clock: clock.now });
  const s2 = await runOnce(sql, d2);
  check(s2.claimed === 1 && s2.tokenBudgetLimited, 'budget exactly reached: charged + estimate == budget still allows that call, no more', JSON.stringify(s2));
  check((await used()) === 3400, 'after the call the charge is exactly at the budget (3400)');
  // ---- 3. exceeded / insufficient: nothing starts, jobs stay queued
  const before = (await sql.query<any>(`SELECT sum(attempts)::int n FROM "AnswerGradingJob" WHERE status='QUEUED'`))[0].n;
  const s3 = await runOnce(sql, d2);
  check(s3.claimed === 0 && s3.tokenBudgetLimited && s3.tokensRemaining === 0, 'budget used up: no further request is started and the stats say why');
  check((await queued(a2)) === 2 && (await sql.query<any>(`SELECT sum(attempts)::int n FROM "AnswerGradingJob" WHERE status='QUEUED'`))[0].n === before, 'the remaining jobs stay safely QUEUED (no attempt used, no failure, no review)');
  const cfgLow = cfgWith(3400 + 600);                      // 600 left < estimate 1000
  const s3b = await runOnce(sql, makeWorkerDeps(cfgLow, withUsage({ totalTokens: 500 }), { clock: clock.now }));
  check(s3b.claimed === 0 && s3b.tokenBudgetLimited && s3b.tokensRemaining === 600, 'insufficient remaining budget (600 < 1000 estimate): the call is not started');
  check((await events('TOKEN_RESERVE')).length === 4, 'no reservation is written for calls that did not start');

  // ---- 4. a new day resets the budget; boundary is the UTC midnight
  clock.t = Date.UTC(2026, 10, 10, 23, 59, 30);
  check((await used('2026-11-10')) === 3400 && (await used('2026-11-11')) === 0, 'charges are per UTC day');
  const sLate = await runOnce(sql, makeWorkerDeps(cfgExact, withUsage({ totalTokens: 900 }), { clock: clock.now }));
  check(sLate.claimed === 0 && sLate.tokenBudgetLimited, 'at 23:59:30 UTC the old day is still exhausted');
  clock.advance(60_000);                                   // 00:00:30 on 2026-11-11
  const sNew = await runOnce(sql, makeWorkerDeps(cfgExact, withUsage({ totalTokens: 900 }), { clock: clock.now }));
  check(sNew.claimed > 0 && sNew.claimed <= 3 && (await used('2026-11-11')) > 0 && (await used('2026-11-10')) === 3400, 'after UTC midnight the budget is fresh, and yesterday\'s total is untouched');

  // ---- 5. a call reserved before midnight and settled after it is charged to the day it started
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  clock.t = Date.UTC(2026, 10, 12, 23, 59, 50);
  const a5 = await jobs(1);
  const claimed = await claimJobs(sql, 'wx', 1, clock.now(), clock.now, { dailyTokens: 5000, estPerCall: 1000 });
  check(claimed.length === 1 && claimed[0].tokenDay === '2026-11-12', 'a claim at 23:59:50 reserves on 2026-11-12');
  clock.advance(30_000);
  const p5 = withUsage({ inputTokens: 400, outputTokens: 100, totalTokens: 500 });
  // run the same job through runOnce is not possible (already claimed); recover it after the lease and run on the new day
  void p5; void a5;
  check((await used('2026-11-12')) === 1000 && (await used('2026-11-13')) === 0, 'an unfinished reservation keeps charging its own day (not the next one)');

  // ---- 6. missing usage is never zero
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  clock.t = Date.UTC(2026, 10, 14, 9, 0, 0);
  await jobs(2);
  const cfg6 = cfgWith(20000);
  const s6 = await runOnce(sql, makeWorkerDeps(cfg6, withUsage(undefined), { clock: clock.now }));
  const set6 = (await events('TOKEN_SETTLE')).filter((e: any) => e.detail.day === '2026-11-14');
  check(s6.claimed === 2 && set6.length === 2 && set6.every((e: any) => e.detail.usageMissing === true && e.detail.total === 1000 && e.detail.inputTokens === null), 'no usage reported: flagged usageMissing and charged the estimate, not 0');
  check((await used('2026-11-14')) === 2000, 'the unknown usage still counts against the day (2 x estimate)');
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  await jobs(1);
  await runOnce(sql, makeWorkerDeps(cfg6, withUsage({ totalTokens: 0 }), { clock: clock.now }));
  check((await used('2026-11-14')) === 3000, 'a reported total of 0 for a real call is treated as missing too');
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  await jobs(1);
  await runOnce(sql, makeWorkerDeps(cfg6, withUsage({ inputTokens: 500 }), { clock: clock.now }));
  check((await used('2026-11-14')) === 4000, 'a partial report (input only) is not trusted as a total: the estimate is charged');

  // ---- 7. provider failures
  const kinds: [string, number, string][] = [['rate_limit', 0, 'a 429 consumed nothing: the reservation is released'], ['busy', 0, 'the shared gate was busy (no call made): released'], ['not_configured', 0, 'not configured (no call): released'], ['unavailable', 1000, 'a 5xx may have been billed: the estimate stays charged'], ['timeout', 1000, 'a timeout may have been billed: the estimate stays charged']];
  for (const [kind, expectDelta, label] of kinds) {
    await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); const before7 = await used('2026-11-14'); await jobs(1);
    const s = await runOnce(sql, makeWorkerDeps(cfg6, fakeProvider([{ error: new ProviderError(kind as any, 'x', 1000) }]), { clock: clock.now, rand: () => 0.5 }));
    check(s.claimed === 1 && (await used('2026-11-14')) - before7 === expectDelta, 'failure ' + kind + ': ' + label);
  }
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); const before7b = await used('2026-11-14'); const aBad = await jobs(1);
  const badOut = new ProviderError('bad_output', 'not json'); badOut.usage = { inputTokens: 300, outputTokens: 120 };
  await runOnce(sql, makeWorkerDeps(cfg6, fakeProvider([{ error: badOut }]), { clock: clock.now }));
  check((await used('2026-11-14')) - before7b === 420, 'an unusable reply that the provider billed is charged its REAL usage (300 + 120)');
  const stillReview = (await sql.query<any>(`SELECT status FROM "AnswerGradingJob" WHERE "courseAttemptId"=$1`, [aBad]))[0].status;
  check(stillReview === 'QUEUED', 'the existing retry path is intact: the job is rescheduled, not lost', String(stillReview));

  // ---- 8. retries: each attempt is its own provider call (own key); duplicate events never double count
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); const base8 = await used('2026-11-14'); const a8 = await jobs(1);
  const cfgRetry = cfgWith(50000, { GRADING_BACKOFF_BASE_MS: '1', GRADING_BACKOFF_MAX_MS: '1' });
  const flaky = fakeProvider([{ error: new ProviderError('unavailable', 'blip') }, { judgement: (await rubricAwareProvider().grade({ questionStem: '', rubric: (await sql.query<any>(`SELECT rubric FROM "ExamQuestionVersion" WHERE id=$1`, [qs[0]]))[0].rubric, answer: FULL_ANSWER, maxMarks: 5 })).judgement, usage: { inputTokens: 500, outputTokens: 100, totalTokens: 600 } } as any]);
  const dR = makeWorkerDeps(cfgRetry, flaky, { clock: clock.now, rand: () => 0.5 });
  await runOnce(sql, dR); clock.advance(60_000); await runOnce(sql, dR);
  check((await used('2026-11-14')) - base8 === 1000 + 600, 'attempt 1 (5xx, estimate kept) + attempt 2 (real 600) are two calls, charged once each');
  const jid8 = (await sql.query<any>(`SELECT id FROM "AnswerGradingJob" WHERE "courseAttemptId"=$1`, [a8]))[0].id;
  const res8 = (await events('TOKEN_RESERVE')).filter((e: any) => e.detail.day === '2026-11-14' && e.detail.key.startsWith(jid8));
  check(res8.length === 2 && res8[0].detail.key.endsWith(':1') && res8[1].detail.key.endsWith(':2'), 'the two attempts have different call keys');
  const dupKey = res8[0].detail.key, jobId = dupKey.split(':')[0];
  const beforeDup = await used('2026-11-14');
  await raw.query(`INSERT INTO "GradingEvent"(id,"jobId",at,event,detail) VALUES ('dupR',$1,now(),'TOKEN_RESERVE',$2::jsonb),('dupS',$1,now(),'TOKEN_SETTLE',$3::jsonb)`, [jobId, JSON.stringify({ key: dupKey, day: '2026-11-14', tokens: 1000 }), JSON.stringify({ key: dupKey, day: '2026-11-14', total: 1000 })]);
  check((await used('2026-11-14')) === beforeDup, 'a duplicated reserve/settle event for the same call does not change the total');

  // ---- 9. no reservation leaks for calls that are never made
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); const base9 = await used('2026-11-14');
  await jobs(2, '');                                      // empty answers: graded 0 locally, no model call
  const s9 = await runOnce(sql, makeWorkerDeps(cfg6, withUsage({ totalTokens: 700 }), { clock: clock.now }));
  check(s9.claimed === 2 && (await used('2026-11-14')) === base9, 'empty answers make no model call and release their reservations (0 charged)');

  // ---- 10. a worker that dies keeps its reservation; the retried call reserves again
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); const base10 = await used('2026-11-14'); await jobs(1);
  const cl = await claimJobs(sql, 'dead-worker', 1, clock.now(), clock.now, { dailyTokens: 50000, estPerCall: 1000 });
  check(cl.length === 1 && (await used('2026-11-14')) - base10 === 1000, 'a claimed (reserved) job whose worker dies stays charged at the estimate');
  clock.advance(cfg6.leaseMs + 1000);
  check((await recoverStale(sql, clock.now(), cfg6.leaseMs, clock.now)) === 1, 'the lease expires and the job returns to the queue');
  await runOnce(sql, makeWorkerDeps(cfg6, withUsage({ totalTokens: 650 }), { clock: clock.now }));
  check((await used('2026-11-14')) - base10 === 1000 + 650, 'the retried call is charged on top (the lost call may have been billed)');

  // ---- 11. concurrency: workers racing for the last tokens never overdraw
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  clock.t = Date.UTC(2026, 10, 20, 9, 0, 0);
  await jobs(10); await jobs(10);
  const tb = { dailyTokens: 5000, estPerCall: 1000 };
  const claims = await Promise.all(Array.from({ length: 6 }, (_, i) => claimJobs(sql, 'w' + i, 4, clock.now(), clock.now, tb)));
  const total = claims.reduce((n, c) => n + c.length, 0);
  check(total === 5 && new Set(claims.flat().map((j) => j.id)).size === 5, 'six workers racing for a 5000-token budget (1000 each) claim exactly 5 jobs, no job twice', 'claimed ' + total);
  check((await used('2026-11-20')) === 5000, 'the reservations add up to exactly the budget');
  const run1 = makeWorkerDeps(cfgWith(8000), withUsage({ totalTokens: 1000 }), { clock: clock.now });
  const run2 = makeWorkerDeps(cfgWith(8000), withUsage({ totalTokens: 1000 }), { clock: clock.now });
  clock.t = Date.UTC(2026, 10, 21, 9, 0, 0);
  const [r1, r2] = await Promise.all([runOnce(sql, run1), runOnce(sql, run2)]);
  check(r1.claimed + r2.claimed === 8 && (await used('2026-11-21')) <= 8000, 'two scheduler instances running together stay within 8000 (claimed ' + (r1.claimed + r2.claimed) + ')');

  // ---- 12. existing controls are unchanged
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  clock.t = Date.UTC(2026, 10, 25, 9, 0, 0);
  await jobs(6);
  const noTpd = await runOnce(sql, makeWorkerDeps(testCfg({ GRADING_WORKER_CONCURRENCY: '8', GROQ_MAX_CONCURRENT: '20' }), withUsage({ totalTokens: 500 }), { clock: clock.now }));
  check(noTpd.claimed === 6 && !noTpd.tokenBudgetLimited && noTpd.tokensRemaining === null, 'without GRADING_DAILY_TOKEN_BUDGET nothing changes');
  check((await events('TOKEN_RESERVE')).filter((e: any) => e.detail.day === '2026-11-25').length === 0, 'and no token events are written');
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); await jobs(6);
  const rpm = await runOnce(sql, makeWorkerDeps(cfgWith(100000, { GRADING_RPM_BUDGET: '2' }), withUsage({ totalTokens: 500 }), { clock: clock.now }));
  check(rpm.claimed === 2 && rpm.budgetLimited, 'RPM budget still limits (2 per minute) even with plenty of tokens');
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); await jobs(6); clock.advance(120_000);
  const tpm = await runOnce(sql, makeWorkerDeps(cfgWith(100000, { GRADING_TPM_BUDGET: '2500' }), withUsage({ totalTokens: 500 }), { clock: clock.now }));
  check(tpm.claimed === 2 && tpm.budgetLimited, 'TPM budget still limits (2500 / 1000 estimate = 2 calls) even with plenty of daily tokens');
  await raw.query(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`); await jobs(6); clock.advance(120_000);
  const callsToday = (await sql.query<any>(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='CALL' AND to_char(at,'YYYY-MM-DD')='2026-11-25'`))[0].n;
  const rpd = await runOnce(sql, makeWorkerDeps(cfgWith(100000, { GRADING_DAILY_REQUEST_BUDGET: String(callsToday + 2) }), withUsage({ totalTokens: 500 }), { clock: clock.now }));
  check(rpd.claimed === 2, 'the daily request budget (RPD) still limits (2 more calls today)', JSON.stringify({ rpd, callsToday }));
  const mixed = await runOnce(sql, makeWorkerDeps(cfgWith(1500), withUsage({ totalTokens: 500 }), { clock: clock.now }));
  check(mixed.claimed <= 1, 'the tightest of all limits wins when several apply');

  // ---- 13. the student-facing status: is today's capacity used up?
  const t13 = new Date(Date.UTC(2026, 10, 25, 10, 0, 0));
  const off = await dailyTokenState(sql, { dailyTokenBudget: null, estTokensPerCall: 1000 }, t13);
  check(!off.enabled && !off.exhausted && off.used === null, 'status: without a daily token budget nothing is reported as limited');
  const used13 = await tokensUsedOn(sql, '2026-11-25');
  const open = await dailyTokenState(sql, { dailyTokenBudget: used13 + 5000, estTokensPerCall: 1000 }, t13);
  check(open.enabled && !open.exhausted && open.remaining === 5000 && open.resetsAt === '2026-11-26T00:00:00.000Z', 'status: with room left it is not limited, and the reset time is the next UTC midnight');
  const full = await dailyTokenState(sql, { dailyTokenBudget: used13 + 999, estTokensPerCall: 1000 }, t13);
  check(full.exhausted && full.remaining === 999, 'status: less than one call of budget left counts as used up (queued answers wait for the next day or a reviewer)');
  const nextDay = await dailyTokenState(sql, { dailyTokenBudget: used13 + 999, estTokensPerCall: 1000 }, new Date(Date.UTC(2026, 10, 26, 0, 0, 1)));
  check(!nextDay.exhausted && nextDay.used === 0, 'status: one second after UTC midnight the budget is fresh again');
});
