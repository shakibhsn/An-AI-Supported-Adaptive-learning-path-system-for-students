/** Tab-switch integrity for official and testing attempts (identical to the per-topic exam rules), in the in-memory PostgreSQL built from the corrected migrations. */
import { check, rejects, withDb } from './harness';
import { FULL_ANSWER, dev1, fakeClock, seedPublished, testCfg } from './fixtures';
import * as ce from '../../src/services/v2/courseExam.service';
import * as ts from '../../src/services/v2/testingExam.service';
import { onTabHidden, onWarningChoice } from '../../src/services/assessmentTiming.service';

const STRUCT = { sections: [{ type: 'PROBLEM_SOLVING' as const, count: 2, marksEach: 5, expectedMinutes: 3 }, { type: 'SHORT_ANSWER' as const, count: 2, marksEach: 2, expectedMinutes: 1.5 }] };

withDb('tab-switch integrity (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock(), cfg = testCfg();
  await seedPublished(sql, 'c1', ['t1', 't2'], 2, 2, 'tb');
  await ce.saveRules(sql, dev1, 'c1', { structure: STRUCT, durationSeconds: 3600, enabled: true, cooldownHours: 0 }, clock.now);
  await ce.setCourseTopics(sql, dev1, 'c1', ['t1', 't2'], clock.now);
  for (const u of ['u1', 'u2', 'u3']) for (const t of ['t1', 't2']) for (const d of ['EASY', 'MEDIUM', 'HARD']) await raw.query(`INSERT INTO "AssessmentAttempt"(id,"userId","courseId","topicId",difficulty,"questionIds",status,percentage) VALUES ($1,$2,'c1',$3,$4,'[]','completed',95)`, [Math.random().toString(36).slice(2), u, t, d]);

  // the pure rules are the per-topic exam's own (same imports): one sanity check that the contract is what we expect
  check(onTabHidden({ count: 0, warningState: 'NONE' }).action === 'WARN_ON_RETURN' && onTabHidden({ count: 1, warningState: 'PENDING' }).action === 'SUBMIT' && onWarningChoice({ count: 1, warningState: 'PENDING' }, 'SUBMIT').ok, 'the shared pure rules: first leave warns, second submits, "submit" in the dialog submits');

  // ------------------------------------------------------------- official attempt, path 1: leave twice
  const a = await ce.startAttempt(sql, 'u1', 'c1', { seed: 1 }, clock.now);
  const v0 = await ce.getAttemptView(sql, 'u1', a.attemptId, clock.now);
  check(v0.tab.warningState === 'NONE' && v0.tab.tabSwitchCount === 0 && v0.tab.confirmationRequired === false, 'a new attempt starts with no tab switches');
  await rejects(ce.recordVisibility(sql, 'u1', a.attemptId, 'sideways', 'event-id-0001', cfg, clock.now), /INVALID_BODY/, 'an invalid state is refused');
  await rejects(ce.recordVisibility(sql, 'u1', a.attemptId, 'hidden', 'x', cfg, clock.now), /INVALID_BODY/, 'a too-short event id is refused');
  await rejects(ce.recordVisibility(sql, 'u2', a.attemptId, 'hidden', 'event-id-0002', cfg, clock.now), /NOT_FOUND/, 'another student cannot send events for the attempt');
  const h1 = await ce.recordVisibility(sql, 'u1', a.attemptId, 'hidden', 'event-id-0003', cfg, clock.now);
  check(!h1.submitted && h1.tab.tabSwitchCount === 1 && h1.tab.warningState === 'PENDING' && h1.tab.confirmationRequired === false, 'first leave: count 1, confirmation PENDING, nothing shown yet, not submitted');
  const dup = await ce.recordVisibility(sql, 'u1', a.attemptId, 'hidden', 'event-id-0003', cfg, clock.now);
  check(dup.duplicate === true && dup.tab.tabSwitchCount === 1 && !dup.submitted, 'a repeated event id is ignored (a retried request cannot count twice)');
  const view = await ce.getAttemptView(sql, 'u1', a.attemptId, clock.now);
  const ans: Record<string, string> = {}; view.questions.forEach((q) => { ans[q.versionId] = FULL_ANSWER; });
  const early = await ce.saveAnswers(sql, 'u1', a.attemptId, { [view.questions[0].versionId]: FULL_ANSWER }, 0, cfg, clock.now);
  check(early.ok, 'answers typed just before leaving still save (the dialog does not exist until the student returns)');
  const back = await ce.recordVisibility(sql, 'u1', a.attemptId, 'visible', 'event-id-0004', cfg, clock.now);
  check(back.tab.confirmationRequired === true && back.tab.warningState === 'PENDING', 'on return the confirmation is required');
  const blocked = await ce.saveAnswers(sql, 'u1', a.attemptId, { [view.questions[1].versionId]: 'x' }, 1, cfg, clock.now);
  check(!blocked.ok && blocked.reason === 'WARNING_PENDING', 'saving is refused while the confirmation is open');
  await rejects(ce.answerWarning(sql, 'u1', a.attemptId, 'MAYBE', cfg, clock.now), /INVALID_CHOICE/, 'an invalid choice is refused');
  const cont = await ce.answerWarning(sql, 'u1', a.attemptId, 'CONTINUE', cfg, clock.now);
  check(!cont.submitted && cont.tab.warningState === 'ACCEPTED' && cont.tab.confirmationRequired === false, 'answering CONTINUE accepts and lets the exam go on');
  check((await ce.saveAnswers(sql, 'u1', a.attemptId, ans, 1, cfg, clock.now)).ok, 'saving works again after the confirmation');
  await rejects(ce.answerWarning(sql, 'u1', a.attemptId, 'CONTINUE', cfg, clock.now), /NOT_PENDING/, 'the confirmation cannot be answered twice');
  const h2 = await ce.recordVisibility(sql, 'u1', a.attemptId, 'hidden', 'event-id-0005', cfg, clock.now);
  check(h2.submitted === true && h2.tab.tabSwitchCount === 2, 'second leave: the exam is submitted at once');
  const row = (await sql.query<any>(`SELECT status,"submitReason","autoSubmitted" FROM "CourseExamAttempt" WHERE id=$1`, [a.attemptId]))[0];
  check(row.status === 'grading' && row.submitReason === 'tab_switch' && row.autoSubmitted === true, 'the attempt is in grading with reason tab_switch (auto-submitted)');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE "courseAttemptId"=$1`, [a.attemptId]))[0].n === 4, 'the saved answers were queued for grading (nothing lost)');
  await rejects(ce.recordVisibility(sql, 'u1', a.attemptId, 'hidden', 'event-id-0006', cfg, clock.now), /ATTEMPT_CLOSED/, 'no events after the attempt ended');

  // ------------------------------------------------------------- path 2: decline in the dialog
  const b = await ce.startAttempt(sql, 'u2', 'c1', { seed: 2 }, clock.now);
  await ce.recordVisibility(sql, 'u2', b.attemptId, 'hidden', 'event-id-0101', cfg, clock.now);
  await ce.recordVisibility(sql, 'u2', b.attemptId, 'visible', 'event-id-0102', cfg, clock.now);
  const dec = await ce.answerWarning(sql, 'u2', b.attemptId, 'SUBMIT', cfg, clock.now);
  check(dec.submitted === true && dec.tab.warningState === 'DECLINED', 'choosing to submit in the dialog submits the exam');
  check((await sql.query<any>(`SELECT "submitReason" r FROM "CourseExamAttempt" WHERE id=$1`, [b.attemptId]))[0].r === 'tab_switch_declined', 'the reason is recorded as tab_switch_declined');

  // ------------------------------------------------------------- path 3: leaving again before answering the dialog also submits
  const c = await ce.startAttempt(sql, 'u3', 'c1', { seed: 3 }, clock.now);
  await ce.recordVisibility(sql, 'u3', c.attemptId, 'hidden', 'event-id-0201', cfg, clock.now);
  const c2 = await ce.recordVisibility(sql, 'u3', c.attemptId, 'hidden', 'event-id-0202', cfg, clock.now);
  check(c2.submitted === true && c2.tab.tabSwitchCount === 2, 'leaving a second time before answering the confirmation also submits');

  // ------------------------------------------------------------- testing attempts follow the same rules
  const g = await ts.grantOverride(sql, dev1, { studentId: 'u3', courseId: 'c1', scopeType: 'COURSE_EXAM', reason: 'pilot with a real student', expiresAt: new Date(clock.t + 86400000) }, clock.now);
  const t = await ts.startTestingAttempt(sql, 'u3', g.overrideId, { seed: 4 }, clock.now);
  const tv = await ts.getTestingAttemptView(sql, 'u3', t.attemptId, clock.now);
  check(tv.tab.warningState === 'NONE', 'a testing attempt exposes the same tab state');
  const th1 = await ts.recordTestingVisibility(sql, 'u3', t.attemptId, 'hidden', 'event-id-0301', cfg, clock.now);
  await ts.recordTestingVisibility(sql, 'u3', t.attemptId, 'visible', 'event-id-0302', cfg, clock.now);
  const tb = await ts.saveTestingAnswers(sql, 'u3', t.attemptId, {}, 0, cfg, clock.now);
  check(th1.tab.warningState === 'PENDING' && !tb.ok && tb.reason === 'WARNING_PENDING', 'testing: first leave warns and saving waits for the confirmation');
  const th2 = await ts.answerTestingWarning(sql, 'u3', t.attemptId, 'SUBMIT', cfg, clock.now);
  check(th2.submitted === true && (await sql.query<any>(`SELECT status,"submitReason" r FROM "TestingExamAttempt" WHERE id=$1`, [t.attemptId]))[0].r === 'tab_switch_declined', 'testing: declining submits the testing attempt');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamAttempt" WHERE "userId"='u3'`))[0].n === 1, 'testing events changed no official attempt (u3 has only the one official attempt started above)');
  await rejects(ts.recordTestingVisibility(sql, 'u1', t.attemptId, 'hidden', 'event-id-0303', cfg, clock.now), /NOT_FOUND/, 'another student cannot send events for a testing attempt');
  // the database accepts exactly the established warning states
  await rejects(raw.query(`UPDATE "CourseExamAttempt" SET "warningState"='SHOWN' WHERE id='${c.attemptId}'`), /CEA_warning_chk/, 'the database rejects a warning state outside NONE/PENDING/ACCEPTED/DECLINED');
});
