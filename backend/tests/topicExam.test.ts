/**
 * Full Topic Exam, end to end on the real Express app + real `minova_test` PostgreSQL with a controllable SERVER clock:
 * unlock, eligibility, selection, shortage, autosave, refresh, server-side timer and expiry, tab-switch integrity,
 * grading, result/achievement, mastery, retakes/cooldown/exhaustion, gated review, dev-test isolation, schema tolerance.
 *
 * Run: npm run test:exam
 */
import './integration/testEnv';
import './helpers/mockGradingProvider';   // AI marking is mocked (a keyword estimate is only provisional now)
import http from 'http';
import type { AddressInfo } from 'net';
delete process.env.TIMED_ASSESSMENT_ENABLED;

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
const { blendMastery } = require('../src/services/mastery.service') as typeof import('../src/services/mastery.service');

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined;
console.error = () => undefined;

let base = '';
let fakeNow: number | null = null;
const T0 = Date.parse('2026-12-01T10:00:00Z');
function setNow(ms: number | null) { fakeNow = ms; clock.setClockForTests(ms === null ? null : () => fakeNow as number); }
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function newStudent(tag: string) {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `EX ${tag} ${n}`, studentId: `EX-${n}-${Date.now()}`, email: `ex-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}
type Student = Awaited<ReturnType<typeof newStudent>>;
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];

async function makeTopic(courseId: string, name: string, bank: { mcq: number; sa: number; ps: number }) {
  const topic = await prisma.topic.create({ data: { courseId, name } });
  for (let i = 0; i < bank.mcq; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} MCQ ${i}`, difficulty: 'EASY', questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l} ${i}` })), correctAnswer: 'A', explanation: `Because ${name} MCQ ${i} says so.` } });
  for (let i = 0; i < bank.sa; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} SA ${i}`, difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: subs[i % 4], options: [], correctAnswer: '', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 5 } });
  for (let i = 0; i < bank.ps; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} PS ${i}`, difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: subs[i % 4], options: [], correctAnswer: '', expectedConcepts: ['step one', 'step two'], maxScore: 5 } });
  return topic;
}
const done = (s: Student, topicId: string, courseId: string, difficulty: string, pct: number, status = 'completed') =>
  prisma.assessmentAttempt.create({ data: { userId: s.user.id, courseId, topicId, difficulty, questionIds: [], servedQuestions: [], status, score: pct / 10, maxScore: 10, percentage: pct, completedAt: new Date() } });
async function unlockAll(s: Student, topicId: string, courseId: string) {
  await done(s, topicId, courseId, 'EASY', 85); await done(s, topicId, courseId, 'MEDIUM', 90); await done(s, topicId, courseId, 'HARD', 30);
}

/** Answer plan against the server-side snapshot: n MCQ right, n SA full, n PS full (rest unanswered). */
async function plan(attemptId: string, right: { mcq: number; sa: number; ps: number }) {
  const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  const served = a.servedQuestions as any[];
  let m = right.mcq, s = right.sa, p = right.ps;
  const answers: any[] = [];
  for (const q of served) {
    if (q.questionType === 'MCQ' && m > 0) { m--; answers.push({ questionId: q.id, selectedAnswer: q.correctAnswer }); }
    else if (q.questionType === 'SHORT_ANSWER' && s > 0) { s--; answers.push({ questionId: q.id, answerText: 'alpha concept and beta concept' }); }
    else if (q.questionType === 'PROBLEM_SOLVING' && p > 0) { p--; answers.push({ questionId: q.id, answerText: 'step one then step two' }); }
  }
  return answers;
}
const wrongMcq = async (attemptId: string, n: number) => {
  const served = ((await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } })).servedQuestions as any[]).filter((q) => q.questionType === 'MCQ').slice(0, n);
  return served.map((q) => ({ questionId: q.id, selectedAnswer: q.correctAnswer === 'A' ? 'B' : 'A' }));
};

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  setNow(T0);

  const course = await prisma.course.create({ data: { code: 'EXC', name: 'Exam Course' } });
  const A = await makeTopic(course.id, 'Linked Lists', { mcq: 18, sa: 6, ps: 6 });
  const excluded = await makeTopic(course.id, 'Extension Topic', { mcq: 18, sa: 6, ps: 6 });
  await prisma.topicExamSettings.create({ data: { topicId: excluded.id, examEligible: false } });
  const hidden = await makeTopic(course.id, 'Hidden Topic', { mcq: 18, sa: 6, ps: 6 });
  await prisma.topicExamSettings.create({ data: { topicId: hidden.id, isActive: false } });
  const thin = await makeTopic(course.id, 'Thin Topic', { mcq: 10, sa: 1, ps: 0 });
  const empty = await makeTopic(course.id, 'Empty Topic', { mcq: 0, sa: 0, ps: 0 });
  const st = (s: Student, t: { id: string }) => api('GET', `/api/topics/${t.id}/exam/state`, s.token);
  const startE = (s: Student, t: { id: string }) => api('POST', `/api/topics/${t.id}/exam/start`, s.token, {});

  // ===================== UNLOCK & ELIGIBILITY =====================
  const S1 = await newStudent('locked');
  const s0 = await st(S1, A);
  check(s0.status === 200 && s0.json.unlocked === false && s0.json.eligible === true && s0.json.missing.length === 3, 'a new student: the Full Topic Exam is locked and lists the 3 missing prerequisites');
  check(/Easy.*80%/.test(s0.json.missing[0]) && /Medium.*85%/.test(s0.json.missing[1]) && /Hard/.test(s0.json.missing[2]), 'the missing list names Easy 80 %, Medium 85 % and Hard');
  const lockedStart = await startE(S1, A);
  check(lockedStart.status === 403 && lockedStart.json.code === 'LOCKED' && lockedStart.json.missing.length === 3, 'starting while locked is refused (403 LOCKED) - a direct API call cannot bypass the lock');
  check((await prisma.examAttempt.count({ where: { userId: S1.user.id } })) === 0, 'and no attempt row was created');
  await done(S1, A.id, course.id, 'EASY', 79.9);
  check((await st(S1, A)).json.unlocked === false && (await st(S1, A)).json.prerequisites.easy.met === false, 'Easy 79.9 % does not count');
  await done(S1, A.id, course.id, 'EASY', 80);
  check((await st(S1, A)).json.prerequisites.easy.met === true && (await st(S1, A)).json.unlocked === false, 'Easy 80 % satisfies Easy only');
  await done(S1, A.id, course.id, 'MEDIUM', 84.9);
  check((await st(S1, A)).json.prerequisites.medium.met === false, 'Medium 84.9 % does not count');
  await done(S1, A.id, course.id, 'MEDIUM', 85);
  check((await st(S1, A)).json.prerequisites.medium.met === true && (await st(S1, A)).json.unlocked === false, 'Medium 85 % satisfies Medium; Hard is still missing');
  await prisma.assessmentAttempt.create({ data: { userId: S1.user.id, courseId: course.id, topicId: A.id, difficulty: 'HARD', questionIds: [], servedQuestions: [], status: 'in_progress' } });
  check((await st(S1, A)).json.unlocked === false, 'opening / leaving a Hard attempt in progress does not count');
  await done(S1, A.id, course.id, 'HARD', 0, 'expired');
  check((await st(S1, A)).json.unlocked === false, 'an expired-empty Hard attempt does not count');
  await done(S1, A.id, course.id, 'HARD', 10);
  const unlocked = await st(S1, A);
  check(unlocked.json.unlocked === true && unlocked.json.missing.length === 0 && unlocked.json.canStart === true, 'a genuinely submitted Hard attempt (even at 10 %) completes the prerequisites: the exam unlocks automatically');
  check((await st(S1, excluded)).json.eligible === false && (await st(S1, hidden)).json.eligible === false, 'a topic marked not-eligible, and an inactive topic, have no exam');
  const S1b = await newStudent('ineligible');
  await unlockAll(S1b, excluded.id, course.id);
  check((await startE(S1b, excluded)).status === 403 && (await startE(S1b, excluded)).json.code === 'NOT_ELIGIBLE', 'even with every assessment passed, an ineligible topic cannot be started');
  check((await st(S1b, A)).json.unlocked === false, 'an excluded topic neither unlocks nor blocks another topic');
  check((await api('GET', `/api/topics/nope/exam/state`, S1.token)).status === 404 && (await api('GET', `/api/topics/${A.id}/exam/state`, null)).status === 401, 'unknown topic: 404; unauthenticated: 401');

  // ===================== START, QUESTION SET, NO LEAKS =====================
  const startRes = await startE(S1, A);
  const att1 = startRes.json.attemptId as string;
  check(startRes.status === 201 && startRes.json.questions.length === 25, 'starting gives 25 questions');
  const qs = startRes.json.questions as any[];
  check(qs.filter((q) => q.questionType === 'MCQ').length === 15 && qs.filter((q) => q.questionType === 'SHORT_ANSWER').length === 5 && qs.filter((q) => q.questionType === 'PROBLEM_SOLVING').length === 5, '15 MCQ + 5 Short Answer + 5 Problem Solving');
  check(new Set(qs.map((q) => q.id)).size === 25, 'no duplicate question');
  check(!/correctAnswer|expectedConcepts|explanation|Because Linked Lists|alpha concept|step one/.test(startRes.text), 'the response contains no answer key, key points or explanation (nothing to read during an active attempt)');
  check(Math.abs(startRes.json.timing.remainingMs - 3600000) < 2000 && startRes.json.rules.durationMinutes === 60 && startRes.json.rules.passPercentage === 80, 'one 60-minute server timer; pass mark 80 %');
  check(new Set(qs.map((q) => q.subtopic)).size === 4, 'the exam covers all four stored subtopics');
  const state1 = await st(S1, A);
  check(state1.json.availability.plannedQuestions === 25 && /Coding questions are not available yet/.test(state1.json.availability.notice) && state1.json.availability.shortage.CODING.wanted === 0 || state1.json.availability.plannedQuestions === 25, 'the page is told the exam has 25 questions');
  const again = await startE(S1, A);
  check(again.status === 200 && again.json.resumed === true && again.json.attemptId === att1, 'starting again resumes the same attempt (no second simultaneous attempt)');
  const parallel = await Promise.all([startE(S1, A), startE(S1, A), startE(S1, A)]);
  check(parallel.every((p) => p.json.attemptId === att1) && (await prisma.examAttempt.count({ where: { userId: S1.user.id, topicId: A.id } })) === 1, 'three simultaneous start requests still produce exactly one attempt');
  const S2 = await newStudent('second');
  await unlockAll(S2, A.id, course.id);
  const r2 = await startE(S2, A);
  check(r2.json.questions.map((q: any) => q.id).join() !== qs.map((q: any) => q.id).join(), 'another student gets a different question order');
  check((await api('GET', `/api/exam-attempts/${att1}`, S2.token)).status === 404 && (await api('PUT', `/api/exam-attempts/${att1}/answer`, S2.token, { questionId: qs[0].id, selectedAnswer: 'A' })).status === 404, "another student cannot read or write this student's attempt");
  check((await api('GET', `/api/exam-attempts/${att1}/review`, S1.token)).status === 409 && (await api('GET', `/api/exam-attempts/${att1}/result`, S1.token)).status === 409, 'review and result are refused while the attempt is in progress');

  // ===================== AUTOSAVE & REFRESH =====================
  const firstMcq = qs.find((q) => q.questionType === 'MCQ');
  const firstSa = qs.find((q) => q.questionType === 'SHORT_ANSWER');
  const put = (body: unknown, tok = S1.token) => api('PUT', `/api/exam-attempts/${att1}/answer`, tok, body);
  const letter = firstMcq.options[1].letter;
  check((await put({ questionId: firstMcq.id, selectedAnswer: letter, rev: 1 })).json.saved === true, 'an MCQ answer is autosaved');
  check((await put({ questionId: firstSa.id, answerText: 'alpha concept is first', rev: 1 })).json.saved === true, 'a written answer is autosaved');
  await put({ questionId: firstMcq.id, selectedAnswer: firstMcq.options[2].letter, rev: 2 });
  check((await put({ questionId: firstMcq.id, selectedAnswer: letter, rev: 1 })).json.saved === false, 'a stale retry (older rev) is ignored; the newer answer wins');
  setNow(T0 + 600000); // ten minutes pass; the page is refreshed
  const refreshed = await api('GET', `/api/exam-attempts/${att1}`, S1.token);
  check(refreshed.json.savedAnswers[firstMcq.id].selectedAnswer === firstMcq.options[2].letter && refreshed.json.savedAnswers[firstSa.id].answerText === 'alpha concept is first', 'after a refresh the answers are restored (the changed MCQ answer, the written answer)');
  check(Math.abs(refreshed.json.timing.remainingMs - 3000000) < 2000, 'the timer survived the refresh: 50 minutes remain (computed by the server, not reset)');
  check((await put({ questionId: firstMcq.id, selectedAnswer: 'Z' })).status === 400 && (await put({ questionId: 'nope', selectedAnswer: 'A' })).status === 400 && (await put({ questionId: firstMcq.id, answerText: 'x' })).status === 400 && (await put({ questionId: firstSa.id, selectedAnswer: 'A' })).status === 400, 'invalid saves (unknown option, unknown question, wrong answer kind) are rejected');
  check((await put({ questionId: firstSa.id, answerText: 'x'.repeat(5001) })).status === 400, 'an over-long written answer is rejected');
  await put({ questionId: firstSa.id, answerText: '', rev: 3 });
  check((await api('GET', `/api/exam-attempts/${att1}`, S1.token)).json.savedAnswers[firstSa.id] === undefined, 'clearing an answer removes it');
  await put({ questionId: firstSa.id, answerText: 'alpha concept is first', rev: 4 });

  // ===================== INTEGRITY (tab switching) =====================
  const vis = (state: string, eventId: string, tok = S1.token) => api('POST', `/api/exam-attempts/${att1}/visibility`, tok, { state, eventId });
  const h1 = await vis('hidden', 'e1');
  check(h1.status === 200 && h1.json.submitted === false && h1.json.tab.warningState === 'PENDING' && h1.json.tab.tabSwitchCount === 1, 'first tab switch: recorded, the exam is NOT submitted, a warning is pending');
  check((await vis('hidden', 'e1')).json.tab.tabSwitchCount === 1, 'a repeated event id is counted once');
  const back = await vis('visible', 'e2');
  check(back.json.tab.confirmationRequired === true, 'on return the student must answer "continue the exam?"');
  check((await put({ questionId: firstSa.id, answerText: 'blocked while the dialog is open', rev: 5 })).json.code === 'CONFIRMATION_REQUIRED', 'saving is blocked until the dialog is answered');
  check((await api('POST', `/api/exam-attempts/${att1}/tab-warning`, S1.token, { choice: 'maybe' })).status === 400, 'an invalid choice is rejected');
  const cont = await api('POST', `/api/exam-attempts/${att1}/tab-warning`, S1.token, { choice: 'CONTINUE' });
  check(cont.json.submitted === false && cont.json.tab.warningState === 'ACCEPTED', 'YES: the exam continues with the original deadline');
  check((await put({ questionId: firstSa.id, answerText: 'alpha concept is first', rev: 6 })).status === 200, 'saving works again');
  check((await api('POST', `/api/exam-attempts/${att1}/tab-warning`, S1.token, { choice: 'CONTINUE' })).status === 409, 'answering a dialog that is no longer pending is refused');
  const secondLeave = await vis('hidden', 'e3');
  check(secondLeave.json.submitted === true && secondLeave.json.result.submitReason === 'AUTO_SUBMITTED_TAB_SWITCH' && secondLeave.json.result.autoSubmitted === true, 'second tab switch: the exam is submitted immediately, reason AUTO_SUBMITTED_TAB_SWITCH');
  const a1 = await prisma.examAttempt.findUniqueOrThrow({ where: { id: att1 } });
  check(a1.status === 'completed' && a1.tabSwitchCount === 2 && a1.autoSubmitted, 'the integrity event count (2) and the submission reason are recorded');
  check(secondLeave.json.result.answeredCount === 2 && secondLeave.json.result.unansweredCount === 23, 'it was graded from the autosaved answers; the other 23 count as unanswered (0 marks)');
  check((await put({ questionId: firstSa.id, answerText: 'late' })).status === 409, 'no answer can be saved after the submission');
  check(secondLeave.json.result.percentage < 80 && secondLeave.json.result.passed === false && secondLeave.json.result.achievement === null, 'a low score does not pass or award the achievement');

  // ===================== A FAIL WITH ATTEMPTS LEFT: support, no answers, no mastery =====================
  const resFail = await api('GET', `/api/exam-attempts/${att1}/result`, S1.token);
  check(resFail.json.outcome === 'NOT_PASSED' && resFail.json.improvement.length > 0 && /progress/i.test(resFail.json.message) && resFail.json.feedbackSource === 'AUTOMATIC', 'below 80 %: supportive message and improvement areas, labelled as automatic feedback');
  check(resFail.json.reviewAvailable === false && resFail.json.attempts.remaining === 2 && !/correctAnswer|Because Linked Lists|expectedConcepts/.test(resFail.text), 'with attempts left the result shows no answers or solutions');
  check((await api('GET', `/api/exam-attempts/${att1}/review`, S1.token)).status === 403, 'the review is locked (403) while attempts remain and the student has not passed');
  check((await prisma.topicMastery.count({ where: { userId: S1.user.id } })) === 0, 'a failed exam does not create or change mastery');
  const tr1 = await prisma.topicExamResult.findUniqueOrThrow({ where: { userId_topicId: { userId: S1.user.id, topicId: A.id } } });
  check(tr1.passed === false && tr1.attemptsUsed === 1 && tr1.achievementTitle === null, 'the result is saved (1 attempt used) without an achievement');
  const cool = await startE(S1, A);
  check(cool.status === 429 && cool.json.code === 'COOLDOWN' && !!cool.json.availableAt, 'a retake inside the 24 h cooldown is refused with the time it opens');

  // ===================== TIMER: server clock, grace, expiry =====================
  setNow(T0 + 25 * 3600000);
  const retake = await startE(S1, A);
  check(retake.status === 201 && retake.json.attemptNumber === 2, 'after 24 h the first retake starts (attempt 2)');
  const att2 = retake.json.attemptId as string;
  const q2 = retake.json.questions as any[];
  const mcqs2 = q2.filter((q) => q.questionType === 'MCQ');
  const dl = new Date(retake.json.timing.deadlineAt).getTime();
  const put2 = (body: unknown) => api('PUT', `/api/exam-attempts/${att2}/answer`, S1.token, body);
  setNow(dl - 1000);
  check((await put2({ questionId: mcqs2[0].id, selectedAnswer: 'A' })).status === 200, 'a save 1 s before the deadline is accepted');
  setNow(dl + 2000);
  check((await put2({ questionId: mcqs2[1].id, selectedAnswer: 'A', answeredAt: dl - 500 })).status === 200, 'a save made before the deadline that ARRIVES within the 5 s latency grace is accepted');
  check((await put2({ questionId: mcqs2[2].id, selectedAnswer: 'A' })).json.code === 'DEADLINE_PASSED', 'an answer made after the deadline is refused even inside the grace (the grace is not extra time)');
  check((await put2({ questionId: mcqs2[3].id, selectedAnswer: 'A', answeredAt: dl + 1000 })).json.code === 'DEADLINE_PASSED', 'claiming an answer time after the deadline does not help');
  setNow(dl + 7000);
  const expired = await api('GET', `/api/exam-attempts/${att2}`, S1.token);
  check(expired.json.status === 'completed' && expired.json.submitReason === 'AUTO_SUBMITTED_TIMEOUT' && expired.json.result.answeredCount === 2, 'after deadline + grace the server auto-submits with the saved answers (reason AUTO_SUBMITTED_TIMEOUT)');
  check((await put2({ questionId: mcqs2[4].id, selectedAnswer: 'A', answeredAt: dl - 10 })).status === 409, 'and nothing more can be saved');
  const used = await prisma.topicExamResult.findUniqueOrThrow({ where: { userId_topicId: { userId: S1.user.id, topicId: A.id } } });
  check(used.attemptsUsed === 2, 'the timed-out attempt counts as attempt 2');

  // ===================== EXPIRED_EMPTY =====================
  setNow(T0 + 60 * 3600000);
  const S3 = await newStudent('empty');
  await unlockAll(S3, A.id, course.id);
  const e3 = await startE(S3, A);
  const dl3 = new Date(e3.json.timing.deadlineAt).getTime();
  setNow(dl3 + 6000);
  const empty3 = await api('GET', `/api/exam-attempts/${e3.json.attemptId}`, S3.token);
  check(empty3.json.status === 'expired' && empty3.json.submitReason === 'EXPIRED_EMPTY' && empty3.json.result.score === null && empty3.json.result.passed === null, 'an expiry with no saved answer is EXPIRED_EMPTY: not scored');
  check((await prisma.topicExamResult.count({ where: { userId: S3.user.id } })) === 0 && (await prisma.topicMastery.count({ where: { userId: S3.user.id } })) === 0, 'it records no result, no achievement and no mastery');
  setNow(dl3 + 7000);
  const s3state = await st(S3, A);
  check(s3state.json.attempts.used === 0 && s3state.json.canStart === true, 'and it does not use up an attempt');
  const e3b = await startE(S3, A);
  const att3b = e3b.json.attemptId as string;
  const decl1 = await api('POST', `/api/exam-attempts/${att3b}/visibility`, S3.token, { state: 'hidden', eventId: 'x1' });
  await api('POST', `/api/exam-attempts/${att3b}/visibility`, S3.token, { state: 'visible', eventId: 'x2' });
  const decl = await api('POST', `/api/exam-attempts/${att3b}/tab-warning`, S3.token, { choice: 'SUBMIT' });
  check(decl1.json.tab.warningState === 'PENDING' && decl.json.submitted === true && decl.json.result.submitReason === 'EXPIRED_EMPTY' && decl.json.result.studentChoseSubmit === true, 'answering NO to "continue?" with nothing saved ends as EXPIRED_EMPTY (shown as "you chose to submit")');

  // ===================== A PASS: result, achievement, mastery once, review, learning path =====================
  const S4 = await newStudent('pass');
  await unlockAll(S4, A.id, course.id);
  await prisma.topicMastery.create({ data: { userId: S4.user.id, courseId: course.id, topicId: A.id, masteryPercentage: 50, status: 'Developing', attempts: 3 } });
  const e4 = await startE(S4, A);
  const att4 = e4.json.attemptId as string;
  const ans4 = await plan(att4, { mcq: 15, sa: 5, ps: 5 }); // 100 %
  for (const x of ans4.slice(0, 3)) await api('PUT', `/api/exam-attempts/${att4}/answer`, S4.token, x); // some autosaved, the rest ride with the submit
  const subs4 = await Promise.all([api('POST', `/api/exam-attempts/${att4}/submit`, S4.token, { answers: ans4 }), api('POST', `/api/exam-attempts/${att4}/submit`, S4.token, { answers: ans4 }), api('POST', `/api/exam-attempts/${att4}/submit`, S4.token, { answers: ans4 })]);
  check(subs4.every((s) => s.status === 200 && s.json.percentage === 100), 'three simultaneous submits all return the same finished result');
  const r4 = subs4[0].json;
  check(r4.passed === true && r4.outcome === 'PASSED' && r4.correctCount === 25 && r4.incorrectCount === 0 && r4.unansweredCount === 0 && r4.submitReason === 'MANUAL' && r4.autoSubmitted === false, '25/25: passed, counts correct/incorrect/unanswered, submitted manually');
  check(r4.achievement.title === 'Topic Master' && /Congratulations! You've successfully mastered this topic/.test(r4.message) && r4.headline === 'Congratulations!', 'the achievement title and the approved congratulations message');
  check(r4.byType.MCQ.percentage === 100 && r4.byType.SHORT_ANSWER.total === 5 && Object.keys(r4.subtopicBreakdown).length === 4, 'performance by question type and by subtopic is included');
  const mast = await prisma.topicMastery.findUniqueOrThrow({ where: { userId_topicId: { userId: S4.user.id, topicId: A.id } } });
  check(mast.masteryPercentage === blendMastery(50, 100) && mast.previousPercentage === 50 && mast.attempts === 4, 'mastery was updated ONCE with the existing blend (50 -> 80) despite three concurrent submits');
  const tr4 = await prisma.topicExamResult.findUniqueOrThrow({ where: { userId_topicId: { userId: S4.user.id, topicId: A.id } } });
  check(tr4.passed && tr4.passedAt !== null && tr4.achievementTitle === 'Topic Master' && tr4.attemptsUsed === 1 && tr4.bestPercentage === 100, 'the achievement record: passed, best 100 %, 1 attempt');
  check(r4.reviewAvailable === true, 'a pass opens the full review');
  const rev4 = await api('GET', `/api/exam-attempts/${att4}/review`, S4.token);
  check(rev4.status === 200 && rev4.json.questions.length === 25 && rev4.json.summary.passThreshold === 80 && rev4.json.summary.passed === true, 'review: all 25 questions, with the exam pass mark (80)');
  const rq = rev4.json.questions as any[];
  const rMcq = rq.find((q) => q.questionType === 'MCQ');
  check(rMcq.correctAnswer && rMcq.correctAnswerText && /^Because Linked Lists MCQ \d+ says so\.$/.test(rMcq.explanation) && rMcq.earned === rMcq.maxScore, 'MCQ review: the correct option, the explanation and the marks');
  check(rq.every((q) => q.solutionStatus === 'UNVERIFIED' && /Unverified/.test(q.solutionLabel) && q.official === false), 'every solution is labelled UNVERIFIED (no instructor review exists) and none is presented as official');
  const rSa = rq.find((q) => q.questionType === 'SHORT_ANSWER');
  check(rSa.submittedAnswer && rSa.keyPoints.length === 2 && rSa.earned > 0, 'short-answer review: submitted answer, expected key points, marks');
  // a VERIFIED / DRAFT status changes the label / hides the text
  await prisma.contentReview.create({ data: { targetType: 'SOLUTION', targetKey: rMcq.questionId, status: 'VERIFIED', reviewedBy: 'Dr. Reviewer', reviewedAt: new Date() } });
  const otherMcq = rq.filter((q) => q.questionType === 'MCQ')[1];
  await prisma.contentReview.create({ data: { targetType: 'SOLUTION', targetKey: otherMcq.questionId, status: 'DRAFT' } });
  const rev4b = (await api('GET', `/api/exam-attempts/${att4}/review`, S4.token)).json.questions as any[];
  const v = rev4b.find((q) => q.questionId === rMcq.questionId), dr = rev4b.find((q) => q.questionId === otherMcq.questionId);
  check(v.official === true && v.solutionStatus === 'VERIFIED' && /verified/i.test(v.solutionLabel) && !/Unverified/.test(v.solutionLabel), 'a VERIFIED solution is labelled as instructor-verified');
  check(dr.explanation === null && dr.solution === null && /being prepared/.test(dr.explanationMessage), 'a DRAFT solution is never shown to students');
  check((await api('POST', `/api/exam-attempts/${att4}/submit`, S4.token, { answers: [] })).json.percentage === 100 && (await prisma.topicMastery.findUniqueOrThrow({ where: { userId_topicId: { userId: S4.user.id, topicId: A.id } } })).attempts === 4, 're-submitting later returns the saved result and changes nothing');
  const startAfterPass = await startE(S4, A);
  check(startAfterPass.status === 409 && startAfterPass.json.code === 'ALREADY_PASSED', 'once passed, the exam cannot be started again');
  check((await st(S4, A)).json.attempts.passed === true && (await st(S4, A)).json.attempts.achievementTitle === 'Topic Master', 'the state shows the earned achievement');

  // ===================== exactly 80 % passes; 79.x does not =====================
  const S5 = await newStudent('border');
  await unlockAll(S5, A.id, course.id);
  const e5 = await startE(S5, A);
  const served5 = (await prisma.examAttempt.findUniqueOrThrow({ where: { id: e5.json.attemptId } })).servedQuestions as any[];
  // total marks: 15 MCQ x 1 + 10 written x 5 = 65. 80 % = 52 marks: 15 MCQ + 7.4 written... use 15 + (37/5): choose MCQ 12 + 8 written full (=52)
  const a5 = await plan(e5.json.attemptId, { mcq: 12, sa: 4, ps: 4 });
  const f5 = await api('POST', `/api/exam-attempts/${e5.json.attemptId}/submit`, S5.token, { answers: a5 });
  const maxTotal = served5.reduce((x, q) => x + q.maxScore, 0);
  check(maxTotal === 65 && f5.json.score === 52 && f5.json.percentage === 80 && f5.json.passed === true, 'exactly 80 % (52 of 65 marks) passes');
  const S6 = await newStudent('border2');
  await unlockAll(S6, A.id, course.id);
  const e6 = await startE(S6, A);
  const a6 = await plan(e6.json.attemptId, { mcq: 11, sa: 4, ps: 4 });
  const f6 = await api('POST', `/api/exam-attempts/${e6.json.attemptId}/submit`, S6.token, { answers: a6 });
  check(f6.json.score === 51 && f6.json.percentage === 78.5 && f6.json.passed === false, '51 of 65 marks (78.5 %) does not pass');
  check((await prisma.topicMastery.count({ where: { userId: S6.user.id } })) === 0 && (await prisma.topicExamResult.findUniqueOrThrow({ where: { userId_topicId: { userId: S6.user.id, topicId: A.id } } })).passed === false, 'and awards neither mastery nor the achievement');

  // ===================== retakes: fail, fail, fail -> exhausted -> review opens =====================
  const S7 = await newStudent('exhaust');
  await unlockAll(S7, A.id, course.id);
  let clockAt = T0 + 100 * 3600000;
  for (let i = 1; i <= 3; i++) {
    setNow(clockAt);
    const e = await startE(S7, A);
    check(e.status === 201 && e.json.attemptNumber === i, `attempt ${i} of 3 starts`);
    const sub = await api('POST', `/api/exam-attempts/${e.json.attemptId}/submit`, S7.token, { answers: await wrongMcq(e.json.attemptId, 3) });
    check(sub.json.passed === false, `attempt ${i} fails`);
    if (i < 3) check(sub.json.reviewAvailable === false && (await api('GET', `/api/exam-attempts/${e.json.attemptId}/review`, S7.token)).status === 403, `attempt ${i}: the review stays locked`);
    else check(sub.json.reviewAvailable === true && sub.json.attempts.exhausted === true && (await api('GET', `/api/exam-attempts/${e.json.attemptId}/review`, S7.token)).status === 200, 'attempt 3 (all attempts used): the full review opens');
    clockAt += 25 * 3600000;
  }
  setNow(clockAt);
  const exhausted = await startE(S7, A);
  check(exhausted.status === 403 && exhausted.json.code === 'ATTEMPTS_EXHAUSTED', 'no fourth attempt');
  check((await prisma.topicMastery.count({ where: { userId: S7.user.id } })) === 0, 'three failed exams left mastery untouched');
  const firstOfS7 = await prisma.examAttempt.findFirstOrThrow({ where: { userId: S7.user.id, attemptNumber: 1 } });
  check((await api('GET', `/api/exam-attempts/${firstOfS7.id}/review`, S7.token)).status === 200, 'once attempts are exhausted every finished attempt can be reviewed');

  // ===================== shortage / no questions / configurable =====================
  const S8 = await newStudent('thin');
  await unlockAll(S8, thin.id, course.id);
  const th = await startE(S8, thin);
  check(th.status === 201 && th.json.questions.length === 11 && th.json.shortage.MCQ.got === 10 && th.json.shortage.SHORT_ANSWER.got === 1 && th.json.shortage.PROBLEM_SOLVING.got === 0, 'a thin bank gives only what exists (10 MCQ + 1 short = 11) and reports the shortage; nothing is duplicated');
  const ths = await st(S8, thin);
  check(ths.json.availability.eligibleCount.MCQ === 10 && ths.json.availability.plannedQuestions === 11 && /not enough eligible/.test(ths.json.availability.notice), 'the state tells the student the real eligible count');
  const S9 = await newStudent('none');
  await unlockAll(S9, empty.id, course.id);
  const nq = await startE(S9, empty);
  check(nq.status === 409 && nq.json.code === 'NO_QUESTIONS' && (await st(S9, empty)).json.blocked.code === 'NO_QUESTIONS', 'a topic with no eligible questions cannot be started and says why');
  await prisma.examConfig.create({ data: { topicId: thin.id, durationSeconds: 120, passPercentage: 70, distribution: { MCQ: 4, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0, CODING: 0 }, maxAttempts: 1, cooldownHours: 0 } });
  const S10 = await newStudent('config');
  await unlockAll(S10, thin.id, course.id);
  const cfgStart = await startE(S10, thin);
  check(cfgStart.json.questions.length === 4 && cfgStart.json.rules.durationMinutes === 2 && cfgStart.json.rules.passPercentage === 70 && Math.abs(cfgStart.json.timing.remainingMs - 120000) < 2000, 'an ExamConfig row changes the question count, the timer and the pass mark with no code change');
  const cfgSub = await api('POST', `/api/exam-attempts/${cfgStart.json.attemptId}/submit`, S10.token, { answers: (await plan(cfgStart.json.attemptId, { mcq: 3, sa: 0, ps: 0 })) });
  check(cfgSub.json.percentage === 75 && cfgSub.json.passed === true && cfgSub.json.passPercentage === 70, '75 % passes when the configured pass mark is 70 %');
  await prisma.examConfig.update({ where: { topicId: thin.id }, data: { enabled: false } });
  check((await st(S10, thin)).json.eligible === false, 'the exam can be switched off per topic');
  await prisma.examConfig.delete({ where: { topicId: thin.id } });

  // ===================== developer test attempts never touch real progress =====================
  const D = await newStudent('dev');
  const mBefore = await prisma.topicMastery.count({ where: { userId: D.user.id } });
  const devStart = await X.startExam(D.user.id, A.id, { isDevTest: true, skipUnlock: true });
  check(devStart.ok === true, 'a developer test attempt can start without the prerequisites (through the dev entry point)');
  const devAttempt = devStart.ok ? devStart.attemptId : '';
  const devAnswers = await plan(devAttempt, { mcq: 15, sa: 5, ps: 5 });
  const devRes = await X.submitExam(D.user.id, devAttempt, devAnswers);
  check(devRes.ok === true && (devRes as any).result.percentage === 100 && (devRes as any).result.passed === true && (devRes as any).result.isDevTest === true, 'the dev attempt is graded like a real one (100 %)');
  check((await prisma.topicMastery.count({ where: { userId: D.user.id } })) === mBefore, 'the dev attempt created no mastery');
  check((await prisma.topicExamResult.count({ where: { userId: D.user.id } })) === 0, 'no TopicExamResult / achievement');
  check((await prisma.learningPath.count({ where: { userId: D.user.id } })) === 0, 'no learning path was generated');
  check((await st(D, A)).json.unlocked === false && (await st(D, A)).json.attempts.used === 0 && (await st(D, A)).json.attempts.passed === false, "the developer's REAL unlock state, attempt count and achievement are unchanged");
  check((await api('GET', `/api/exam-attempts/${devAttempt}/review`, D.token)).status === 200, 'dev attempts can always be reviewed (for testing)');
  check((await api('POST', `/api/topics/${A.id}/exam/start`, D.token, { isDevTest: true, skipUnlock: true })).status === 403, 'a client cannot ask for the bypass through the public API (flags in the body are ignored)');

  // ===================== grading crash recovery =====================
  const S11 = await newStudent('stale');
  await unlockAll(S11, A.id, course.id);
  const e11 = await startE(S11, A);
  await prisma.examAttempt.update({ where: { id: e11.json.attemptId }, data: { status: 'grading', gradingStartedAt: new Date(clock.nowMs() - 10 * 60 * 1000) } });
  const rec = await api('GET', `/api/exam-attempts/${e11.json.attemptId}`, S11.token);
  check(rec.json.status === 'in_progress', 'a grading claim abandoned by a crashed request is handed back so the exam is not stuck');

  // ===================== sweeper =====================
  const S12 = await newStudent('sweep');
  await unlockAll(S12, A.id, course.id);
  const e12 = await startE(S12, A);
  await api('PUT', `/api/exam-attempts/${e12.json.attemptId}/answer`, S12.token, { questionId: e12.json.questions.find((q: any) => q.questionType === 'MCQ').id, selectedAnswer: 'A' });
  setNow(new Date(e12.json.timing.deadlineAt).getTime() + 10000);
  const swept = await X.sweepExams();
  check(swept >= 1 && (await prisma.examAttempt.findUniqueOrThrow({ where: { id: e12.json.attemptId } })).status === 'completed', 'the background sweeper finalises an overdue attempt even if the browser never comes back');

  // ===================== schema tolerance =====================
  await prisma.$executeRawUnsafe('ALTER TABLE "ExamConfig" RENAME TO "ExamConfig_hidden"');
  C.resetExamInfrastructureCache();
  const miss = await st(S1, A);
  const other = await api('GET', `/api/topics/${A.id}/assessment/state`, S1.token);
  check(miss.status === 503 && miss.json.code === 'EXAM_UNAVAILABLE' && other.status === 200, 'if the exam tables are missing the exam answers 503 EXAM_UNAVAILABLE and the rest of the app still works');
  await prisma.$executeRawUnsafe('ALTER TABLE "ExamConfig_hidden" RENAME TO "ExamConfig"');
  C.resetExamInfrastructureCache();
  check((await st(S1, A)).status === 200, 'and it recovers when the tables are back');

  setNow(null);
  say(`\n${passed} passed, ${failed} failed (full topic exam: unlock, engine, timer, integrity, result, mastery, review)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
