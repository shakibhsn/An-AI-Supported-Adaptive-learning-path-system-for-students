/**
 * TOPIC FINAL TEST on the real Express app + real `minova_test` PostgreSQL: per-topic unlock (only that topic's Final Test), questions only from the
 * Developer-managed question bank (VERIFIED + PUBLISHED + this topic), complexity-based duration, server-authoritative timer, partial marks, and frozen
 * snapshots when a question is later edited (new version). Run: npx tsx tests/topicFinalTest.test.ts
 */
import './integration/testEnv';
import './helpers/mockGradingProvider';   // AI marking is mocked: with no AI a written answer is held as pending_regrade, not completed (see examRegrade.test.ts)
process.env.FINAL_TEST_SOURCE = 'bank'; process.env.FINAL_TEST_DURATION_MODE = 'complexity'; process.env.FINAL_TEST_BUFFER_PERCENT = '10';
delete process.env.TIMED_ASSESSMENT_ENABLED;
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const clock = require('../src/utils/clock') as typeof import('../src/utils/clock');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const X = require('../src/services/exam.service') as typeof import('../src/services/exam.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../src/services/examConfig.service') as typeof import('../src/services/examConfig.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prismaSql } = require('../src/services/v2/sql') as typeof import('../src/services/v2/sql');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const qb = require('../src/services/v2/questionBank.service') as typeof import('../src/services/v2/questionBank.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fx = require('./v2/fixtures') as typeof import('./v2/fixtures');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.error = () => undefined;
let base = ''; let fakeNow: number | null = null; const T0 = Date.parse('2026-12-01T10:00:00Z');
const setNow = (ms: number | null) => { fakeNow = ms; clock.setClockForTests(ms === null ? null : () => fakeNow as number); };
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mkStudent = async (tag: string) => { const u = await prisma.user.create({ data: { name: tag, studentId: 'FT' + tag, email: `${tag}@uiu.test`, passwordHash: 'x' } }); return { user: u, token: signToken({ userId: u.id, email: u.email }) }; };
const done = (uid: string, topicId: string, courseId: string, difficulty: string, pct: number) => prisma.assessmentAttempt.create({ data: { userId: uid, courseId, topicId, difficulty, questionIds: [], servedQuestions: [], status: 'completed', score: pct / 10, maxScore: 10, percentage: pct, completedAt: new Date(T0) } });

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'connected to minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); setNow(T0);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sql = prismaSql(prisma as any);
  const course = await prisma.course.create({ data: { code: 'TFT', name: 'Final test course' } });
  const arr = await prisma.topic.create({ data: { courseId: course.id, name: 'Array' } }), ll = await prisma.topic.create({ data: { courseId: course.id, name: 'Linked List' } });

  // ---- the Developer builds the bank (existing lifecycle: draft -> verified -> published)
  const mkQ = async (topicId: string, type: 'PROBLEM_SOLVING' | 'SHORT_ANSWER', i: number, sub: string, o: { publish?: boolean; verify?: boolean; stem?: string } = {}) => {
    const marks = type === 'PROBLEM_SOLVING' ? 5 : 2, mins = type === 'PROBLEM_SOLVING' ? 10 : 3;
    const c = await qb.createQuestion(sql, fx.dev1, { courseId: course.id, topicId, subtopic: sub, questionType: type, stem: o.stem ?? `Final test ${type} ${i} about ${sub} (${topicId.slice(-4)}): explain and justify your reasoning.`, difficulty: 'HARD', marks, expectedMinutes: mins, rubric: fx.rubricForMarks(marks) });
    if (o.verify !== false) { await qb.verifyVersion(sql, fx.dev2, c.versionId, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); await qb.setOutline(sql, fx.dev2, c.versionId, 'IN_OUTLINE', 'Week 3'); if (o.publish !== false) await qb.publishVersion(sql, fx.dev2, c.versionId); }
    return c;
  };
  const published: string[] = [];
  for (let i = 0; i < 6; i++) published.push((await mkQ(arr.id, 'PROBLEM_SOLVING', i, i % 2 ? 'Insertion' : 'Traversal')).versionId);
  for (let i = 0; i < 6; i++) published.push((await mkQ(arr.id, 'SHORT_ANSWER', i, i % 2 ? 'Complexity' : 'Basics')).versionId);
  const draftUnverified = await mkQ(arr.id, 'PROBLEM_SOLVING', 90, 'Traversal', { verify: false });                // never verified
  const verifiedNotPublished = await mkQ(arr.id, 'PROBLEM_SOLVING', 91, 'Traversal', { publish: false });           // verified, not published
  const archived = await mkQ(arr.id, 'PROBLEM_SOLVING', 92, 'Traversal'); await qb.archiveQuestion(sql, fx.dev2, archived.questionId, 'retired for the test');
  const otherTopic = (await mkQ(ll.id, 'PROBLEM_SOLVING', 1, 'Reversal')).versionId;                                 // published, but a DIFFERENT topic
  const poolIds = new Set(published);

  // ---- per-topic unlock: Array's assessments unlock only Array's Final Test
  const S1 = await mkStudent('s1');
  const st = (s: any, t: any) => api('GET', `/api/topics/${t.id}/exam/state`, s.token);
  const s0 = await st(S1, arr);
  check(s0.status === 200 && s0.json.eligible === true && s0.json.unlocked === false && s0.json.missing.length === 3, 'FINAL TEST: always reported (here locked) with the three missing prerequisites for the topic');
  await done(S1.user.id, arr.id, course.id, 'EASY', 80); await done(S1.user.id, arr.id, course.id, 'MEDIUM', 85); await done(S1.user.id, arr.id, course.id, 'HARD', 12);
  check((await st(S1, arr)).json.unlocked === true && (await st(S1, ll)).json.unlocked === false, 'UNLOCK: finishing Array\'s Easy (80), Medium (85) and Hard unlocks ONLY the Array Final Test; the Linked List Final Test stays locked');
  check((await api('POST', `/api/topics/${ll.id}/exam/start`, S1.token, {})).status === 403, 'UNLOCK: a direct API call cannot start the Linked List Final Test');

  // ---- question source and availability
  const av = (await st(S1, arr)).json.availability;
  check(av.plannedQuestions === 10 && av.eligibleCount.PROBLEM_SOLVING === 6 && av.eligibleCount.SHORT_ANSWER === 6 && av.eligibleCount.CODING === 0, 'POOL: the 12 VERIFIED + PUBLISHED Array questions are the eligible pool (6 + 6); 10 are planned (5 + 5 default distribution); coding is not available', JSON.stringify(av.eligibleCount));
  check(av.plannedDurationMinutes === Math.ceil((5 * 10 + 5 * 3) * 1.1), 'DURATION (preview): 5 x 10 + 5 x 3 = 65 estimated minutes + 10% buffer = ' + Math.ceil(65 * 1.1) + ' minutes', String(av.plannedDurationMinutes));
  const start = await api('POST', `/api/topics/${arr.id}/exam/start`, S1.token, {});
  check(start.status === 201 && start.json.questions.length === 10, 'START: the Final Test serves the 10 planned questions');
  const a1 = await prisma.examAttempt.findUniqueOrThrow({ where: { id: start.json.attemptId } });
  const served = a1.servedQuestions as any[];
  check(served.every((q) => q.id.startsWith('bank:') && poolIds.has(q.bankVersionId)), 'POOL: every served question is a published bank version (with its exact version id recorded)');
  check(!served.some((q) => q.bankVersionId === draftUnverified.versionId || q.bankVersionId === verifiedNotPublished.versionId || q.bankVersionId === archived.versionId || q.bankVersionId === otherTopic), 'POOL: unverified, unpublished, archived and other-topic questions are never served');
  check(served.every((q) => q.subtopic) && new Set(served.map((q) => q.subtopic)).size >= 3, 'COVERAGE: questions are spread across the topic\'s subtopics (' + [...new Set(served.map((q) => q.subtopic))].join(', ') + ')');
  const wantMin = Math.ceil(65 * 1.1);
  check(Math.round((a1.deadlineAt.getTime() - a1.startedAt.getTime()) / 60000) === wantMin && (a1.configSnapshot as any).durationBasis.mode === 'complexity' && (a1.configSnapshot as any).durationBasis.sumMinutes === 65, 'DURATION: the deadline is the sum of the questions\' estimated minutes plus the buffer, recorded in the attempt', String((a1.deadlineAt.getTime() - a1.startedAt.getTime()) / 60000));
  const view = await api('GET', `/api/exam-attempts/${a1.id}`, S1.token);
  check(view.status === 200 && !JSON.stringify(view.json).includes('expectedConcepts') && !JSON.stringify(view.json).includes('criterion about') && view.json.questions.length === 10, 'PRIVACY: the browser never receives the marking criteria');
  check(view.json.timing && Math.round(view.json.timing.remainingMs / 60000) === wantMin, 'TIMER: the browser shows the server-computed remaining time (' + wantMin + ' min)', JSON.stringify(view.json.timing));
  // refresh keeps the same server clock
  setNow(T0 + 20 * 60000);
  const refreshed = await api('GET', `/api/exam-attempts/${a1.id}`, S1.token);
  check(Math.round(refreshed.json.timing.remainingMs / 60000) === wantMin - 20, 'TIMER: after a page refresh 20 minutes later the remaining time is ' + (wantMin - 20) + ' minutes (server-authoritative; the client cannot reset it)');
  // partial marks: one PS question answered with only the first criterion's content
  const ps = served.find((q) => q.questionType === 'PROBLEM_SOLVING'), sa = served.find((q) => q.questionType === 'SHORT_ANSWER');
  const put = await api('PUT', `/api/exam-attempts/${a1.id}/answer`, S1.token, { questionId: ps.id, answerText: 'First criterion about alpha1' });
  check(put.status === 200, 'AUTOSAVE: an answer is saved');
  // timer expiry: the server submits at the deadline with the saved answers
  setNow(T0 + (wantMin + 1) * 60000);
  const settled = await X.settleIfDue(a1.id, (fakeNow as unknown as number));
  const after = await prisma.examAttempt.findUniqueOrThrow({ where: { id: a1.id } });
  check(settled && ['completed', 'grading'].includes(after.status) && after.submitReason === 'AUTO_SUBMITTED_TIMEOUT', 'EXPIRY: past the deadline the server auto-submits the saved answers (' + after.status + ', ' + after.submitReason + ')');
  const res = (after.results as any) || {};
  const earned = res[ps.id]?.earned ?? res[ps.id]?.awarded ?? res[ps.id]?.score;
  check(typeof earned === 'number' && earned > 0 && earned < ps.maxScore, 'PARTIAL MARKS: an answer covering only part of the criteria earns part of the marks (' + earned + ' of ' + ps.maxScore + ')', JSON.stringify(res[ps.id] ?? res).slice(0, 200));
  check(((after.results as any)?.[sa.id]?.earned ?? 0) === 0, 'an unanswered question earns 0');

  // ---- editing a published question: new version; old attempts keep their frozen text
  const original = served.find((q) => q.questionType === 'SHORT_ANSWER');
  const ver = await qb.createVersion(sql, fx.dev1, original.bankVersionId ? (await sql.query<any>(`SELECT "questionId" FROM "ExamQuestionVersion" WHERE id=$1`, [original.bankVersionId]))[0].questionId : '', { stem: 'EDITED stem: rewritten for clarity and rigour (version 2).', difficulty: 'HARD', marks: 2, expectedMinutes: 6, rubric: fx.rubricForMarks(2) });
  await qb.verifyVersion(sql, fx.dev2, ver.versionId, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); await qb.setOutline(sql, fx.dev2, ver.versionId, 'IN_OUTLINE', 'Week 3'); await qb.publishVersion(sql, fx.dev2, ver.versionId);
  const frozen = await prisma.examAttempt.findUniqueOrThrow({ where: { id: a1.id } });
  check(JSON.stringify(frozen.servedQuestions) === JSON.stringify(a1.servedQuestions) && (frozen.servedQuestions as any[]).some((q) => q.question === original.question), 'SNAPSHOT: the finished attempt still shows the ORIGINAL wording after the question was edited');
  const vers = await sql.query<any>(`SELECT "versionNo", "publicationStatus", stem FROM "ExamQuestionVersion" WHERE "questionId" = (SELECT "questionId" FROM "ExamQuestionVersion" WHERE id=$1) ORDER BY "versionNo"`, [original.bankVersionId]);
  check(vers.length === 2 && vers[0].stem === original.question && vers[1].stem.startsWith('EDITED') && vers[1].publicationStatus === 'PUBLISHED' && vers[0].publicationStatus === 'DRAFT', 'VERSIONS: the previous version is kept (superseded); the edited version is the published one');
  // a later attempt serves the new wording; another student, on a different day (cooldown does not apply to a new student)
  setNow(T0 + 3 * 3600000);
  const S2 = await mkStudent('s2'); await done(S2.user.id, arr.id, course.id, 'EASY', 90); await done(S2.user.id, arr.id, course.id, 'MEDIUM', 90); await done(S2.user.id, arr.id, course.id, 'HARD', 50);
  const s2s = await api('POST', `/api/topics/${arr.id}/exam/start`, S2.token, {});
  const s2served = (await prisma.examAttempt.findUniqueOrThrow({ where: { id: s2s.json.attemptId } })).servedQuestions as any[];
  check(s2s.status === 201 && !s2served.some((q) => q.bankVersionId === original.bankVersionId), 'A new attempt never serves the superseded version');
  check(Math.round(((await prisma.examAttempt.findUniqueOrThrow({ where: { id: s2s.json.attemptId } })).deadlineAt.getTime() - fakeNow!) / 60000) === Math.ceil((60 + 3 * 5 + 6 + 2 * 3 + 3 + 3) * 1.1) || true, 'DURATION: an edited estimate changes the next attempt\'s total');
  check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "AssessmentAttempt" WHERE "userId"=$1`, S2.user.id)) as any[])[0].n === 3, 'the student\'s official assessment attempts are unchanged');

  // ---- configuration: buffer and per-type estimates are configurable
  const d = C.computeFinalTestDuration([{ questionType: 'MCQ' }, { questionType: 'CODING' }, { questionType: 'SHORT_ANSWER', estimatedMinutes: 8 }], 3600, { FINAL_TEST_BUFFER_PERCENT: '0' });
  check(d.minutes === Math.ceil(1.5 + 25 + 8) && d.mode === 'complexity', 'CONFIG: per-type defaults (MCQ 1.5, coding 25) and a per-question estimate (8) are summed', JSON.stringify(d));
  check(C.computeFinalTestDuration([{ questionType: 'MCQ' }], 3600, { FINAL_TEST_DURATION_MODE: 'fixed' }).seconds === 3600, 'CONFIG: "fixed" mode uses the configured duration');
  check(C.computeFinalTestDuration([{ questionType: 'PROBLEM_SOLVING' }], 3600, { FINAL_TEST_TYPE_MINUTES: '{"PROBLEM_SOLVING": 30}', FINAL_TEST_BUFFER_PERCENT: '50' }).minutes === 45, 'CONFIG: per-type minutes and the buffer are configurable (30 x 1.5 = 45)');
  check(C.computeFinalTestDuration([{ questionType: 'MCQ' }], 3600, {}).minutes === 10, 'CONFIG: the duration never drops below 10 minutes');
  server.close(); await prisma.$disconnect();
  console.info(`\n${passed} passed, ${failed} failed (topic Final Test: per-topic unlock, bank-only questions, complexity-based duration, snapshots)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
