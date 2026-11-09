/** Async grading queue + review queue against the PROPOSED schema (in-memory PostgreSQL). Run: PGLITE_DIR=<dir> npx tsx tests/v2/grading.db.test.ts */
import { check, rejects, withDb } from './harness';
import { FULL_ANSWER, dev1, fakeClock, rubricAwareProvider, seedPublished, testCfg } from './fixtures';
import { attemptProgress, claimJobs, enqueueJobs, listReviewQueue, makeWorkerDeps, recoverStale, requeueJob, reviewJob, runOnce } from '../../src/services/v2/gradingWorker.service';
import { ProviderError } from '../../src/services/v2/gradingProvider';
import { Breaker, RollingWindow } from '../../src/services/v2/gradingBudget';

withDb('async grading queue (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const seeded = await seedPublished(sql, 'c1', ['t1'], 6, 0, 'g');
  const [v1, v2, v3, v4, v5, v6] = seeded.byType.PROBLEM_SOLVING;
  const clock = fakeClock();
  const mkAttempt = async (id: string, userId = 'u1') => {
    // fixture attempts are developer self-tests so they do not collide with the one-official-attempt-number index
    await raw.query(`INSERT INTO "CourseExamAttempt"(id,"userId","courseId","isDevTest",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ($1,$2,'c1',true,'grading', now() + interval '1 hour','{}','[]',now())`, [id, userId]);
  };
  const cfg = testCfg();
  const statusOf = async (id: string) => (await sql.query<any>(`SELECT status,reason,"awardedMarks"::float m,attempts FROM "AnswerGradingJob" WHERE id=$1`, [id]))[0];

  // ---- enqueue
  await mkAttempt('A1');
  const seeds = [[v1, FULL_ANSWER], [v2, 'alpha1 only'], [v3, ''], [v4, 'nothing relevant at all here']].map(([q, a]) => ({ questionVersionId: q, answerText: a, maxMarks: 5 }));
  check((await enqueueJobs(sql, 'COURSE', 'A1', seeds, cfg, clock.now)) === 4, 'one job per answer is enqueued');
  check((await enqueueJobs(sql, 'COURSE', 'A1', seeds, cfg, clock.now)) === 0, 'a repeated submit enqueues nothing (idempotent)');
  check((await attemptProgress(sql, 'COURSE', 'A1')).pending === 4, 'progress reports 4 pending jobs');

  // ---- claim exclusivity
  const c1 = await claimJobs(sql, 'w1', 2, clock.now(), clock.now); const c2 = await claimJobs(sql, 'w2', 10, clock.now(), clock.now);
  check(c1.length === 2 && c2.length === 2 && new Set([...c1, ...c2].map((j) => j.id)).size === 4, 'two workers never claim the same job');
  check((await claimJobs(sql, 'w3', 5, clock.now(), clock.now)).length === 0, 'nothing is left to claim while jobs are running');

  // ---- lease recovery
  clock.advance(cfg.leaseMs + 1000);
  check((await recoverStale(sql, clock.now(), cfg.leaseMs, clock.now)) === 4, 'jobs held by a dead worker are released after the lease');
  check((await attemptProgress(sql, 'COURSE', 'A1')).pending === 4, 'released jobs are queued again');

  // ---- normal run: full marks, partial, empty, irrelevant
  const prov = rubricAwareProvider();
  const d = makeWorkerDeps(cfg, prov, { clock: clock.now, rand: () => 0.5 });
  const s1 = await runOnce(sql, d);
  check(s1.claimed === 4 && s1.done + s1.review === 4, 'one tick processes the jobs within the worker concurrency', JSON.stringify(s1));
  const prog = await attemptProgress(sql, 'COURSE', 'A1');
  const rows = await sql.query<any>(`SELECT "questionVersionId" v, status, "awardedMarks"::float m, source FROM "AnswerGradingJob" WHERE "courseAttemptId"='A1'`);
  const by = (v: string) => rows.find((r) => r.v === v);
  check(by(v1).m === 5 && by(v1).status === 'DONE', 'a complete answer is graded at full marks');
  check(by(v2).m === 2 && by(v2).status === 'DONE', 'a partial answer earns partial credit (marks per criterion)');
  check(by(v3).m === 0 && by(v3).status === 'DONE' && by(v3).source === 'DETERMINISTIC', 'an empty answer is 0 without a model call');
  check(prov.calls === 3, 'the model is not called for an empty answer', 'calls=' + prov.calls);
  check(by(v4).status === 'NEEDS_REVIEW' || by(v4).m === 0, 'an irrelevant answer scores 0 or goes to review', JSON.stringify(by(v4)));
  check(prog.pending === 0 && prog.total === 4, 'no job is left queued or running');

  // ---- retries with backoff on rate limit, then success
  await mkAttempt('A2');
  await enqueueJobs(sql, 'COURSE', 'A2', [{ questionVersionId: v1, answerText: FULL_ANSWER, maxMarks: 5 }], cfg, clock.now);
  const flaky = rubricAwareProvider({ failFirst: [new ProviderError('rate_limit', 'slow down', 20000)] });
  const d2 = makeWorkerDeps(cfg, flaky, { clock: clock.now, rand: () => 0.5 });
  const r1 = await runOnce(sql, d2);
  const j2 = (await sql.query<any>(`SELECT id,status,"nextRunAt" t FROM "AnswerGradingJob" WHERE "courseAttemptId"='A2'`))[0];
  check(r1.retry === 1 && j2.status === 'QUEUED', 'a rate-limit response requeues the job instead of failing it');
  const r1b = await runOnce(sql, d2);
  check(r1b.claimed === 0, 'the job is not retried before its backoff / retry-after time');
  check(d2.rpm.limit < cfg.rpmBudget, 'a 429 lowers the request budget (autotune)', `limit=${d2.rpm.limit}`);
  clock.advance(21000);
  const r1c = await runOnce(sql, d2);
  check(r1c.done === 1 && (await statusOf(j2.id)).m === 5, 'after the wait the job succeeds');
  const ev = (await sql.query<any>(`SELECT event FROM "GradingEvent" WHERE "jobId"=$1 ORDER BY at, id`, [j2.id])).map((e) => e.event);
  check(ev.includes('RETRY_SCHEDULED') && ev.includes('DONE') && ev.includes('CLAIMED'), 'every transition left a grading event', ev.join(','));

  // ---- exhausted retries -> NEEDS_REVIEW with provisional marks
  await mkAttempt('A3');
  await enqueueJobs(sql, 'COURSE', 'A3', [{ questionVersionId: v1, answerText: FULL_ANSWER, maxMarks: 5 }], { maxAttempts: 2 }, clock.now);
  const down = rubricAwareProvider({ failFirst: Array.from({ length: 10 }, () => new ProviderError('unavailable', 'provider down')) });
  const d3 = makeWorkerDeps(cfg, down, { clock: clock.now, rand: () => 0.5, breaker: new Breaker(100, 1000) });
  await runOnce(sql, d3); clock.advance(10000); await runOnce(sql, d3);
  const j3 = (await sql.query<any>(`SELECT status,reason,"awardedMarks"::float m,source FROM "AnswerGradingJob" WHERE "courseAttemptId"='A3'`))[0];
  check(j3.status === 'NEEDS_REVIEW' && j3.reason === 'MAX_RETRIES' && j3.m === 5 && j3.source === 'DETERMINISTIC', 'after the last attempt the answer goes to review with provisional keyword marks', JSON.stringify(j3));
  const q = await listReviewQueue(sql); check(q.some((r: any) => r.courseAttemptId === 'A3'), 'the answer appears in the review queue');
  const p3 = await attemptProgress(sql, 'COURSE', 'A3'); check(p3.needsReview === 1 && !p3.ready && p3.allSettled, 'the attempt is settled but NOT ready while a review is open');

  // ---- review: role, bounds, note; then requeue
  const rid = (await sql.query<any>(`SELECT id FROM "AnswerGradingJob" WHERE "courseAttemptId"='A3'`))[0].id;
  await rejects(reviewJob(sql, { id: 's', role: 'STUDENT' as any }, rid, 3, 'ok', clock.now), /FORBIDDEN/, 'a student cannot settle a review');
  await rejects(reviewJob(sql, dev1, rid, 9, 'too high', clock.now), /INVALID_MARKS/, 'review marks cannot exceed the maximum');
  await rejects(reviewJob(sql, dev1, rid, 3, '', clock.now), /NOTE_REQUIRED/, 'a review needs a note');
  await reviewJob(sql, dev1, rid, 4, 'Checked manually: one criterion weak', clock.now);
  const j3b = await statusOf(rid); check(j3b.status === 'DONE' && j3b.m === 4, 'a human review settles the job at the reviewer\'s marks');
  check((await attemptProgress(sql, 'COURSE', 'A3')).ready, 'once reviewed, the attempt becomes ready');
  await rejects(reviewJob(sql, dev1, rid, 4, 'again', clock.now), /NOT_IN_REVIEW/, 'a settled job cannot be settled twice');
  await rejects(requeueJob(sql, dev1, rid, clock.now), /NOT_IN_REVIEW/, 'only a job in review can be requeued');

  // ---- low confidence -> review (marks kept as provisional)
  await mkAttempt('A4');
  await enqueueJobs(sql, 'COURSE', 'A4', [{ questionVersionId: v5, answerText: FULL_ANSWER, maxMarks: 5 }], cfg, clock.now);
  await runOnce(sql, makeWorkerDeps(cfg, rubricAwareProvider({ confidence: 0.2 }), { clock: clock.now }));
  const j4 = (await sql.query<any>(`SELECT status,reason,"awardedMarks"::float m FROM "AnswerGradingJob" WHERE "courseAttemptId"='A4'`))[0];
  check(j4.status === 'NEEDS_REVIEW' && j4.reason === 'LOW_CONFIDENCE' && j4.m === 5, 'low model confidence goes to review with the marks kept as provisional');
  const id4 = (await sql.query<any>(`SELECT id FROM "AnswerGradingJob" WHERE "courseAttemptId"='A4'`))[0].id;
  await requeueJob(sql, dev1, id4, clock.now);
  check((await statusOf(id4)).status === 'QUEUED' && (await statusOf(id4)).attempts === 0, 'a developer can requeue a job waiting for review');

  // ---- budgets, breaker, switch
  await mkAttempt('A5');
  await enqueueJobs(sql, 'COURSE', 'A5', [v1, v2, v3, v4, v5, v6].map((q) => ({ questionVersionId: q, answerText: FULL_ANSWER, maxMarks: 5 })), cfg, clock.now);
  const tight = testCfg({ GRADING_RPM_BUDGET: '2', GRADING_WORKER_CONCURRENCY: '4' });
  const dt = makeWorkerDeps(tight, rubricAwareProvider(), { clock: clock.now, rpm: new RollingWindow(2), tpm: new RollingWindow(10_000_000) });
  const t1 = await runOnce(sql, dt);
  check(t1.claimed === 2 && t1.budgetLimited, 'the request budget limits how many jobs start in a minute', JSON.stringify(t1));
  check((await runOnce(sql, dt)).claimed === 0, 'no more jobs start until the rolling window frees capacity');
  clock.advance(61000);
  check((await runOnce(sql, dt)).claimed === 2, 'capacity returns after the window passes');
  const openBreaker = new Breaker(1, 60000); openBreaker.failure(clock.now().getTime());
  check((await runOnce(sql, makeWorkerDeps(cfg, rubricAwareProvider(), { clock: clock.now, breaker: openBreaker }))).paused, 'an open circuit breaker pauses the queue');
  check((await runOnce(sql, makeWorkerDeps(testCfg({ GRADING_ENABLED: 'false' }), rubricAwareProvider(), { clock: clock.now }))).paused, 'the worker can be switched off');
  const dd = makeWorkerDeps(testCfg({ GRADING_DAILY_REQUEST_BUDGET: '1' }), rubricAwareProvider(), { clock: clock.now });
  const dayRun = await runOnce(sql, dd); check(dayRun.claimed <= 1, 'the optional daily request budget caps further calls', JSON.stringify(dayRun));

  // ---- a database-level guard: a DONE job needs marks
  await rejects(raw.query(`UPDATE "AnswerGradingJob" SET status='DONE', "awardedMarks"=NULL WHERE id='${id4}'`), /AGJ_done_chk/, 'the database refuses a DONE job without marks');
});
