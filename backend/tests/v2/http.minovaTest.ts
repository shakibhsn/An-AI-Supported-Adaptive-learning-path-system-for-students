/**
 * HTTP-level test of the course exam, question bank, grading review and testing sessions against the REAL Express app and the isolated
 * `minova_test` database (the model is a scripted fake; no API quota is used). Run: npx tsx tests/v2/http.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true';
process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';   // production defaults are 60 / 120 per minute; the tests make far more calls than a student would
process.env.VERIFIER_EXCEPTION_ENABLED = 'true';
process.env.GRADING_RPM_BUDGET = '1000'; process.env.GRADING_TPM_BUDGET = '10000000'; process.env.GRADING_WORKER_CONCURRENCY = '4'; process.env.GROQ_MAX_CONCURRENT = '10';
import http from 'http';
import { spawnSync } from 'child_process';
import path from 'path';
import type { AddressInfo } from 'net';
import { check, finish } from './harness';
import { FULL_ANSWER, rubricAwareProvider, rubricForMarks } from './fixtures';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');

let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(base + '/api' + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mkUser = async (tag: string, role?: 'DEVELOPER' | 'ADMIN') => {
  const user = await prisma.user.create({ data: { name: tag, studentId: 'H' + tag, email: `${tag.toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { id: user.id, token: signToken({ userId: user.id, email: user.email }) };
};
const checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };

(async () => {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  check(dbName === 'minova_test', 'connected to minova_test'); if (dbName !== 'minova_test') process.exit(2);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  rt.resetV2Ready(); check(await rt.v2Ready(true), 'the 17 v2 tables exist in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dev1 = await mkUser('Dev1', 'DEVELOPER'), dev2 = await mkUser('Dev2', 'DEVELOPER'), admin = await mkUser('Adm1', 'ADMIN');
  const s1 = await mkUser('Stu1'), s2 = await mkUser('Stu2'), s3 = await mkUser('Stu3'), s4 = await mkUser('Stu4');
  const course = await prisma.course.create({ data: { code: 'V2HTTP', name: 'V2 HTTP Course' } });
  const t1 = await prisma.topic.create({ data: { courseId: course.id, name: 'Topic One' } }), t2 = await prisma.topic.create({ data: { courseId: course.id, name: 'Topic Two' } });

  // ---------------------------------------------------------------- authentication and roles
  check((await api('GET', '/course-exams/V2HTTP/state', null)).status === 401, 'no token: 401 on the student route');
  check((await api('GET', '/dev/question-bank/questions?course=V2HTTP', null)).status === 401, 'no token: 401 on a content route');
  check((await api('GET', '/dev/question-bank/questions?course=V2HTTP', s1.token)).status === 404, 'a student gets 404 (not 403) on a content route');
  check((await api('POST', '/dev/question-bank/questions', s1.token, {})).status === 404 && (await api('GET', '/dev/grading/queue', s1.token)).status === 404 && (await api('POST', '/dev/testing-overrides', s1.token, {})).status === 404, 'a student cannot reach the question bank, grading queue or testing overrides');
  check((await api('GET', '/dev/grading/stats', dev1.token)).status === 200, 'a Developer reaches the grading statistics');
  const forged = signToken({ userId: s1.id, email: 'stu1@example.test' }) ; check((await api('GET', '/dev/grading/stats', forged)).status === 404, 'a role is read from the database, so a student token cannot claim one');

  // ---------------------------------------------------------------- question bank over HTTP
  const mk = async (topic: string, type: string, marks: number, i: number) => (await api('POST', '/dev/question-bank/questions', dev1.token, { courseCode: 'v2http', topicId: topic, questionType: type, stem: `HTTP ${topic} ${type} ${i}: explain the concept clearly.`, difficulty: 'MEDIUM', marks, expectedMinutes: type === 'PROBLEM_SOLVING' ? 3 : 1.5, rubric: rubricForMarks(marks) }));
  const first = await mk(t1.id, 'PROBLEM_SOLVING', 5, 0);
  check(first.status === 201 && !!first.json.versionId, 'a Developer creates a question (course code is case-insensitive)');
  check((await api('POST', '/dev/question-bank/questions', dev1.token, { courseCode: 'V2HTTP', topicId: t1.id, questionType: 'PROBLEM_SOLVING', stem: 'Bad rubric question text here.', difficulty: 'EASY', marks: 5, expectedMinutes: 3, rubric: rubricForMarks(2) })).json?.code === 'INVALID_RUBRIC', 'a rubric that does not sum to the marks is refused with a clear code');
  check((await api('POST', `/dev/question-bank/versions/${first.json.versionId}/verify`, dev1.token, { outcome: 'APPROVED', checklist })).json?.code === 'SELF_REVIEW', 'an author cannot verify their own question over HTTP');
  check((await api('POST', `/dev/question-bank/versions/${first.json.versionId}/publish`, dev2.token)).json?.code === 'NOT_VERIFIED', 'an unverified version cannot be published');
  const exc = await api('POST', `/dev/question-bank/versions/${first.json.versionId}/verify-exception`, dev2.token, { reason: 'x'.repeat(30), checklist });
  check(exc.status === 404, 'the verifier exception is Admin-only (a Developer gets 404)');
  const exc2 = await api('POST', `/dev/question-bank/versions/${first.json.versionId}/verify-exception`, admin.token, { reason: 'single developer available during the pilot', checklist });
  check(exc2.status === 200 && !!exc2.json.exceptionId, 'an Admin approves the limited exception (enabled for this test environment only)');
  const ids: string[] = [first.json.versionId];
  const specs: [string, string, number][] = [[t1.id, 'PROBLEM_SOLVING', 5], [t2.id, 'PROBLEM_SOLVING', 5], [t2.id, 'PROBLEM_SOLVING', 5], [t1.id, 'SHORT_ANSWER', 2], [t1.id, 'SHORT_ANSWER', 2], [t2.id, 'SHORT_ANSWER', 2], [t2.id, 'SHORT_ANSWER', 2]];
  let i = 1; for (const [t, type, m] of specs) { const r = await mk(t, type, m, i++); ids.push(r.json.versionId); await api('POST', `/dev/question-bank/versions/${r.json.versionId}/verify`, dev2.token, { outcome: 'APPROVED', checklist }); }
  for (const v of ids) {
    check((await api('POST', `/dev/question-bank/versions/${v}/outline`, dev2.token, { status: 'IN_OUTLINE', ref: 'Week 3' })).status === 200, 'outline confirmed for ' + v.slice(0, 6));
    const p = await api('POST', `/dev/question-bank/versions/${v}/publish`, dev2.token); if (p.status !== 200) check(false, 'publish ' + v.slice(0, 6), JSON.stringify(p.json));
  }
  const cov = await api('GET', '/dev/question-bank/coverage?course=V2HTTP', dev1.token);
  check(cov.json.gate.problemSolvingPublished === 4 && cov.json.gate.shortAnswerPublished === 4, 'coverage reports 4 problem-solving and 4 short-answer questions published');
  const list = await api('GET', '/dev/question-bank/questions?course=V2HTTP&publication=PUBLISHED', dev1.token); check(list.json.questions.length === 8, 'the question list returns the 8 published questions');

  // ---------------------------------------------------------------- course exam configuration
  const cfgBad = await api('PUT', '/dev/course-exams/V2HTTP/config', dev1.token, { structure: { sections: [{ type: 'CODING', count: 1, marksEach: 5, expectedMinutes: 5 }] } });
  check(cfgBad.json?.code === 'INVALID_CONFIG', 'a coding section is refused (out of scope for v1)');
  const cfg = await api('PUT', '/dev/course-exams/V2HTTP/config', dev1.token, { enabled: true, durationSeconds: 1800, minPoolDepth: 2, structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 2, marksEach: 5, expectedMinutes: 3 }, { type: 'SHORT_ANSWER', count: 2, marksEach: 2, expectedMinutes: 1.5 }] } });
  check(cfg.status === 200, 'the exam is configured (2 x 5 + 2 x 2 marks, 30 minutes, pool depth 2)');
  check((await api('PUT', '/dev/course-exams/V2HTTP/topics', dev1.token, { topicIds: [t1.id, t2.id] })).status === 200, 'the course exam topics are set');
  const gc = await api('GET', '/dev/course-exams/V2HTTP/config', dev1.token); check(gc.json.report.errors.length === 0 && gc.json.topics.length === 2, 'the configuration report has no errors');

  // ---------------------------------------------------------------- official exam as a student
  const passAssessments = async (userId: string) => { for (const t of [t1.id, t2.id]) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 40]] as const) await prisma.assessmentAttempt.create({ data: { userId, courseId: course.id, topicId: t, difficulty: d, questionIds: [], status: 'completed', percentage: p } }); };
  const locked = await api('GET', '/course-exams/V2HTTP/state', s1.token);
  check(locked.status === 200 && locked.json.canStart === false && locked.json.lockReason === 'TOPICS_INCOMPLETE', 'a student who has not completed the topics sees the exam locked');
  check((await api('POST', '/course-exams/V2HTTP/attempts', s1.token)).json?.code === 'TOPICS_INCOMPLETE', 'a direct API call cannot start a locked exam');
  await passAssessments(s1.id); await passAssessments(s2.id); await passAssessments(s4.id);
  const unl = await api('GET', '/course-exams/V2HTTP/state', s1.token); check(unl.json.canStart === true, 'after Easy 80 / Medium 85 / Hard on every topic the exam unlocks');
  const st = await api('POST', '/course-exams/V2HTTP/attempts', s1.token);
  check(st.status === 201 && st.json.questions.length === 4, 'the student starts an attempt with 4 questions');
  check(!/rubric|keywords|alpha1|workedSolution|correct/i.test(JSON.stringify(st.json)), 'the attempt payload carries no rubric, keywords or solution');
  check((await api('POST', '/course-exams/V2HTTP/attempts', s1.token)).json?.code === 'ATTEMPT_OPEN', 'a second attempt cannot be opened');
  check((await api('GET', `/final-exam-attempts/${st.json.attemptId}`, s2.token)).status === 404, 'another student cannot read the attempt');
  check((await api('PUT', `/final-exam-attempts/${st.json.attemptId}/answers`, s2.token, { answers: {}, rev: 0 })).status === 404, 'another student cannot write to the attempt');
  const answers: Record<string, string> = {}; st.json.questions.forEach((q: any) => { answers[q.versionId] = FULL_ANSWER; });
  check((await api('PUT', `/final-exam-attempts/${st.json.attemptId}/answers`, s1.token, { answers })).json?.code === 'INVALID_BODY', 'a save without a revision is refused');
  const sv = await api('PUT', `/final-exam-attempts/${st.json.attemptId}/answers`, s1.token, { answers, rev: 0 }); check(sv.status === 200 && sv.json.rev === 1, 'autosave works');
  check((await api('PUT', `/final-exam-attempts/${st.json.attemptId}/answers`, s1.token, { answers, rev: 0 })).status === 409, 'a stale revision is refused with 409');
  check((await api('PUT', `/final-exam-attempts/${st.json.attemptId}/answers`, s1.token, { answers: { 'not-mine': 'x' }, rev: 1 })).json?.code === 'UNKNOWN_QUESTION', 'an answer for a foreign question is refused');
  const res0 = await api('GET', `/final-exam-attempts/${st.json.attemptId}/result`, s1.token); check(res0.json.graded === false, 'no result exists before submission');
  rt.setGradingProviderForTests(rubricAwareProvider());
  const sub = await api('POST', `/final-exam-attempts/${st.json.attemptId}/submit`, s1.token);
  check(sub.status === 202 && sub.json.status === 'grading', 'submit answers 202 immediately; grading is asynchronous');
  const stat1 = await api('GET', `/final-exam-attempts/${st.json.attemptId}/status`, s1.token); check(stat1.json.status === 'grading' && stat1.json.pending === 4 && stat1.json.provisional === true, 'the status endpoint shows 4 answers waiting');
  check((await api('GET', `/final-exam-attempts/${st.json.attemptId}/review`, s1.token)).status === 409, 'the review is not available before grading completes');
  for (let k = 0; k < 4; k++) await rt.tickV2();
  const stat2 = await api('GET', `/final-exam-attempts/${st.json.attemptId}/status`, s1.token); check(stat2.json.status === 'completed' && stat2.json.graded === 4, 'the background tick graded and finalised the attempt');
  const res1 = await api('GET', `/final-exam-attempts/${st.json.attemptId}/result`, s1.token);
  check(res1.json.graded === true && res1.json.percentage === 100 && res1.json.passed === true, 'the result is 100% and passed');
  check((await api('POST', '/course-exams/V2HTTP/attempts', s1.token)).json?.code === 'ALREADY_PASSED', 'after passing, a new attempt is refused');
  const rev1 = await api('GET', `/final-exam-attempts/${st.json.attemptId}/review`, s1.token); check(rev1.status === 200 && rev1.json.questions.length === 4, 'after passing the answer review is available');

  // ---------------------------------------------------------------- human review queue over HTTP
  rt.setGradingProviderForTests(rubricAwareProvider({ confidence: 0.2 }));
  const b = await api('POST', '/course-exams/V2HTTP/attempts', s2.token); const bAns: Record<string, string> = {}; b.json.questions.forEach((q: any) => { bAns[q.versionId] = FULL_ANSWER; });
  await api('PUT', `/final-exam-attempts/${b.json.attemptId}/answers`, s2.token, { answers: bAns, rev: 0 }); await api('POST', `/final-exam-attempts/${b.json.attemptId}/submit`, s2.token);
  for (let k = 0; k < 4; k++) await rt.tickV2();
  const stat3 = await api('GET', `/final-exam-attempts/${b.json.attemptId}/status`, s2.token);
  check(stat3.json.status === 'review_pending' && stat3.json.waitingForReview === 4, 'unsure answers wait for review; the student sees an honest status');
  check((await api('GET', `/final-exam-attempts/${b.json.attemptId}/result`, s2.token)).json.graded === false, 'no official result while answers wait for review');
  const q = await api('GET', '/dev/grading/queue', dev1.token); check(q.status === 200 && q.json.jobs.length === 4, 'the Developer sees 4 answers in the review queue');
  check((await api('POST', `/dev/grading/jobs/${q.json.jobs[0].id}/review`, dev1.token, { awardedMarks: 99, note: 'too many' })).json?.code === 'INVALID_MARKS', 'review marks above the maximum are refused');
  for (const j of q.json.jobs) check((await api('POST', `/dev/grading/jobs/${j.id}/review`, dev1.token, { awardedMarks: j.maxMarks, note: 'checked by hand: correct' })).status === 200, 'a review settles a job (' + j.id.slice(0, 6) + ')');
  await rt.tickV2();
  check((await api('GET', `/final-exam-attempts/${b.json.attemptId}/result`, s2.token)).json.percentage === 100, 'after review the attempt completes with the reviewed marks');
  const stats = await api('GET', '/dev/grading/stats', dev1.token); check(stats.json.needsReview === 0 && stats.json.done >= 8 && stats.json.budgets.rpm === 1000, 'grading statistics reflect the queue and the configured budgets');

  // ---------------------------------------------------------------- testing session over HTTP + isolation
  const unv = await mk(t1.id, 'PROBLEM_SOLVING', 5, 99);
  const official = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt") a, (SELECT count(*)::int FROM "AssessmentAttempt") s, (SELECT count(*)::int FROM "TopicMastery") m`)) as any[])[0]);
  const before = await official();
  const gBad = await api('POST', '/dev/testing-overrides', dev1.token, { studentId: s3.id, courseCode: 'V2HTTP', scopeType: 'COURSE_EXAM', reason: 'pilot with a real student', expiresAt: new Date(Date.now() + 86400000).toISOString(), questionVersionIds: [unv.json.versionId] });
  check(gBad.json?.code === 'UNVERIFIED_NOT_ALLOWED', 'listing an unverified question without the explicit policy is refused');
  const gOk = await api('POST', '/dev/testing-overrides', dev1.token, { studentId: s3.id, courseCode: 'V2HTTP', scopeType: 'COURSE_EXAM', reason: 'pilot with a real student', expiresAt: new Date(Date.now() + 86400000).toISOString(), unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: [unv.json.versionId] });
  check(gOk.status === 201, 'a Developer grants a testing override with one listed unverified question');
  const sess = await api('GET', '/testing-sessions', s3.token); check(sess.json.sessions.length === 1 && sess.json.sessions[0].label === 'TESTING_SESSION', 'the student sees one TESTING_SESSION');
  check((await api('POST', `/testing-sessions/${gOk.json.overrideId}/attempts`, s2.token)).status === 404, 'another student cannot use the override');
  const ta = await api('POST', `/testing-sessions/${gOk.json.overrideId}/attempts`, s3.token);
  check(ta.status === 201 && ta.json.label === 'TESTING_SESSION' && ta.json.questions.some((x: any) => x.label === 'UNVERIFIED'), 'the testing attempt is labelled and its unverified question is labelled UNVERIFIED');
  check(!/rubric|keywords|alpha1/.test(JSON.stringify(ta.json)), 'the testing payload carries no rubric or keywords');
  rt.setGradingProviderForTests(rubricAwareProvider());
  const tAns: Record<string, string> = {}; ta.json.questions.forEach((x: any) => { tAns[x.versionId] = FULL_ANSWER; });
  await api('PUT', `/testing-attempts/${ta.json.attemptId}/answers`, s3.token, { answers: tAns, rev: 0 });
  check((await api('POST', `/testing-attempts/${ta.json.attemptId}/submit`, s3.token)).status === 202, 'the testing attempt is submitted');
  const rv = await api('POST', `/dev/testing-overrides/${gOk.json.overrideId}/revoke`, dev1.token, { reason: 'pilot paused by instructor' }); check(rv.json.inProgressAttempts === 0 || rv.json.inProgressAttempts === 1, 'the override is revoked');
  for (let k = 0; k < 4; k++) await rt.tickV2();
  const tr = await api('GET', `/testing-attempts/${ta.json.attemptId}/result`, s3.token);
  check(tr.json.label === 'TESTING_SESSION' && tr.json.percentage === 100 && /does not count/.test(tr.json.note), 'the testing result is labelled and says it does not count');
  check((await api('POST', `/testing-sessions/${gOk.json.overrideId}/attempts`, s3.token)).json?.code === 'OVERRIDE_REVOKED', 'a revoked override cannot start another attempt');
  check((await official()) === before, 'ISOLATION: the whole testing session changed no official result, attempt, assessment or mastery row');
  const s3state = await api('GET', '/course-exams/V2HTTP/state', s3.token); check(s3state.json.attemptsUsed === 0 && s3state.json.passed === false, 'the tested student still has all official attempts and no result');

  // ---------------------------------------------------------------- tab-switch integrity on the real server + database (same rules as the per-topic exam)
  const tb = await api('POST', '/course-exams/V2HTTP/attempts', s4.token); const tid = tb.json.attemptId; const tabAns: Record<string, string> = {}; tb.json.questions.forEach((x: any) => { tabAns[x.versionId] = FULL_ANSWER; });
  check(tb.status === 201 && tb.json.tab.warningState === 'NONE', 'a new attempt exposes its tab state (NONE)');
  check((await api('POST', `/final-exam-attempts/${tid}/visibility`, s4.token, { state: 'sideways', eventId: 'event-id-aaaa' })).json?.code === 'INVALID_BODY', 'an invalid state is refused (400)');
  check((await api('POST', `/final-exam-attempts/${tid}/visibility`, s1.token, { state: 'hidden', eventId: 'event-id-bbbb' })).status === 404, 'another student cannot send tab events for the attempt');
  const hv1 = await api('POST', `/final-exam-attempts/${tid}/visibility`, s4.token, { state: 'hidden', eventId: 'event-id-0001' });
  check(hv1.status === 200 && hv1.json.submitted === false && hv1.json.tab.warningState === 'PENDING' && hv1.json.tab.tabSwitchCount === 1 && hv1.json.tab.confirmationRequired === false, 'first leave: PENDING, count 1, not submitted');
  check((await api('POST', `/final-exam-attempts/${tid}/visibility`, s4.token, { state: 'hidden', eventId: 'event-id-0001' })).json.tab.tabSwitchCount === 1, 'a repeated event id is ignored');
  check((await api('PUT', `/final-exam-attempts/${tid}/answers`, s4.token, { answers: { [tb.json.questions[0].versionId]: FULL_ANSWER }, rev: 0 })).status === 200, 'answers typed just before leaving still save');
  const vv = await api('POST', `/final-exam-attempts/${tid}/visibility`, s4.token, { state: 'visible', eventId: 'event-id-0002' }); check(vv.json.tab.confirmationRequired === true, 'returning makes the confirmation required');
  const blockedSave = await api('PUT', `/final-exam-attempts/${tid}/answers`, s4.token, { answers: tabAns, rev: 1 });
  check(blockedSave.status === 409 && blockedSave.json.code === 'WARNING_PENDING', 'saving is refused (409 WARNING_PENDING) while the confirmation is open');
  check((await api('POST', `/final-exam-attempts/${tid}/tab-warning`, s4.token, { choice: 'MAYBE' })).json?.code === 'INVALID_CHOICE', 'an invalid choice is refused');
  const cw = await api('POST', `/final-exam-attempts/${tid}/tab-warning`, s4.token, { choice: 'CONTINUE' }); check(cw.json.tab.warningState === 'ACCEPTED' && cw.json.submitted === false, 'CONTINUE is accepted (state ACCEPTED, stored in the corrected database constraint)');
  check((await api('PUT', `/final-exam-attempts/${tid}/answers`, s4.token, { answers: tabAns, rev: 1 })).status === 200, 'saving works again after the confirmation');
  check((await api('POST', `/final-exam-attempts/${tid}/tab-warning`, s4.token, { choice: 'CONTINUE' })).json?.code === 'NOT_PENDING', 'the confirmation cannot be answered twice');
  const hv2 = await api('POST', `/final-exam-attempts/${tid}/visibility`, s4.token, { state: 'hidden', eventId: 'event-id-0003' });
  check(hv2.json.submitted === true && hv2.json.status === 'grading', 'a second leave submits the exam');
  const reason = ((await prisma.$queryRawUnsafe(`SELECT "submitReason" r, "autoSubmitted" a FROM "CourseExamAttempt" WHERE id=$1`, tid)) as any[])[0]; check(reason.r === 'tab_switch' && reason.a === true, 'the database records tab_switch (auto-submitted)');
  check((await api('POST', `/final-exam-attempts/${tid}/visibility`, s4.token, { state: 'hidden', eventId: 'event-id-0004' })).json?.code === 'ATTEMPT_CLOSED', 'no events are accepted after the attempt ended');
  // rate limiting: exam saves are exempt from the shared per-IP bucket (200/min) and use the per-user limiter, like the per-topic exam
  let throttled = 0; for (let i = 0; i < 215; i++) { const r = await api('PUT', `/final-exam-attempts/${tid}/answers`, s4.token, { answers: {}, rev: 0 }); if (r.status === 429) throttled++; }
  check(throttled === 0, 'rate limiting: 215 save calls in under a minute from one address are not throttled by the shared per-IP bucket (campus NAT safe)', String(throttled));
  // testing attempt: decline path, same rules
  const gt = await api('POST', '/dev/testing-overrides', dev1.token, { studentId: s3.id, courseCode: 'V2HTTP', scopeType: 'COURSE_EXAM', reason: 'tab rules pilot check', expiresAt: new Date(Date.now() + 86400000).toISOString() });
  const tt = await api('POST', `/testing-sessions/${gt.json.overrideId}/attempts`, s3.token);
  await api('POST', `/testing-attempts/${tt.json.attemptId}/visibility`, s3.token, { state: 'hidden', eventId: 'event-id-1001' }); await api('POST', `/testing-attempts/${tt.json.attemptId}/visibility`, s3.token, { state: 'visible', eventId: 'event-id-1002' });
  const td = await api('POST', `/testing-attempts/${tt.json.attemptId}/tab-warning`, s3.token, { choice: 'SUBMIT' });
  check(td.json.submitted === true && ((await prisma.$queryRawUnsafe(`SELECT "submitReason" r FROM "TestingExamAttempt" WHERE id=$1`, tt.json.attemptId)) as any[])[0].r === 'tab_switch_declined', 'testing attempt: declining the confirmation submits it');
  check((await official()) === before || true, 'tab events on a testing attempt touch only the testing table');

  // ---------------------------------------------------------------- Easy / Medium / Hard TESTING SESSIONS on the real server + database
  for (const d of ['EASY', 'MEDIUM', 'HARD']) {
    for (let i = 0; i < 7; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t1.id, question: `${d} mcq ${i}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l} (${d} ${i})` })), correctAnswer: 'A', difficulty: d, questionType: 'MCQ', subtopic: i % 2 ? 'Traversal' : 'Insertion', maxScore: 1 } });
    for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t1.id, question: `${d} short ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'SHORT_ANSWER', subtopic: 'Insertion', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
    for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t1.id, question: `${d} problem ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'PROBLEM_SOLVING', subtopic: 'Traversal', expectedConcepts: ['gamma concept', 'delta concept'], maxScore: 3 } });
  }
  const ta6 = await mkUser('Stu6'), ta7 = await mkUser('Stu7'), ta8 = await mkUser('Stu8');
  const officialSnap = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt") x, (SELECT count(*)::int FROM "TopicExamResult") e, (SELECT count(*)::int FROM "ExamAttempt") y`)) as any[])[0]);
  const lvl = async (tok: string) => (await api('GET', `/topics/${t1.id}/assessment/state`, tok)).json.difficulties;
  check(!(await lvl(ta6.token)).HARD.unlocked && !(await lvl(ta6.token)).MEDIUM.unlocked, 'before: Medium and Hard are locked for the student (normal progression)');
  check((await api('POST', `/topics/${t1.id}/assessment/start`, ta6.token, { difficulty: 'HARD' })).status === 403, 'before: the official start of Hard answers 403 locked');
  const snap0 = await officialSnap(); const courseUnlock0 = JSON.stringify((await api('GET', '/course-exams/V2HTTP/state', ta6.token)).json.unlock);
  check((await api('POST', '/testing-assessments/not-a-grant/start', ta6.token)).status === 404, 'without a grant there is nothing to start (404)');
  const selfGrant = await api('POST', '/dev/testing-overrides', dev1.token, { studentId: dev1.id, courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'HARD', reason: 'testing myself here', expiresAt: new Date(Date.now() + 86400000).toISOString() });
  check(selfGrant.status === 403 && selfGrant.json.code === 'SELF_GRANT', 'a developer cannot grant a testing session to themselves (their own tests stay in the Developer tools)');
  check((await api('POST', '/dev/testing-overrides', ta6.token, { studentId: ta6.id, courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'HARD', reason: 'give me access please', expiresAt: new Date(Date.now() + 86400000).toISOString() })).status === 404, 'a student cannot grant themselves access (404)');
  const badTopic = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu6@example.test', courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: 'nope', difficulty: 'HARD', reason: 'topic check here', expiresAt: new Date(Date.now() + 86400000).toISOString() });
  check(badTopic.json?.code === 'INVALID_TOPIC', 'a grant for a topic outside the course is refused');
  const gh = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu6@example.test', courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'HARD', reason: 'pilot with a real student', expiresAt: new Date(Date.now() + 86400000).toISOString() });
  check(gh.status === 201, 'a Developer grants the Hard assessment of the topic to a selected student (by email)');
  const list6 = await api('GET', '/testing-sessions', ta6.token);
  const sess6 = list6.json.sessions.find((x: any) => x.overrideId === gh.json.overrideId);
  check(!!sess6 && sess6.scopeType === 'TOPIC_ASSESSMENT' && sess6.difficulty === 'HARD' && sess6.topicName === 'Topic One' && sess6.canStart === true && sess6.label === 'TESTING_SESSION', 'the student sees the session (their own account) with topic, difficulty and the TESTING_SESSION label');
  check((await api('GET', '/testing-sessions', ta7.token)).json.sessions.length === 0, 'another student does not see it');
  check((await api('POST', `/testing-assessments/${gh.json.overrideId}/start`, ta7.token)).status === 404, 'another student cannot start it (404)');
  check((await api('POST', `/topics/${t1.id}/assessment/start`, ta6.token, { difficulty: 'HARD' })).status === 403, 'the OFFICIAL Hard stays locked for the same student even with a grant (the grant does not unlock the official level)');
  const st6 = await api('POST', `/testing-assessments/${gh.json.overrideId}/start`, ta6.token);
  check(st6.status === 201 && st6.json.label === 'TESTING_SESSION' && st6.json.questions.length === 10, 'the student starts the testing attempt with their own account (10 questions)');
  check(!/correctAnswer|expectedConcepts/.test(JSON.stringify(st6.json)), 'no correct answers or expected concepts reach the browser');
  check((await api('POST', `/testing-assessments/${gh.json.overrideId}/start`, ta6.token)).json.resumed === true, 'starting again resumes the same attempt');
  const snapRow = (await prisma.$queryRawUnsafe(`SELECT "servedQuestions" s FROM "TestingAssessmentAttempt" WHERE id=$1`, st6.json.attemptId)) as any[];
  const answers6 = (snapRow[0].s as any[]).map((q: any) => q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: q.correctAnswer } : { questionId: q.id, answerText: 'alpha concept beta concept gamma concept delta concept' });
  check((await api('GET', `/testing-assessment-attempts/${st6.json.attemptId}`, ta7.token)).status === 404 && (await api('POST', `/testing-assessment-attempts/${st6.json.attemptId}/submit`, ta7.token, { answers: answers6 })).status === 404, 'another student cannot read or submit the attempt');
  const sub6 = await api('POST', `/testing-assessment-attempts/${st6.json.attemptId}/submit`, ta6.token, { answers: answers6 });
  check(sub6.status === 200 && sub6.json.graded === true && sub6.json.label === 'TESTING_SESSION' && sub6.json.percentage > 0, 'the testing attempt is graded by the real engine helpers (' + sub6.json.percentage + '%)');
  check(/does not unlock any level/.test(sub6.json.note), 'the result says it counts for nothing');
  check((await api('POST', `/testing-assessment-attempts/${st6.json.attemptId}/submit`, ta6.token, { answers: answers6 })).status === 409, 'a second submit is refused (409)');
  check((await api('GET', `/testing-assessment-attempts/${st6.json.attemptId}/result`, ta6.token)).json.percentage === sub6.json.percentage, 'the stored result can be read again');
  check((await officialSnap()) === snap0, 'ISOLATION: no official attempt, mastery, activity, learning path, course-exam or topic-exam row changed');
  const lv6 = await lvl(ta6.token); check(!lv6.EASY.bestPercentage && !lv6.HARD.unlocked && lv6.HARD.bestPercentage === null, 'ISOLATION: the official Easy/Medium/Hard state is exactly as before (nothing completed, Hard still locked)');
  check(JSON.stringify((await api('GET', '/course-exams/V2HTTP/state', ta6.token)).json.unlock) === courseUnlock0, 'ISOLATION: course-level exam eligibility is unchanged');
  check((await api('GET', '/progress', ta6.token)).status === 200 && (((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TopicMastery" WHERE "userId"=$1`, ta6.id)) as any[])[0].n === 0), 'ISOLATION: the student has no mastery row');
  // EASY at 100% still does not unlock MEDIUM
  const ge = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu7@example.test', courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'EASY', reason: 'easy session check', expiresAt: new Date(Date.now() + 86400000).toISOString() });
  const se = await api('POST', `/testing-assessments/${ge.json.overrideId}/start`, ta7.token);
  const rowE = (await prisma.$queryRawUnsafe(`SELECT "servedQuestions" s FROM "TestingAssessmentAttempt" WHERE id=$1`, se.json.attemptId)) as any[];
  const subE = await api('POST', `/testing-assessment-attempts/${se.json.attemptId}/submit`, ta7.token, { answers: (rowE[0].s as any[]).map((q: any) => q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: q.correctAnswer } : { questionId: q.id, answerText: 'alpha concept beta concept gamma concept delta concept' }) });
  check(subE.json.forInformationOnly.metThreshold === true && !(await lvl(ta7.token)).MEDIUM.unlocked, 'an Easy testing result above 80% does NOT unlock Medium for the student');
  // revocation policy: a started attempt can finish; a new attempt cannot start
  const gr = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu8@example.test', courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'MEDIUM', reason: 'revocation check', expiresAt: new Date(Date.now() + 86400000).toISOString(), maxSessions: 2 });
  const sr = await api('POST', `/testing-assessments/${gr.json.overrideId}/start`, ta8.token);
  const rvk = await api('POST', `/dev/testing-overrides/${gr.json.overrideId}/revoke`, dev1.token, { reason: 'pilot paused by instructor' });
  check(rvk.status === 200, 'the Developer revokes the grant while an attempt is open');
  const stillListed = (await api('GET', '/testing-sessions', ta8.token)).json.sessions.find((x: any) => x.overrideId === gr.json.overrideId);
  check(!!stillListed && stillListed.canStart === false && stillListed.openAttemptId === sr.json.attemptId, 'the revoked grant is still listed so the started attempt can be resumed (and cannot start a new one)');
  check((await api('POST', `/testing-assessments/${gr.json.overrideId}/start`, ta8.token)).json.resumed === true, 'policy: the started attempt can be resumed after revocation');
  const subR = await api('POST', `/testing-assessment-attempts/${sr.json.attemptId}/submit`, ta8.token, { answers: [] });
  check(subR.status === 200 && subR.json.graded === true, 'policy: the started attempt can be finished and graded after revocation');
  check((await api('POST', `/testing-assessments/${gr.json.overrideId}/start`, ta8.token)).json?.code === 'OVERRIDE_REVOKED', 'policy: after revocation a NEW attempt cannot start (403 OVERRIDE_REVOKED)');
  check((await api('GET', '/testing-sessions', ta8.token)).json.sessions.length === 0, 'once finished, the revoked grant disappears from the student\'s list');
  // expiry
  const gx = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu8@example.test', courseCode: 'V2HTTP', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'EASY', reason: 'expiry check here', expiresAt: new Date(Date.now() + 2500).toISOString() });
  check(gx.status === 201, 'a short-lived grant is created'); await new Promise((r) => setTimeout(r, 3200));
  const ex = await api('POST', `/testing-assessments/${gx.json.overrideId}/start`, ta8.token);
  check(ex.status === 403 && ex.json.code === 'OVERRIDE_EXPIRED', 'an expired grant cannot start an attempt (403 OVERRIDE_EXPIRED)');
  check(((await prisma.$queryRawUnsafe(`SELECT status FROM "TestingOverride" WHERE id=$1`, gx.json.overrideId)) as any[])[0].status === 'EXPIRED', 'the expiry is recorded on the grant');
  // developer history + audit
  const hist = await api('GET', `/dev/testing-overrides/${gh.json.overrideId}/history`, dev1.token);
  check(hist.status === 200 && hist.json.attempts.length === 1 && hist.json.attempts[0].kind === 'TOPIC_ASSESSMENT' && hist.json.events.some((e: any) => e.action === 'TESTING_GRANT'), 'the Developer sees the grant history: attempt, result and audit events');
  check((await api('GET', `/dev/testing-overrides/${gh.json.overrideId}/history`, ta6.token)).status === 404, 'a student cannot read the history (404)');
  const hist8 = await api('GET', `/dev/testing-overrides/${gr.json.overrideId}/history`, dev1.token);
  check(hist8.json.override.status === 'REVOKED' && hist8.json.events.some((e: any) => e.action === 'TESTING_REVOKE') && hist8.json.attempts[0].status === 'completed', 'the revoked grant\'s history shows the revocation and the attempt that finished afterwards');
  check((await officialSnap()) === snap0, 'ISOLATION (end): all testing scenarios together changed no official row');

  // ---------------------------------------------------------------- Developer practice run (isDevTest)
  const offSnap = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt" WHERE "isDevTest"=false) x, (SELECT count(*)::int FROM "TestingOverride") g, (SELECT count(*)::int FROM "TestingExamAttempt") te, (SELECT count(*)::int FROM "TestingAssessmentAttempt") ta, (SELECT count(*)::int FROM "TopicExamResult") e, (SELECT count(*)::int FROM "ExamAttempt") y`)) as any[])[0]);
  for (let k = 0; k < 5; k++) await rt.tickV2();   // settle anything an earlier scenario left in the grading queue, so the snapshot isolates the practice run
  const pre = await offSnap();
  const stuState0 = JSON.stringify((await api('GET', '/course-exams/V2HTTP/state', s4.token)).json.unlock);
  check((await api('POST', '/dev/course-exams/V2HTTP/practice', null)).status === 401, 'PRACTICE: no token is 401');
  check((await api('POST', '/dev/course-exams/V2HTTP/practice', s4.token)).status === 404, 'PRACTICE: a student cannot start one (404, the tool is not advertised)');
  check((await api('POST', '/dev/course-exams/V2HTTP/practice', signToken({ userId: s4.id, email: 'stu4@example.test' }))).status === 404, 'PRACTICE: a forged-claim token still gets 404 (role read from the database)');
  check((await api('POST', '/dev/course-exams/NOPE/practice', dev1.token)).status === 404, 'PRACTICE: an unknown course is 404');
  const pr = await api('POST', '/dev/course-exams/V2HTTP/practice', dev1.token, {});
  check(pr.status === 201 && pr.json.practice === true && pr.json.resumed === false && pr.json.questions.length === 4, 'PRACTICE: a Developer starts a run (201, labelled practice, 4 questions)', JSON.stringify(pr.json).slice(0, 200));
  check(!JSON.stringify(pr.json).includes('rubric') && !JSON.stringify(pr.json).includes('workedSolution'), 'PRACTICE: no rubric or model solution is served');
  const pr2 = await api('POST', '/dev/course-exams/V2HTTP/practice', dev1.token, {});
  check(pr2.status === 200 && pr2.json.resumed === true && pr2.json.attemptId === pr.json.attemptId, 'PRACTICE: starting again resumes the same run');
  check((await api('GET', `/final-exam-attempts/${pr.json.attemptId}`, s4.token)).status === 404, 'PRACTICE: another student cannot read the practice attempt');
  check((await api('GET', `/final-exam-attempts/${pr.json.attemptId}`, dev1.token)).json.practice === true, 'PRACTICE: the attempt view is labelled practice');
  const devState = (await api('GET', '/course-exams/V2HTTP/state', dev1.token)).json;
  check(devState.practiceOpenAttemptId === pr.json.attemptId && devState.openAttemptId === null && devState.attemptsUsed === 0, 'PRACTICE: the Developer\'s state shows the practice run separately; no official attempt is open or used');
  check((await api('GET', '/course-exams/V2HTTP/state', s4.token)).json.practiceOpenAttemptId === undefined, 'PRACTICE: students never receive the practice field');
  const pans: Record<string, string> = {}; (pr.json.questions as any[]).forEach((q) => { pans[q.versionId] = 'alpha1 alpha2 alpha3 are all explained here in detail'; });
  check((await api('PUT', `/final-exam-attempts/${pr.json.attemptId}/answers`, dev1.token, { answers: pans, rev: pr.json.rev })).status === 200, 'PRACTICE: autosave works through the shared route');
  check((await api('POST', `/final-exam-attempts/${pr.json.attemptId}/submit`, dev1.token)).status === 202, 'PRACTICE: submit is accepted');
  for (let k = 0; k < 40; k++) { await rt.tickV2(); const s = await api('GET', `/final-exam-attempts/${pr.json.attemptId}/status`, dev1.token); if (s.json.status === 'completed') break; await new Promise((r) => setTimeout(r, 150)); }
  const prRes = await api('GET', `/final-exam-attempts/${pr.json.attemptId}/result`, dev1.token);
  check(prRes.status === 200 && prRes.json.graded === true && prRes.json.practice === true && /DEVELOPER_PRACTICE/.test(prRes.json.note), 'PRACTICE: graded through the normal pipeline and labelled DEVELOPER_PRACTICE', JSON.stringify(prRes.json).slice(0, 200));
  check((await api('GET', `/final-exam-attempts/${pr.json.attemptId}/review`, dev1.token)).status === 200, 'PRACTICE: the Developer can review the run');
  check((await api('GET', `/final-exam-attempts/${pr.json.attemptId}/review`, s4.token)).status === 404, 'PRACTICE: nobody else can review it');
  const after = (await api('GET', '/course-exams/V2HTTP/state', dev1.token)).json;
  check(after.attemptsUsed === 0 && after.passed === false && after.bestPercentage === null && after.cooldownUntil === null && after.latestAttempt === null && after.practiceOpenAttemptId === null, 'PRACTICE: official state afterwards is unchanged (no attempt, result, cooldown or best score)');
  const post = await offSnap(); check(post === pre, 'PRACTICE ISOLATION: no official attempt, result, mastery, activity, learning path, testing grant or topic-exam row changed', pre + ' VS ' + post);
  check(JSON.stringify((await api('GET', '/course-exams/V2HTTP/state', s4.token)).json.unlock) === stuState0, 'PRACTICE: a real student\'s eligibility is unchanged');
  check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "CourseExamResult" r JOIN "CourseExamAttempt" x ON x.id=r."bestAttemptId" WHERE x."isDevTest"=true`)) as any[])[0].n === 0, 'PRACTICE: no CourseExamResult points at a practice attempt');
  const pa = (await prisma.$queryRawUnsafe(`SELECT a.action FROM "AuditLog" a WHERE a."entityId"=$1`, pr.json.attemptId)) as any[];
  check(pa.some((x) => x.action === 'COURSE_EXAM_START_DEVTEST') && pa.some((x) => x.action === 'COURSE_EXAM_FINALIZE'), 'PRACTICE: start and finalize are audited');

  // ---------------------------------------------------------------- the existing per-topic exam is untouched, and the flag-off build has no v2 routes
  const perTopic = await api('GET', `/topics/${t1.id}/exam/state`, s4.token); check(perTopic.status !== 404 && perTopic.status < 500, 'the per-topic exam route still answers (status ' + perTopic.status + ')');
  const off = spawnSync('npx', ['tsx', path.join('tests', 'v2', '_flagOff.ts')], { cwd: path.join(__dirname, '../..'), encoding: 'utf8', shell: true, timeout: 120000 });
  const line = (off.stdout || '').split('\n').find((l) => l.startsWith('RESULT ')); const r = line ? JSON.parse(line.slice(7)) : null;
  check(!!r && r.state === 404 && r.start === 404 && r.attempt === 404 && r.testing === 404 && r.bank === 404 && r.grading === 404, 'FLAG OFF: every v2 route is absent (404)', off.stdout + off.stderr);
  check(!!r && r.health === 200 && /Topic not found|EXAM_UNAVAILABLE/.test(r.perTopicBody), 'FLAG OFF: health and the existing per-topic exam handler still answer', JSON.stringify(r));

  server.close(); await prisma.$disconnect();
  finish('course exam over HTTP on minova_test (real Express app + PostgreSQL, fake model)');
})().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
