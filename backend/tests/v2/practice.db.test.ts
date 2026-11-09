/** Developer practice run (isDevTest): separate from official attempts, never counted, Developer-only, snapshots and audit preserved. In-memory PostgreSQL. */
import { check, rejects, withDb } from './harness';
import { FULL_ANSWER, dev1, fakeClock, rubricAwareProvider, seedPublished, testCfg } from './fixtures';
import * as ce from '../../src/services/v2/courseExam.service';
import { makeWorkerDeps, runOnce } from '../../src/services/v2/gradingWorker.service';

const STRUCT = { sections: [{ type: 'PROBLEM_SOLVING' as const, count: 4, marksEach: 5, expectedMinutes: 3.5 }, { type: 'SHORT_ANSWER' as const, count: 2, marksEach: 2, expectedMinutes: 1.5 }] };

withDb('developer practice run (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock(), cfg = testCfg();
  await seedPublished(sql, 'c1', ['t1', 't2'], 4, 3, 'pr');
  await ce.saveRules(sql, dev1, 'c1', { structure: STRUCT, durationSeconds: 3600, enabled: false }, clock.now);
  await ce.setCourseTopics(sql, dev1, 'c1', ['t1', 't2'], clock.now);
  const count = async (t: string) => (await sql.query<any>(`SELECT count(*)::int n FROM "${t}"`))[0].n;

  // ---- authorisation is enforced by the service (the route enforces it again)
  await rejects(ce.startPractice(sql, 'u1', 'c1', false, {}, clock.now), /FORBIDDEN/, 'a non-Developer cannot start a practice run');
  check((await count('CourseExamAttempt')) === 0, 'a refused start creates nothing');

  // ---- starts while the exam is disabled and the developer is NOT eligible (practice is independent of the official gates)
  check(!(await ce.courseUnlock(sql, 'u3', 'c1')).eligible, 'precondition: the developer has no Easy/Medium/Hard progress');
  const a = await ce.startPractice(sql, 'u3', 'c1', true, { seed: 3 }, clock.now);
  check(!a.resumed, 'a practice run starts although the exam is disabled and the developer is not eligible');
  const row = (await sql.query<any>(`SELECT "isDevTest","attemptNumber",status,"configSnapshot","servedQuestions" FROM "CourseExamAttempt" WHERE id=$1`, [a.attemptId]))[0];
  check(row.isDevTest === true && row.status === 'in_progress', 'the attempt is flagged isDevTest');
  check(row.configSnapshot.rules.durationSeconds === 3600 && row.servedQuestions.length === 6, 'the real configuration and structure are used (4 + 2 questions)');
  const view = await ce.getAttemptView(sql, 'u3', a.attemptId, clock.now);
  check(view.practice === true && !JSON.stringify(view).includes('rubric'), 'the view is labelled practice and exposes no rubric');
  await rejects(ce.getAttemptView(sql, 'u2', a.attemptId, clock.now), /NOT_FOUND/, 'another user cannot open the practice attempt');

  // ---- resume: one open practice run per course
  const again = await ce.startPractice(sql, 'u3', 'c1', true, {}, clock.now);
  check(again.resumed && again.attemptId === a.attemptId, 'starting again resumes the open practice run');
  check((await count('CourseExamAttempt')) === 1, 'no second attempt row was created');

  // ---- official state is untouched while a practice run is open
  const st = await ce.getState(sql, 'u3', 'c1', clock.now);
  check(st.attemptsUsed === 0 && st.openAttemptId === null && st.latestAttempt === null && st.attemptsLeft === 3, 'official state: no attempt used, none open, none latest');
  check(st.lockReason === 'EXAM_DISABLED', 'official lock reason is unchanged (practice does not unlock anything)');

  // ---- complete it: grade, finalise, nothing official written
  const ans: Record<string, string> = {}; view.questions.forEach((q) => { ans[q.versionId] = FULL_ANSWER; });
  check((await ce.saveAnswers(sql, 'u3', a.attemptId, ans, 0, cfg, clock.now)).ok, 'answers autosave');
  await ce.submitAttempt(sql, 'u3', a.attemptId, cfg, clock.now);
  while ((await runOnce(sql, makeWorkerDeps(cfg, rubricAwareProvider(), { clock: clock.now }))).claimed > 0) { /* drain */ }
  const fin = await ce.finalizeIfReady(sql, a.attemptId, clock.now);
  check(fin.status === 'completed', 'the practice run completes through the normal grading pipeline');
  const res = await ce.getResult(sql, 'u3', a.attemptId) as any;
  check(res.graded && res.practice === true && /DEVELOPER_PRACTICE/.test(res.note), 'the result is labelled DEVELOPER_PRACTICE');
  check((await count('CourseExamResult')) === 0, 'no CourseExamResult row exists');
  const st2 = await ce.getState(sql, 'u3', 'c1', clock.now);
  check(st2.attemptsUsed === 0 && !st2.passed && st2.bestPercentage === null && st2.cooldownUntil === null && st2.latestAttempt === null, 'official state after completion: unchanged, no cooldown, no best score');
  check((await ce.courseUnlock(sql, 'u3', 'c1')).eligible === false, 'eligibility is unchanged');
  const rv = await ce.getReview(sql, 'u3', a.attemptId);
  check(rv.length === 6, 'the developer can review a practice run (review is not locked behind pass/exhaustion)');

  // ---- snapshots and audit
  const snap = (await sql.query<any>(`SELECT "servedQuestions" FROM "CourseExamAttempt" WHERE id=$1`, [a.attemptId]))[0].servedQuestions;
  await raw.query(`UPDATE "ExamQuestionVersion" SET stem='EDITED LATER' WHERE id=$1`, [snap[0].versionId]).catch(() => undefined);
  const snap2 = (await sql.query<any>(`SELECT "servedQuestions" FROM "CourseExamAttempt" WHERE id=$1`, [a.attemptId]))[0].servedQuestions;
  check(snap2[0].stem === snap[0].stem && !/EDITED/.test(snap2[0].stem), 'the served snapshot is frozen');
  const audit = await sql.query<any>(`SELECT action,"actorRole" FROM "AuditLog" WHERE "entityId"=$1 ORDER BY at`, [a.attemptId]);
  check(audit.some((x: any) => x.action === 'COURSE_EXAM_START_DEVTEST' && x.actorRole === 'DEVELOPER') && audit.some((x: any) => x.action === 'COURSE_EXAM_FINALIZE'), 'start and finalize are in the audit trail, labelled DEVELOPER');

  // ---- a new run can start after the previous one finished; official sequence still independent
  const b = await ce.startPractice(sql, 'u3', 'c1', true, { seed: 4 }, clock.now);
  check(!b.resumed && b.attemptId !== a.attemptId, 'after completion a new practice run starts');
  const nums = (await sql.query<any>(`SELECT "attemptNumber" n FROM "CourseExamAttempt" WHERE "userId"='u3' ORDER BY "attemptNumber"`)).map((r: any) => r.n);
  check(nums.join() === '1,2', 'practice attempts are numbered in their own sequence');

  // ---- a practice run does not consume the real student's question freshness
  await ce.saveRules(sql, dev1, 'c1', { enabled: true }, clock.now);
  const seenBy = (await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamAttemptQuestion" aq JOIN "CourseExamAttempt" x ON x.id=aq."attemptId" WHERE x."isDevTest"=false`))[0].n;
  check(seenBy === 0, 'no official attempt rows were created by practice runs');

  // ---- overdue practice runs are submitted by the sweeper like any attempt, and never count
  clock.advance(3601_000);
  check((await ce.expireOverdue(sql, cfg, clock.now)) === 1, 'an abandoned practice run is auto-submitted at its deadline');
  const done = await ce.startPractice(sql, 'u3', 'c1', true, {}, clock.now);
  check(!done.resumed, 'an expired open run is not resumed');
  check((await count('CourseExamResult')) === 0, 'still no official result');
}, );
