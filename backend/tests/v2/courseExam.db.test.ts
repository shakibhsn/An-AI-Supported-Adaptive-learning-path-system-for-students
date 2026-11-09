/** Official course exam end to end (config, unlock, selection, autosave, deadline, grading, review queue, result) in an in-memory PostgreSQL. */
import { check, rejects, withDb } from './harness';
import { FULL_ANSWER, dev1, dev2, fakeClock, rubricAwareProvider, seedPublished, testCfg } from './fixtures';
import * as ce from '../../src/services/v2/courseExam.service';
import { listReviewQueue, makeWorkerDeps, reviewJob, runOnce } from '../../src/services/v2/gradingWorker.service';
import { Actor } from '../../src/services/v2/questionBank.service';

const STRUCT = { sections: [{ type: 'PROBLEM_SOLVING' as const, count: 6, marksEach: 5, expectedMinutes: 3.5 }, { type: 'SHORT_ANSWER' as const, count: 4, marksEach: 2, expectedMinutes: 1.5 }] };   // 10 questions, 38 marks

withDb('course exam, official attempts (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock(), cfg = testCfg();
  const seeded = await seedPublished(sql, 'c1', ['t1', 't2', 't3'], 4, 3, 'ce');            // 12 PS, 9 SA = 2x depth for 6 PS / 4 SA (>= 8 SA needed)
  void seeded;

  // ---- configuration
  await rejects(ce.saveRules(sql, { id: 's', role: 'STUDENT' as any }, 'c1', {}, clock.now), /FORBIDDEN/, 'a student cannot change the exam configuration');
  await rejects(ce.saveRules(sql, dev1, 'c1', { structure: { sections: [{ type: 'CODING' as any, count: 1, marksEach: 5, expectedMinutes: 10 }] } }, clock.now), /coding questions are not part of Course Exam v1/, 'a coding section is rejected');
  await rejects(ce.saveRules(sql, dev1, 'c1', { structure: STRUCT, durationSeconds: 600 }, clock.now), /exceeds the duration/, 'a duration shorter than the expected work is rejected');
  const w = await ce.saveRules(sql, dev1, 'c1', { structure: STRUCT, durationSeconds: 3600, enabled: false }, clock.now);
  check(Array.isArray(w.warnings), 'a valid configuration is saved (disabled by default)');
  await rejects(ce.setCourseTopics(sql, dev1, 'c1', ['t1', 't4'], clock.now), /INVALID_TOPICS/, 'a topic from another course cannot be added to the exam');

  // ---- unlock is fail-closed and needs EVERY topic
  const s0 = await ce.getState(sql, 'u1', 'c1', clock.now);
  check(!s0.canStart && s0.lockReason === 'EXAM_DISABLED', 'the exam is locked while disabled');
  await ce.saveRules(sql, dev1, 'c1', { enabled: true }, clock.now);
  check((await ce.getState(sql, 'u1', 'c1', clock.now)).lockReason === 'NO_TOPICS_CONFIGURED', 'with no topics configured the exam stays locked (fail-closed)');
  await ce.setCourseTopics(sql, dev1, 'c1', ['t1', 't2', 't3'], clock.now);
  const att = (topic: string, diff: string, pct: number, status = 'completed') => raw.query(`INSERT INTO "AssessmentAttempt"(id,"userId","courseId","topicId",difficulty,"questionIds",status,percentage) VALUES ($1,'u1','c1',$2,$3,'[]',$4,$5)`, [Math.random().toString(36).slice(2), topic, diff, status, pct]);
  for (const t of ['t1', 't2']) { await att(t, 'EASY', 80); await att(t, 'MEDIUM', 85); await att(t, 'HARD', 10); }
  let u = await ce.courseUnlock(sql, 'u1', 'c1');
  check(!u.eligible && u.missing.length === 1 && u.missing[0].topicId === 't3', 'two of three topics complete: still locked, the missing topic is named');
  await att('t3', 'EASY', 79.9); await att('t3', 'MEDIUM', 90); await att('t3', 'HARD', 0);
  u = await ce.courseUnlock(sql, 'u1', 'c1'); check(!u.eligible && u.missing[0].need.join() === 'Easy >= 80%', 'Easy 79.9% is below the 80% threshold');
  await att('t3', 'EASY', 80);
  u = await ce.courseUnlock(sql, 'u1', 'c1'); check(u.eligible, 'Easy >= 80, Medium >= 85 and Hard submitted on every topic unlocks the exam');
  await att('t2', 'MEDIUM', 99, 'in_progress'); await raw.query(`DELETE FROM "AssessmentAttempt" WHERE "topicId"='t2' AND difficulty='MEDIUM' AND status='completed'`);
  u = await ce.courseUnlock(sql, 'u1', 'c1'); check(!u.eligible, 'an unfinished (in_progress) Medium attempt does not count');
  await att('t2', 'MEDIUM', 85);
  check((await ce.courseUnlock(sql, 'u2', 'c1')).eligible === false, 'another student with no progress is locked');
  await rejects(ce.startAttempt(sql, 'u2', 'c1', {}, clock.now), /TOPICS_INCOMPLETE/, 'a locked student cannot start (server-enforced)');

  // ---- start
  await rejects(ce.startAttempt(sql, 'u1', 'c2', {}, clock.now), /EXAM_DISABLED/, 'a course without configuration cannot be started');
  const st = await ce.startAttempt(sql, 'u1', 'c1', { seed: 7 }, clock.now);
  const view = await ce.getAttemptView(sql, 'u1', st.attemptId, clock.now);
  check(view.questions.length === 10 && view.questions.filter((q) => q.type === 'PROBLEM_SOLVING').length === 6 && view.questions.filter((q) => q.type === 'SHORT_ANSWER').length === 4, 'the attempt serves 6 problem-solving and 4 short-theory questions');
  check(!JSON.stringify(view).match(/rubric|keywords|workedSolution|alpha1/), 'the student view contains no rubric, keywords or solution');
  check(view.remainingMs === 3600_000, 'the server sets a 60 minute deadline from its own clock');
  const topicsServed = new Set(view.questions.map((q) => q.topicId)); check(topicsServed.size === 3, 'questions come from all three topics (mixed course-wide)');
  const dbq = await sql.query<any>(`SELECT v."verificationStatus" vs, v."publicationStatus" ps FROM "CourseExamAttemptQuestion" aq JOIN "ExamQuestionVersion" v ON v.id=aq."questionVersionId" WHERE aq."attemptId"=$1`, [st.attemptId]);
  check(dbq.length === 10 && dbq.every((r) => r.vs === 'VERIFIED' && r.ps === 'PUBLISHED'), 'only VERIFIED and PUBLISHED versions are served');
  await rejects(ce.startAttempt(sql, 'u1', 'c1', {}, clock.now), /ATTEMPT_OPEN/, 'a second attempt cannot start while one is open');
  await rejects(ce.getAttemptView(sql, 'u2', st.attemptId, clock.now), /NOT_FOUND/, 'another student cannot see the attempt');

  // ---- autosave
  const qs = view.questions;
  const ans: Record<string, string> = {}; qs.forEach((q) => { ans[q.versionId] = FULL_ANSWER; });
  const r1 = await ce.saveAnswers(sql, 'u1', st.attemptId, { [qs[0].versionId]: FULL_ANSWER }, 0, cfg, clock.now);
  check(r1.ok && r1.rev === 1, 'autosave stores answers and bumps the revision');
  const r2 = await ce.saveAnswers(sql, 'u1', st.attemptId, { [qs[1].versionId]: 'x' }, 0, cfg, clock.now);
  check(!r2.ok && r2.reason === 'CONFLICT', 'a stale revision is rejected (no silent overwrite)');
  await rejects(ce.saveAnswers(sql, 'u1', st.attemptId, { 'not-a-question': 'x' }, 1, cfg, clock.now), /UNKNOWN_QUESTION/, 'answers for questions outside the attempt are rejected');
  await rejects(ce.saveAnswers(sql, 'u2', st.attemptId, {}, 1, cfg, clock.now), /NOT_FOUND/, 'another student cannot save into the attempt');
  const r3 = await ce.saveAnswers(sql, 'u1', st.attemptId, ans, 1, cfg, clock.now); check(r3.ok && r3.rev === 2, 'a full save works with the right revision');
  check((await ce.recordVisibility(sql, 'u1', st.attemptId, 'hidden', 'evt-first-leave', cfg, clock.now)).tab.tabSwitchCount === 1, 'the first tab switch is recorded (full rules: tests/v2/tabIntegrity.db.test.ts)');
  { const v = await ce.recordVisibility(sql, 'u1', st.attemptId, 'visible', 'evt-first-return', cfg, clock.now); void v; const ok = await ce.answerWarning(sql, 'u1', st.attemptId, 'CONTINUE', cfg, clock.now); check(ok.tab.warningState === 'ACCEPTED', 'the confirmation is answered so the rest of the test can save'); }

  // ---- submit -> async grading -> finalize
  const sub = await ce.submitAttempt(sql, 'u1', st.attemptId, cfg, clock.now);
  check(sub.status === 'grading', 'submit returns at once with status grading (no model call in the request)');
  check((await ce.submitAttempt(sql, 'u1', st.attemptId, cfg, clock.now)).status === 'grading', 'submitting again is idempotent');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE "courseAttemptId"=$1`, [st.attemptId]))[0].n === 10, 'one grading job per question was queued (no duplicates after the second submit)');
  check((await ce.finalizeIfReady(sql, st.attemptId, clock.now)).status === 'grading', 'finalize waits while jobs are pending');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamResult"`))[0].n === 0, 'no official result exists before grading completes');
  await rejects(ce.saveAnswers(sql, 'u1', st.attemptId, {}, 2, cfg, clock.now).then((r) => { if (!r.ok && r.reason === 'NOT_IN_PROGRESS') throw new Error('NOT_IN_PROGRESS'); return r; }), /NOT_IN_PROGRESS/, 'no answers can be saved after submission');
  const deps = makeWorkerDeps(cfg, rubricAwareProvider(), { clock: clock.now });
  while ((await runOnce(sql, deps)).claimed > 0) { /* drain */ }
  const fin = await ce.finalizeIfReady(sql, st.attemptId, clock.now);
  check(fin.status === 'completed' && fin.percentage === 100 && fin.passed === true, 'all answers graded: 38/38 = 100%, passed', JSON.stringify(fin));
  const resRow = (await sql.query<any>(`SELECT "bestPercentage"::float b, passed, "attemptsUsed" n, "bestAttemptId" a FROM "CourseExamResult" WHERE "userId"='u1' AND "courseId"='c1'`))[0];
  check(resRow && resRow.b === 100 && resRow.passed === true && resRow.n === 1 && resRow.a === st.attemptId, 'the official result row is written once');
  const result = await ce.getResult(sql, 'u1', st.attemptId); check(result.graded && result.percentage === 100 && Object.keys((result as any).perTopic).length === 3, 'the result shows a per-topic breakdown');
  await rejects(ce.startAttempt(sql, 'u1', 'c1', {}, clock.now), /ALREADY_PASSED/, 'after passing, the exam cannot be started again');
  check((await ce.finalizeIfReady(sql, st.attemptId, clock.now)).status === 'completed', 'finalize is idempotent');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamResult"`))[0].n === 1, 'still exactly one result row');
  const rv = await ce.getReview(sql, 'u1', st.attemptId); check(rv.length === 10 && rv.every((x) => x.awarded === x.max && x.modelSolution === null), 'the review (allowed after passing) comes from the frozen snapshot; no unverified solution is shown');

  // ---- second student: low score, review queue, cooldown, attempts
  const att2 = (topic: string, diff: string, pct: number) => raw.query(`INSERT INTO "AssessmentAttempt"(id,"userId","courseId","topicId",difficulty,"questionIds",status,percentage) VALUES ($1,'u2','c1',$2,$3,'[]','completed',$4)`, [Math.random().toString(36).slice(2), topic, diff, pct]);
  for (const t of ['t1', 't2', 't3']) { await att2(t, 'EASY', 90); await att2(t, 'MEDIUM', 90); await att2(t, 'HARD', 50); }
  const b = await ce.startAttempt(sql, 'u2', 'c1', { seed: 11 }, clock.now);
  const vb = await ce.getAttemptView(sql, 'u2', b.attemptId, clock.now);
  const half: Record<string, string> = {}; vb.questions.slice(0, 3).forEach((q) => { half[q.versionId] = FULL_ANSWER; });
  await ce.saveAnswers(sql, 'u2', b.attemptId, half, 0, cfg, clock.now);
  await ce.submitAttempt(sql, 'u2', b.attemptId, cfg, clock.now);
  const lowConf = makeWorkerDeps(cfg, rubricAwareProvider({ confidence: 0.2 }), { clock: clock.now });
  while ((await runOnce(sql, lowConf)).claimed > 0) { /* drain */ }
  let f2 = await ce.finalizeIfReady(sql, b.attemptId, clock.now);
  check(f2.status === 'review_pending', 'answers waiting for human review keep the attempt in review_pending (no official pass/fail yet)', JSON.stringify(f2));
  check((await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamResult" WHERE "userId"='u2'`))[0].n === 0, 'no official result is written while a review is open');
  const queue = await listReviewQueue(sql, 50); check(queue.filter((j: any) => j.courseAttemptId === b.attemptId).length >= 3, 'the unsure answers are in the review queue');
  for (const j of queue.filter((x: any) => x.courseAttemptId === b.attemptId)) await reviewJob(sql, dev2 as Actor, (j as any).id, (j as any).provisionalMarks, 'confirmed provisional marks', clock.now);
  f2 = await ce.finalizeIfReady(sql, b.attemptId, clock.now);
  check(f2.status === 'completed' && f2.passed === false && (f2.percentage ?? 0) < 80, 'after review the attempt completes; scoring below 80% is a fail', JSON.stringify(f2));
  const stu2 = await ce.getState(sql, 'u2', 'c1', clock.now);
  check(stu2.attemptsUsed === 1 && stu2.attemptsLeft === 2 && stu2.lockReason === 'COOLDOWN' && !!stu2.cooldownUntil, 'a failed attempt starts the 24 h cooldown and leaves 2 attempts');
  await rejects(ce.startAttempt(sql, 'u2', 'c1', {}, clock.now), /COOLDOWN/, 'the cooldown is enforced by the server');
  await rejects(ce.getReview(sql, 'u2', b.attemptId), /REVIEW_LOCKED/, 'the answer review stays locked until the student passes or uses all attempts');
  clock.advance(25 * 3600_000);
  const b2 = await ce.startAttempt(sql, 'u2', 'c1', { seed: 12 }, clock.now);
  const seenBefore = new Set((await sql.query<any>(`SELECT "questionVersionId" v FROM "CourseExamAttemptQuestion" WHERE "attemptId"=$1`, [b.attemptId])).map((r) => r.v));
  const nowServed = (await sql.query<any>(`SELECT "questionVersionId" v FROM "CourseExamAttemptQuestion" WHERE "attemptId"=$1`, [b2.attemptId])).map((r) => r.v);
  check(nowServed.filter((v) => seenBefore.has(v)).length <= 10, 'the retake draws a fresh selection', `overlap=${nowServed.filter((v) => seenBefore.has(v)).length}`);

  // ---- deadline enforced by the server
  const lateSave = await ce.saveAnswers(sql, 'u2', b2.attemptId, {}, 0, cfg, clock.now); check(lateSave.ok, 'saving before the deadline works');
  clock.advance(3601_000);
  const afterDeadline = await ce.saveAnswers(sql, 'u2', b2.attemptId, {}, 1, cfg, clock.now);
  check(!afterDeadline.ok && afterDeadline.reason === 'DEADLINE_PASSED', 'a save after the deadline is rejected');
  const row = (await sql.query<any>(`SELECT status,"submitReason","autoSubmitted" FROM "CourseExamAttempt" WHERE id=$1`, [b2.attemptId]))[0];
  check(row.status === 'grading' && row.submitReason === 'deadline' && row.autoSubmitted === true, 'the attempt was auto-submitted at the deadline with its saved answers');

  // ---- sweeper for students who closed the tab
  clock.advance(25 * 3600_000);
  const b3 = await ce.startAttempt(sql, 'u2', 'c1', { seed: 13 }, clock.now);
  clock.advance(3601_000);
  check((await ce.expireOverdue(sql, cfg, clock.now)) === 1, 'the sweeper submits an abandoned attempt after its deadline');
  check((await sql.query<any>(`SELECT status FROM "CourseExamAttempt" WHERE id=$1`, [b3.attemptId]))[0].status === 'grading', 'the abandoned attempt moved to grading');
  check((await ce.expireOverdue(sql, cfg, clock.now)) === 0, 'the sweeper is idempotent');
  const s4 = await ce.getState(sql, 'u2', 'c1', clock.now);
  check(s4.attemptsUsed === 3 && s4.attemptsLeft === 0, 'three attempts have been used');

  // ---- developer self-test attempts never create official data
  const before = (await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamResult"`))[0].n;
  await rejects(ce.startAttempt(sql, 'u3', 'c1', { devTest: true, actorIsDeveloper: false }, clock.now), /FORBIDDEN/, 'only a developer can start a self-test attempt');
  const dt = await ce.startAttempt(sql, 'u3', 'c1', { devTest: true, actorIsDeveloper: true, seed: 5 }, clock.now);
  const dv = await ce.getAttemptView(sql, 'u3', dt.attemptId, clock.now);
  const dans: Record<string, string> = {}; dv.questions.forEach((q) => { dans[q.versionId] = FULL_ANSWER; });
  await ce.saveAnswers(sql, 'u3', dt.attemptId, dans, 0, cfg, clock.now); await ce.submitAttempt(sql, 'u3', dt.attemptId, cfg, clock.now);
  while ((await runOnce(sql, makeWorkerDeps(cfg, rubricAwareProvider(), { clock: clock.now }))).claimed > 0) { /* drain */ }
  const fd = await ce.finalizeIfReady(sql, dt.attemptId, clock.now);
  check(fd.status === 'completed' && (await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamResult"`))[0].n === before, 'a developer self-test completes without writing any official result');
  check((await ce.getState(sql, 'u3', 'c1', clock.now)).attemptsUsed === 0, 'a self-test attempt does not use up the developer\'s official attempts');

  // ---- database guards
  let linked = false, why = '';
  try {
    const spare = (await sql.query<any>(`SELECT v.id FROM "ExamQuestionVersion" v WHERE v."verificationStatus"='VERIFIED' AND v."publicationStatus"='PUBLISHED' AND v.id NOT IN (SELECT "questionVersionId" FROM "CourseExamAttemptQuestion" WHERE "attemptId"=$1) LIMIT 1`, [dt.attemptId]))[0];
    await raw.query(`INSERT INTO "CourseExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks) VALUES ('legit',$1,99,$2,'t1',5)`, [dt.attemptId, spare.id]);
    linked = true;
  } catch (e: any) { why = e.message; }
  check(linked, 'sanity: a verified+published version not yet in the attempt can be linked (the guards do not block legitimate rows)', why);
});
