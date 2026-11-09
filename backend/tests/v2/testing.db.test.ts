/** Real-student testing sessions + isolation from official data (in-memory PostgreSQL + static source checks). */
import fs from 'fs';
import path from 'path';
import { check, rejects, withDb } from './harness';
import { FULL_ANSWER, allTrue, dev1, dev2, fakeClock, policyOff, rubricAwareProvider, rubricForMarks, seedPublished, testCfg } from './fixtures';
import * as ts from '../../src/services/v2/testingExam.service';
import * as ce from '../../src/services/v2/courseExam.service';
import * as qb from '../../src/services/v2/questionBank.service';
import { makeWorkerDeps, runOnce } from '../../src/services/v2/gradingWorker.service';

const STRUCT = { sections: [{ type: 'PROBLEM_SOLVING' as const, count: 4, marksEach: 5, expectedMinutes: 3.5 }, { type: 'SHORT_ANSWER' as const, count: 2, marksEach: 2, expectedMinutes: 1.5 }] };

// ---- static isolation: testing code never imports or names official result/progress tables
const src = (f: string) => fs.readFileSync(path.join(__dirname, '../../src/services/v2', f), 'utf8');
const testingSrc = src('testingExam.service.ts');
check(!/from '\.\/courseExam\.service'/.test(testingSrc), 'static: testingExam.service does not import the official course-exam service');
for (const t of ['CourseExamResult', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'TopicMastery', 'AssessmentAttempt', 'TopicExamResult', 'ExamAttempt', 'LearningActivity', 'LearningPath', 'Achievement'])
  check(!new RegExp('"' + t + '"').test(testingSrc), `static: testing code never references the official table "${t}"`);
check(!/prisma|@prisma\/client/.test(testingSrc), 'static: testing code has no direct Prisma client access (only the injected SQL client)');
const officialSrc = src('courseExam.service.ts');
check(!/Testing(Override|ExamAttempt|AssessmentAttempt)/.test(officialSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'static: the official course exam never references a Testing* table');

withDb('testing sessions + isolation (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock(), cfg = testCfg();
  await seedPublished(sql, 'c1', ['t1', 't2'], 2, 1, 'tx');                       // 4 PS + 2 SA verified & published
  await ce.saveRules(sql, dev1, 'c1', { structure: STRUCT, durationSeconds: 3600, enabled: true }, clock.now);
  await ce.setCourseTopics(sql, dev1, 'c1', ['t1', 't2'], clock.now);
  // two UNVERIFIED draft questions by dev1 (never verified)
  const uv = [] as string[];
  for (let i = 0; i < 2; i++) uv.push((await qb.createQuestion(sql, dev1, { courseId: 'c1', topicId: 't1', questionType: 'PROBLEM_SOLVING', stem: `Unverified draft question number ${i} about graphs and traversal.`, difficulty: 'EASY', marks: 5, expectedMinutes: 3.5, rubric: rubricForMarks(5) })).versionId);
  const expires = new Date(clock.t + 7 * 86400_000);

  // ---- grant rules
  const base = { studentId: 'u3', courseId: 'c1', scopeType: 'COURSE_EXAM' as const, reason: 'pilot with a real student', expiresAt: expires };
  await rejects(ts.grantOverride(sql, { id: 's', role: 'STUDENT' as any }, base, clock.now), /FORBIDDEN/, 'a student cannot grant a testing override');
  await rejects(ts.grantOverride(sql, dev1, { ...base, reason: 'short' }, clock.now), /REASON_REQUIRED/, 'a reason is required');
  await rejects(ts.grantOverride(sql, dev1, { ...base, expiresAt: new Date(clock.t - 1000) }, clock.now), /INVALID_EXPIRY/, 'the expiry must be in the future');
  await rejects(ts.grantOverride(sql, dev1, { ...base, expiresAt: new Date(clock.t + 90 * 86400_000) }, clock.now), /at most 30 days/, 'an override lasts at most 30 days');
  await rejects(ts.grantOverride(sql, dev1, { ...base, maxSessions: 9 }, clock.now), /INVALID_SESSIONS/, 'at most 5 sessions');
  await rejects(ts.grantOverride(sql, dev1, { ...base, questionVersionIds: uv }, clock.now), /UNVERIFIED_NOT_ALLOWED/, 'unverified questions need the explicit LISTED_ONLY policy');
  await rejects(ts.grantOverride(sql, dev1, { ...base, scopeType: 'TOPIC_ASSESSMENT', topicId: 't1', difficulty: 'EASY', unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: uv }, clock.now), /UNVERIFIED_SCOPE/, 'unverified questions are never allowed in topic-assessment testing');
  await rejects(ts.grantOverride(sql, dev1, { ...base, scopeType: 'TOPIC_ASSESSMENT' }, clock.now), /SCOPE_FIELDS/, 'a topic assessment override needs topic and difficulty');
  const many = Array.from({ length: 21 }, (_, i) => `v${i}`);
  await rejects(ts.grantOverride(sql, dev1, { ...base, unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: many }, clock.now), /TOO_MANY_QUESTIONS/, 'at most 20 listed questions');
  await rejects(ts.grantOverride(sql, dev1, { ...base, unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: ['nope'] }, clock.now), /UNKNOWN_QUESTION/, 'a listed question must exist');
  const g = await ts.grantOverride(sql, dev1, { ...base, unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: uv, maxSessions: 2 }, clock.now);
  check(!!g.overrideId, 'a Developer grants a testing override with two explicitly listed unverified questions');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_GRANT' AND "entityId"=$1`, [g.overrideId]))[0].n === 1, 'the grant is audited with its reason');

  // ---- the testing session
  await rejects(ts.startTestingAttempt(sql, 'u1', g.overrideId, {}, clock.now), /NOT_FOUND/, 'another student cannot use the override');
  const official0 = async () => (await sql.query<any>(`SELECT (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt") a, (SELECT count(*)::int FROM "AssessmentAttempt") s, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l`))[0];
  const snapshot = JSON.stringify(await official0());
  const t = await ts.startTestingAttempt(sql, 'u3', g.overrideId, { seed: 3 }, clock.now);
  check(t.unverifiedServed === 2, 'both listed unverified questions are served in the testing session');
  const view = await ts.getTestingAttemptView(sql, 'u3', t.attemptId, clock.now);
  check(view.label === 'TESTING_SESSION' && view.questions.filter((q) => q.label === 'UNVERIFIED').length === 2, 'the session is labelled TESTING_SESSION and each unverified question is labelled UNVERIFIED');
  check(view.questions.length === 6 && !!view.shortage === false, 'listed questions plus the verified pool fill the 4 + 2 structure with no shortage', JSON.stringify(view.shortage));
  check(!JSON.stringify(view).match(/rubric|keywords|alpha1|workedSolution/), 'the testing view exposes no rubric or solution');
  const dbServed = await sql.query<any>(`SELECT "verificationAtServe" v FROM "TestingExamAttemptQuestion" WHERE "attemptId"=$1`, [t.attemptId]);
  check(dbServed.filter((r) => r.v === 'UNVERIFIED').length === 2 && dbServed.filter((r) => r.v === 'VERIFIED').length === 4, 'verificationAtServe is recorded per question');
  await rejects(ts.startTestingAttempt(sql, 'u3', g.overrideId, {}, clock.now), /ATTEMPT_OPEN/, 'only one testing attempt at a time');
  const ans: Record<string, string> = {}; view.questions.forEach((q) => { ans[q.versionId] = FULL_ANSWER; });
  const sv = await ts.saveTestingAnswers(sql, 'u3', t.attemptId, ans, 0, cfg, clock.now); check(sv.ok, 'autosave works in a testing session');

  // ---- revocation: blocks new attempts, the started attempt may finish
  const rv = await ts.revokeOverride(sql, dev1, g.overrideId, 'pilot paused by the instructor', clock.now);
  check(rv.inProgressAttempts === 1, 'revocation reports the attempt that is allowed to finish');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_REVOKE'`))[0].n === 1, 'revocation is audited');
  await ts.submitTestingAttempt(sql, 'u3', t.attemptId, cfg, clock.now);
  while ((await runOnce(sql, makeWorkerDeps(cfg, rubricAwareProvider(), { clock: clock.now }))).claimed > 0) { /* drain */ }
  const fin = await ts.finalizeTestingIfReady(sql, t.attemptId, clock.now);
  check(fin.status === 'completed' && fin.percentage === 100, 'the started attempt finishes and is graded after revocation (default policy)');
  await rejects(ts.startTestingAttempt(sql, 'u3', g.overrideId, {}, clock.now), /OVERRIDE_REVOKED/, 'a revoked override cannot start a new attempt');
  const g2 = await ts.grantOverride(sql, dev1, { ...base, maxSessions: 1 }, clock.now);
  await ts.startTestingAttempt(sql, 'u3', g2.overrideId, { seed: 4 }, clock.now);
  check((await sql.query<any>(`SELECT status FROM "TestingOverride" WHERE id=$1`, [g2.overrideId]))[0].status === 'EXHAUSTED', 'using the last allowed session marks the override EXHAUSTED');
  const g3 = await ts.grantOverride(sql, dev1, { ...base, expiresAt: new Date(clock.t + 3600_000) }, clock.now);
  clock.advance(2 * 3600_000);
  await rejects(ts.startTestingAttempt(sql, 'u3', g3.overrideId, {}, clock.now), /OVERRIDE_EXPIRED/, 'an expired override cannot start an attempt');

  // ---- ISOLATION (runtime): the entire testing flow changed no official data
  check(JSON.stringify(await official0()) === snapshot, 'runtime: no CourseExamResult, CourseExamAttempt, AssessmentAttempt, TopicMastery or LearningActivity row was created or changed by testing');
  const fk = await sql.query<any>(`SELECT conrelid::regclass::text t, confrelid::regclass::text r FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace`);
  check(!fk.some((f) => /^"?(CourseExam|ExamAttempt|AssessmentAttempt|TopicMastery|TopicExamResult)/.test(f.t) && /Testing/.test(f.r)), 'database: no official table has a foreign key to a Testing* table');

  // ---- unverified questions can never reach the OFFICIAL exam (service AND database)
  await seedPublished(sql, 'c1', ['t1', 't2'], 2, 1, 'ty');                         // the official exam needs a pool 2x the exam size (8 PS, 4 SA)
  await ce.saveRules(sql, dev1, 'c1', { enabled: true }, clock.now);
  for (const t2 of ['t1', 't2']) for (const d of ['EASY', 'MEDIUM', 'HARD']) await raw.query(`INSERT INTO "AssessmentAttempt"(id,"userId","courseId","topicId",difficulty,"questionIds",status,percentage) VALUES ($1,'u2','c1',$2,$3,'[]','completed',100)`, [Math.random().toString(36).slice(2), t2, d]);
  const off = await ce.startAttempt(sql, 'u2', 'c1', { seed: 9 }, clock.now);
  const used = await sql.query<any>(`SELECT v."verificationStatus" vs FROM "CourseExamAttemptQuestion" aq JOIN "ExamQuestionVersion" v ON v.id=aq."questionVersionId" WHERE aq."attemptId"=$1`, [off.attemptId]);
  check(used.length > 0 && used.every((r) => r.vs === 'VERIFIED'), 'the official exam serves only VERIFIED questions even though unverified ones are listed on a testing override');
  await rejects(raw.query(`INSERT INTO "CourseExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks) VALUES ('forced','${off.attemptId}',77,'${uv[0]}','t1',5)`), /VERIFIED and PUBLISHED/, 'database: a raw insert of an unverified question into an official attempt is rejected');
  // ---- abandoned testing attempts are swept at the deadline (like official attempts)
  const gS = await ts.grantOverride(sql, dev1, { studentId: 'u2', courseId: 'c1', scopeType: 'COURSE_EXAM', reason: 'sweeper check for abandoned attempts', expiresAt: new Date(clock.now().getTime() + 86400000 * 3), maxSessions: 1, unverifiedPolicy: 'NONE' } as any, clock.now);
  const ab = await ts.startTestingAttempt(sql, 'u2', gS.overrideId, { seed: 9 }, clock.now);
  await ts.expireOverdueTesting(sql, cfg, clock.now);
  check((await sql.query<any>(`SELECT status FROM "TestingExamAttempt" WHERE id=$1`, [ab.attemptId]))[0].status === 'in_progress', 'sweeper: an attempt still within its time is left alone');
  clock.advance(48 * 3600_000);
  check((await ts.expireOverdueTesting(sql, cfg, clock.now)) >= 1, 'sweeper: an abandoned testing attempt is submitted after its deadline');
  const abRow = (await sql.query<any>(`SELECT status,"submitReason","autoSubmitted" FROM "TestingExamAttempt" WHERE id=$1`, [ab.attemptId]))[0];
  check(abRow.status === 'grading' && abRow.submitReason === 'deadline' && abRow.autoSubmitted === true, 'sweeper: it moved to grading with reason deadline');
  const jobsBefore = (await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE "testingAttemptId"=$1`, [ab.attemptId]))[0].n;
  check((await ts.expireOverdueTesting(sql, cfg, clock.now)) === 0 && jobsBefore > 0 && (await sql.query<any>(`SELECT count(*)::int n FROM "AnswerGradingJob" WHERE "testingAttemptId"=$1`, [ab.attemptId]))[0].n === jobsBefore, 'sweeper: idempotent (no second submission, grading jobs queued once: ' + jobsBefore + ')');
  void allTrue; void policyOff; void dev2;
});
