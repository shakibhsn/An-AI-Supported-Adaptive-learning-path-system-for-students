/**
 * Legacy per-topic exam: safe pending-grading workflow. Real Express app + isolated `minova_test`, mock AI only.
 *  - AI unavailable at submit -> attempt saved as 'pending_regrade': answers kept, NO percentage / pass / achievement / mastery / best result, NO attempt used
 *  - "Re-check marking": still down -> stays pending; AI back -> only the unmarked answers are marked, the attempt completes ONCE, attempt counted ONCE
 *  - duplicate / simultaneous regrades never create a second official result, double-count or double-unlock; other students cannot regrade; existing records untouched
 *
 * Run: npm run test:exam-regrade
 */
import './integration/testEnv';
process.env.EXAM_REGRADE_COOLDOWN_MS = '0';
process.env.GROQ_BREAKER_FAILURES = '100000';
import { mockGrader } from './helpers/mockGradingProvider';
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
const X = require('../src/services/exam.service') as typeof import('../src/services/exam.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../src/services/examConfig.service') as typeof import('../src/services/examConfig.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FT = require('../src/services/finalTestGrading.service') as typeof import('../src/services/finalTestGrading.service');

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined; console.error = () => undefined;
let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function newStudent(tag: string) { const n = ++seq; const user = await prisma.user.create({ data: { name: `RG ${tag} ${n}`, studentId: `RG-${n}-${Date.now()}`, email: `rg-${n}-${Date.now()}@example.test`, passwordHash: 'x' } }); return { user, token: signToken({ userId: user.id, email: user.email }) }; }
type Student = Awaited<ReturnType<typeof newStudent>>;
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];
async function makeTopic(courseId: string, name: string, bank: { mcq: number; sa: number; ps: number }) {
  const topic = await prisma.topic.create({ data: { courseId, name } });
  for (let i = 0; i < bank.mcq; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} MCQ ${i}`, difficulty: 'EASY', questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `${l} opt` })) as never, correctAnswer: 'A', explanation: 'e', maxScore: 1 } as never });
  for (let i = 0; i < bank.sa; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} SA ${i}`, difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: subs[i % 4], options: [] as never, correctAnswer: '', expectedConcepts: ['alpha', 'beta'] as never, explanation: 'e', maxScore: 2 } as never });
  for (let i = 0; i < bank.ps; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} PS ${i}`, difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: subs[i % 4], options: [] as never, correctAnswer: '', expectedConcepts: ['step one', 'step two'] as never, explanation: 'e', maxScore: 2 } as never });
  return topic;
}
const doneAssess = (s: Student, topicId: string, courseId: string, difficulty: string, pct: number) => prisma.assessmentAttempt.create({ data: { userId: s.user.id, courseId, topicId, difficulty, questionIds: [], servedQuestions: [], status: 'completed', score: pct / 10, maxScore: 10, percentage: pct, completedAt: new Date() } });
async function unlock(s: Student, topicId: string, courseId: string) { await doneAssess(s, topicId, courseId, 'EASY', 85); await doneAssess(s, topicId, courseId, 'MEDIUM', 90); await doneAssess(s, topicId, courseId, 'HARD', 30); }
async function allCorrect(attemptId: string) {
  const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  return (a.servedQuestions as any[]).map((q) => q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: q.correctAnswer } : { questionId: q.id, answerText: q.questionType === 'SHORT_ANSWER' ? 'alpha concept and beta concept' : 'step one then step two' });
}
const examRow = (id: string) => prisma.examAttempt.findUniqueOrThrow({ where: { id } });

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'RGX', name: 'Regrade Course' } });
  const topic = await makeTopic(course.id, 'Linked Lists', { mcq: 18, sa: 6, ps: 6 });
  const state = (s: Student) => api('GET', `/api/topics/${topic.id}/exam/state`, s.token);
  const startE = (s: Student) => api('POST', `/api/topics/${topic.id}/exam/start`, s.token, {});
  const masteryRow = (s: Student) => prisma.topicMastery.findUnique({ where: { userId_topicId: { userId: s.user.id, topicId: topic.id } } });
  const resultRow = (s: Student) => prisma.topicExamResult.findUnique({ where: { userId_topicId: { userId: s.user.id, topicId: topic.id } } });

  // a bystander with an existing official result, to prove nothing existing is touched
  const B = await newStudent('bystander'); await unlock(B, topic.id, course.id);
  mockGrader.down = false; mockGrader.failWhen = null;
  const bStart = await startE(B); await api('POST', `/api/exam-attempts/${bStart.json.attemptId}/submit`, B.token, { answers: await allCorrect(bStart.json.attemptId) });
  const bBefore = JSON.stringify([await examRow(bStart.json.attemptId), await resultRow(B), await masteryRow(B)]);
  check((await examRow(bStart.json.attemptId)).status === 'completed' && (await resultRow(B))?.passed === true, 'baseline: with the AI up, an exam completes officially exactly as before');

  // ================================================ 1) AI down at submit
  const S = await newStudent('outage'); await unlock(S, topic.id, course.id);
  const st0 = await startE(S); const att = st0.json.attemptId as string;
  mockGrader.down = true;
  const calls0 = mockGrader.calls;
  const sub = await api('POST', `/api/exam-attempts/${att}/submit`, S.token, { answers: await allCorrect(att) });
  const row1 = await examRow(att);
  check(sub.status === 200 && sub.json.status === 'pending_regrade' && sub.json.provisional === true && sub.json.canRegrade === true, 'AI down at submit: the result is "pending_regrade" (provisional, can be re-checked)', sub.text.slice(0, 200));
  check(sub.json.passed === null && sub.json.percentage === null && sub.json.score === null && sub.json.outcome === 'PENDING' && !sub.json.achievement, 'it has NO percentage, NO pass / fail and NO achievement');
  check(row1.status === 'pending_regrade' && (await resultRow(S)) === null && (await masteryRow(S)) === null, 'stored as pending_regrade; no best-result row and no mastery was created');
  check(Object.values(row1.results as any).some((r: any) => r.answerText === 'alpha concept and beta concept') && Object.keys(row1.savedAnswers as any).length > 0, 'the student answers are preserved (saved answers and stored results)');
  check((await state(S)).json.attempts.used === 0, 'the attempt was NOT used: attempts used is still 0');
  const st1 = (await state(S)).json;
  check(st1.pendingResult?.status === 'pending_regrade' && st1.pendingResult.canRegrade === true && st1.activeAttempt === null, 'the exam card shows a pending result with a re-check option, not a running attempt');

  // a second submit click / a second start / another tab: the same single attempt, nothing graded again
  const callsAfterSubmit = mockGrader.calls;
  const sub2 = await api('POST', `/api/exam-attempts/${att}/submit`, S.token, { answers: [] });
  check(sub2.status === 200 && sub2.json.status === 'pending_regrade' && mockGrader.calls === callsAfterSubmit, 'a second submit returns the same pending result and grades nothing again');
  const again = await startE(S);
  check(again.json.attemptId === att && (await prisma.examAttempt.count({ where: { userId: S.user.id } })) === 1, 'starting again returns the SAME attempt: no second attempt row is created while one is pending');
  check((await api('GET', `/api/exam-attempts/${att}/result`, S.token)).json.status === 'pending_regrade' && (await api('GET', `/api/exam-attempts/${att}/review`, S.token)).status === 409, 'the result view is provisional and the answer review stays closed until it is marked');

  // ================================================ 2) other students, wrong states
  const O = await newStudent('other');
  check((await api('POST', `/api/exam-attempts/${att}/regrade`, O.token)).status === 404, "another student cannot re-check my attempt (404)");
  check((await api('POST', `/api/exam-attempts/${att}/regrade`, null)).status === 401, 'unauthenticated re-check is refused (401)');
  const inprog = await startE(O); await unlock(O, topic.id, course.id);
  const O2 = await startE(O);
  check((await api('POST', `/api/exam-attempts/${O2.json.attemptId}/regrade`, O.token)).json.code === 'NOT_PENDING_REGRADE', 're-checking an attempt that is still in progress is refused (NOT_PENDING_REGRADE)');
  void inprog;

  // ================================================ 3) the worker and the sweeper never touch it
  check((await FT.listPendingReviews(50)).every((r: any) => r.attemptId !== att), 'the teacher review queue does not list it (it is not the Final Test queue)');
  await prisma.examAttempt.update({ where: { id: att }, data: { status: 'regrading', gradingStartedAt: new Date(Date.now() - 3600_000) } });
  await X.sweepExams();
  check((await examRow(att)).status === 'pending_regrade', 'a regrade that died mid-way (stale claim) is handed back to pending_regrade - never reopened as in_progress');

  // ================================================ 4) re-check while the AI is still down
  const r0 = await api('POST', `/api/exam-attempts/${att}/regrade`, S.token);
  check(r0.status === 200 && r0.json.status === 'pending_regrade' && r0.json.passed === null, 're-check while the AI is still down: stays pending, no official result');
  const rowDown = await examRow(att);
  check(rowDown.status === 'pending_regrade' && (await resultRow(S)) === null && (await state(S)).json.attempts.used === 0, 'answers kept, nothing official, still no attempt used');

  // ================================================ 5) partial recovery: only some answers can be marked -> confirmed marks are kept
  mockGrader.down = false; mockGrader.failWhen = (q) => /PS/.test(q); mockGrader.graded.length = 0;
  const r1 = await api('POST', `/api/exam-attempts/${att}/regrade`, S.token);
  const marked1 = [...mockGrader.graded];
  check(r1.status === 200 && r1.json.status === 'pending_regrade' && marked1.length > 0 && marked1.every((q) => /SA/.test(q)), 'partial recovery: short answers are marked (and kept), problem answers still wait', JSON.stringify(marked1.slice(0, 3)));
  check(r1.json.confirmed.outOf > 0 && (await resultRow(S)) === null, 'the confirmed marks are shown; still no official result');

  // ================================================ 6) full recovery: duplicate clicks create ONE official result
  mockGrader.failWhen = null; mockGrader.graded.length = 0;
  const [g1, g2, g3] = await Promise.all([1, 2, 3].map(() => api('POST', `/api/exam-attempts/${att}/regrade`, S.token)));
  const officialCount = [g1, g2, g3].filter((g) => g.status === 200 && g.json.status === 'completed').length;
  const rowDone = await examRow(att);
  check(rowDone.status === 'completed' && rowDone.passed === true && rowDone.percentage === 100, 'AI back: the attempt completes officially (100 %, passed)', JSON.stringify([rowDone.status, rowDone.percentage]));
  check(officialCount >= 1 && [g1, g2, g3].every((g) => [200, 409, 429].includes(g.status)), 'three simultaneous re-checks: no crash, an official result for the winner, the rest told to wait or given the same result', JSON.stringify([g1.status, g2.status, g3.status]));
  check(marked1.length + mockGrader.graded.length <= 12 && mockGrader.graded.every((q) => /PS/.test(q)), 'only the answers that were not marked yet were sent to the AI the second time (confirmed marks were not re-marked)', String(mockGrader.graded.length));
  const rr = await resultRow(S); const mm = await masteryRow(S);
  check(rr !== null && rr.attemptsUsed === 1 && rr.passed === true && rr.bestPercentage === 100, 'exactly one best-result record, 1 attempt used, passed');
  check(mm !== null && mm.attempts === 1, 'mastery was recorded exactly once (not three times)', JSON.stringify(mm?.attempts));
  check((await state(S)).json.attempts.used === 1, 'the attempt is now counted once');
  // a later click returns the same official result and changes nothing
  const snap = JSON.stringify([await examRow(att), await resultRow(S), await masteryRow(S)]);
  const later = await api('POST', `/api/exam-attempts/${att}/regrade`, S.token);
  check(later.status === 200 && later.json.outcome === 'PASSED' && JSON.stringify([await examRow(att), await resultRow(S), await masteryRow(S)]) === snap, 'a later re-check returns the same official result and changes nothing (no duplicate result, no second unlock)');

  // ================================================ 7) existing records untouched
  check(JSON.stringify([await examRow(bStart.json.attemptId), await resultRow(B), await masteryRow(B)]) === bBefore, 'the bystander\'s existing official exam, result and mastery are byte-for-byte unchanged');

  say(`\n${passed} passed, ${failed} failed (legacy exam pending-grading workflow)`);
  await new Promise<void>((r) => server.close(() => r())); await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
