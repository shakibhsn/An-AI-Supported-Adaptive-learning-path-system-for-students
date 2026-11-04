/**
 * Integration tests for the timed assessment + tab-switch auto-submission feature.
 * Real Express app + real `minova_test` PostgreSQL (needs the AssessmentTiming migration applied there:
 * `npm run test:migration:timed`). Groq is MOCKED; time is a FAKE clock so nothing sleeps for minutes.
 * No dev/production data is touched (testEnv.ts hard-guards the database name).
 *
 * Run: npm run test:timed
 */

import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';

process.env.TIMED_ASSESSMENT_ENABLED = 'true';
process.env.ASSESSMENT_SAVES_PER_USER_PER_MIN = '1000';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { setClockForTests, nowMs } = require('../src/utils/clock') as typeof import('../src/utils/clock');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sweepTimedAttempts } = require('../src/services/assessmentSession.service') as typeof import('../src/services/assessmentSession.service');

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const logLines: string[] = [];
console.log = (...a: unknown[]) => { logLines.push(a.map(String).join(' ')); };
console.error = (...a: unknown[]) => { logLines.push(a.map(String).join(' ')); };

// --- fake clock --------------------------------------------------------------------------------------------------
let offset = 0;
setClockForTests(() => Date.now() + offset);
const advance = (ms: number) => { offset += ms; };

// --- Groq mock ---------------------------------------------------------------------------------------------------
let evalCalls = 0;
let groqMode: 'ok' | 'slow' | 'down' = 'ok';
const realFetch = globalThis.fetch;
const jsonRes = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
(globalThis as { fetch: unknown }).fetch = async (input: any, init: RequestInit = {}) => {
  const url = String(input);
  if (url.startsWith('https://groq.mock')) {
    evalCalls++;
    if (groqMode === 'down') return jsonRes(401, { error: { message: 'invalid api key' } });
    if (groqMode === 'slow') await sleep(600);
    return jsonRes(200, { choices: [{ message: { content: '{"earnedScore":1,"matchedConcepts":["node"],"feedback":"Good."}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } });
  }
  return realFetch(input, init);
};

let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

let seq = 0;
async function newStudent(tag: string) {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `T ${tag} ${n}`, studentId: `TIMED-${n}-${Date.now()}`, email: `timed-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}
type Student = Awaited<ReturnType<typeof newStudent>>;

async function resetTestDb() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`)) as { tablename: string }[];
  if (!tables.some((t) => t.tablename === 'AssessmentTiming')) throw new Error('AssessmentTiming table is missing in minova_test. Run: npm run test:migration:timed');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  return current_database;
}

let revSeq = 1000;
const SECRET_TEXT = 'SECRET-ANSWER-TEXT node pointer';

async function main() {
  const db = await resetTestDb();
  check(db === 'minova_test', `tests are connected to "${db}" (must be minova_test)`);

  let server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'TIMED', name: 'Timed Test Course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Linked Lists' } });
  const mk = (i: number, type: 'MCQ' | 'SHORT_ANSWER' | 'PROBLEM_SOLVING') =>
    prisma.practiceQuestion.create({
      data: {
        courseId: course.id, topicId: topic.id, question: `${type} question ${i}`, difficulty: 'EASY', questionType: type, subtopic: `Sub${i % 3}`,
        options: type === 'MCQ' ? [{ letter: 'A', text: 'a' }, { letter: 'B', text: 'b' }, { letter: 'C', text: 'c' }, { letter: 'D', text: 'd' }] : [],
        correctAnswer: type === 'MCQ' ? 'A' : '', expectedConcepts: type === 'MCQ' ? undefined : ['node', 'pointer'],
      },
    });
  const bank = [];
  for (let i = 0; i < 7; i++) bank.push(await mk(i, 'MCQ'));
  for (let i = 0; i < 3; i++) bank.push(await mk(10 + i, 'SHORT_ANSWER'));
  for (let i = 0; i < 3; i++) bank.push(await mk(20 + i, 'PROBLEM_SOLVING'));

  // helpers -------------------------------------------------------------------------------------------------------
  const start = (s: Student, extra: object = {}) => api('POST', `/api/topics/${topic.id}/assessment/start`, s.token, { difficulty: 'EASY', acknowledgedRules: true, ...extra });
  const served = async (attemptId: string) => (await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })).servedQuestions as any[];
  const save = (s: Student, attemptId: string, body: object) => api('PUT', `/api/assessment-attempts/${attemptId}/answer`, s.token, body);
  const vis = (s: Student, attemptId: string, body: object) => api('POST', `/api/assessment-attempts/${attemptId}/visibility`, s.token, body);
  const submit = (s: Student, attemptId: string, body: object = {}) => api('POST', `/api/assessment-attempts/${attemptId}/submit`, s.token, body);
  const getAttempt = (s: Student, attemptId: string) => api('GET', `/api/assessment-attempts/${attemptId}`, s.token);
  const mastery = (s: Student) => prisma.topicMastery.findMany({ where: { userId: s.user.id } });
  const rowOf = (attemptId: string) => prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { timing: true } });
  /** Answer the first n questions correctly (MCQ: the frozen correct letter; written: a text containing the concepts). */
  async function answerN(s: Student, attemptId: string, n: number, onlyMcq = false) {
    const sv = await served(attemptId);
    let done = 0;
    for (const q of sv) {
      if (done >= n) break;
      if (onlyMcq && q.questionType !== 'MCQ') continue;
      const r = await save(s, attemptId, q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: q.correctAnswer, rev: ++revSeq } : { questionId: q.id, answerText: SECRET_TEXT, rev: revSeq });
      if (r.status !== 200) throw new Error(`save failed ${r.status} ${r.text}`);
      done++;
    }
    return sv;
  }

  // ===== 1. feature flag OFF = exactly the old behaviour ======================================================
  process.env.TIMED_ASSESSMENT_ENABLED = 'false';
  const F = await newStudent('flagoff');
  const offStart = await api('POST', `/api/topics/${topic.id}/assessment/start`, F.token, { difficulty: 'EASY' });
  check(offStart.status === 200 && offStart.json.timed === false && !offStart.json.timing, 'flag off: start needs no confirmation and returns an untimed attempt');
  check((await prisma.assessmentTiming.count()) === 0, 'flag off: no timing row is written');
  check((await save(F, offStart.json.attemptId, { questionId: offStart.json.questions[0].id, selectedAnswer: 'A' })).status === 404, 'flag off: the autosave route does not exist');
  check((await api('GET', `/api/topics/${topic.id}/assessment/state`, F.token)).json.timed === false, 'flag off: state reports timed:false');
  await prisma.assessmentAttempt.delete({ where: { id: offStart.json.attemptId } });
  process.env.TIMED_ASSESSMENT_ENABLED = 'true';

  // ===== 2. rules confirmation + server deadline + configurable limits ========================================
  const A = await newStudent('A');
  const noAck = await api('POST', `/api/topics/${topic.id}/assessment/start`, A.token, { difficulty: 'EASY' });
  check(noAck.status === 400 && noAck.json.code === 'RULES_NOT_ACKNOWLEDGED' && noAck.json.rules?.hiddenLimitSeconds === 10, 'starting without confirming the rules is refused and the rules are returned');
  check((await prisma.assessmentAttempt.count({ where: { userId: A.user.id } })) === 0, 'no attempt is created until the rules are confirmed');
  const stateBefore = await api('GET', `/api/topics/${topic.id}/assessment/state`, A.token);
  check(stateBefore.json.timed === true && stateBefore.json.rules.timeLimitMinutes.EASY === 15 && stateBefore.json.rules.timeLimitMinutes.MEDIUM === 20 && stateBefore.json.rules.timeLimitMinutes.HARD === 30 && stateBefore.json.rules.questionCount === 10, 'state exposes the backend-configured limits (15 / 20 / 30 min) and 10 questions');

  const t0 = nowMs();
  const a1 = await start(A);
  check(a1.status === 200 && a1.json.timed === true && a1.json.resumed === false, 'confirmed start creates a timed attempt');
  const rowA = await rowOf(a1.json.attemptId);
  check(rowA.timing !== null && rowA.timing.timeLimitSeconds === 900 && Math.abs(rowA.timing.deadlineAt.getTime() - (t0 + 900_000)) < 2000, 'deadline = server start + 15 min (set by the server)');
  check(a1.json.timing.remainingMs > 898_000 && a1.json.timing.remainingMs <= 900_000 && typeof a1.json.timing.serverNow === 'string', 'the response carries remaining time and the server clock for the countdown');
  check(a1.json.questions.length === 10 && !JSON.stringify(a1.json).includes('correctAnswer'), '10 questions are served and no correct answer leaks');
  const types = a1.json.questions.reduce((m: any, q: any) => ({ ...m, [q.questionType]: (m[q.questionType] || 0) + 1 }), {});
  check(types.MCQ === 6 && types.SHORT_ANSWER === 2 && types.PROBLEM_SOLVING === 2, 'the 6 MCQ / 2 short / 2 problem composition is unchanged');
  check(new Set(a1.json.questions.map((q: any) => q.id)).size === 10, 'no duplicate questions in an attempt');

  // ===== 3. time limits are frozen on a running attempt; client-sent timing fields are ignored ================
  process.env.ASSESSMENT_TIME_EASY_SECONDS = '60';
  const L = await newStudent('limit');
  const l1 = await start(L);
  check(l1.json.timing.timeLimitSeconds === 60 && l1.json.timing.remainingMs <= 60_000, 'a changed backend limit applies to NEW attempts');
  delete process.env.ASSESSMENT_TIME_EASY_SECONDS;
  const l2 = await start(L);
  check(l2.json.resumed === true && l2.json.timing.timeLimitSeconds === 60 && l2.json.timing.deadlineAt === l1.json.timing.deadlineAt, 'a running attempt keeps its frozen limit and deadline after a config change');
  const sv0 = await served(a1.json.attemptId);
  const q0 = sv0.find((q: any) => q.questionType === 'MCQ');
  const tamper = await save(A, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'B', rev: 1, deadlineAt: '2099-01-01T00:00:00Z', timeLimitSeconds: 99999, remainingMs: 9e9 });
  check(tamper.status === 200 && (await rowOf(a1.json.attemptId)).timing!.deadlineAt.getTime() === rowA.timing!.deadlineAt.getTime(), 'a client cannot extend time: deadline / limit fields in a request are ignored');

  // ===== 4. validation + isolation =====================================================================================
  check((await save(A, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'Z' })).status === 400, 'an option that does not exist is rejected');
  check((await save(A, a1.json.attemptId, { questionId: 'not-a-question', selectedAnswer: 'A' })).status === 400, 'a question that is not in the attempt is rejected');
  const writtenQ = sv0.find((q: any) => q.questionType !== 'MCQ');
  check((await save(A, a1.json.attemptId, { questionId: writtenQ.id, selectedAnswer: 'A' })).status === 400, 'a letter for a written question is rejected');
  check((await save(A, a1.json.attemptId, { questionId: writtenQ.id, answerText: 'x'.repeat(5001) })).status === 400, 'an over-long answer is rejected');
  check((await save(A, a1.json.attemptId, { selectedAnswer: 'A' })).status === 400, 'a save without a questionId is rejected');
  const B = await newStudent('B');
  const before = JSON.stringify((await rowOf(a1.json.attemptId)).timing!.savedAnswers);
  const isoCodes = [
    (await save(B, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'A' })).status,
    (await vis(B, a1.json.attemptId, { state: 'hidden' })).status,
    (await getAttempt(B, a1.json.attemptId)).status,
    (await submit(B, a1.json.attemptId, { answers: [] })).status,
  ];
  check(isoCodes.every((c) => c === 404), "student B cannot save to, report on, read or submit student A's attempt (all 404)", JSON.stringify(isoCodes));
  const afterIso = await rowOf(a1.json.attemptId);
  check(afterIso.status === 'in_progress' && JSON.stringify(afterIso.timing!.savedAnswers) === before && afterIso.timing!.hiddenSince === null && (await mastery(B)).length === 0, "A's attempt and B's data are untouched by those attempts");
  check((await api('PUT', `/api/assessment-attempts/${a1.json.attemptId}/answer`, null, { questionId: q0.id, selectedAnswer: 'A' })).status === 401, 'unauthenticated saves are rejected');

  // ===== 5. autosave, change of mind, stale retry, concurrency, refresh ============================================
  check((await save(A, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'a', rev: 2 })).json.answeredCount === 1, 'an answer is saved (letter normalised)');
  const stale = await save(A, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'C', rev: 1 });
  check(stale.status === 200 && stale.json.ignored === true && ((await rowOf(a1.json.attemptId)).timing!.savedAnswers as any)[q0.id].selectedAnswer === 'A', 'an older retry (lower rev) cannot overwrite a newer answer');
  await save(A, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'B', rev: 3 });
  check(((await rowOf(a1.json.attemptId)).timing!.savedAnswers as any)[q0.id].selectedAnswer === 'B', 'changing an answer saves the change');
  const mcqs = sv0.filter((q: any) => q.questionType === 'MCQ');
  const parallel = await Promise.all(mcqs.slice(1, 6).map((q: any) => save(A, a1.json.attemptId, { questionId: q.id, selectedAnswer: q.correctAnswer, rev: 1 })));
  check(parallel.every((r) => r.status === 200) && Object.keys((await rowOf(a1.json.attemptId)).timing!.savedAnswers as any).length === 6, 'five parallel saves of different questions are ALL kept (no lost update)');
  await save(A, a1.json.attemptId, { questionId: writtenQ.id, answerText: SECRET_TEXT, rev: 1 });
  advance(60_000);
  const refreshed = await start(A);
  check(refreshed.status === 200 && refreshed.json.resumed === true && refreshed.json.attemptId === a1.json.attemptId, 'refresh / return resumes the SAME attempt (no ack needed, nothing new created)');
  check(refreshed.json.timing.deadlineAt === a1.json.timing.deadlineAt, 'the deadline is NOT reset by a refresh');
  check(refreshed.json.timing.remainingMs < 845_000 && refreshed.json.timing.remainingMs > 835_000, 'remaining time kept counting while the student was away (about 14 min left)', String(refreshed.json.timing.remainingMs));
  check(refreshed.json.savedAnswers[q0.id].selectedAnswer === 'B' && refreshed.json.savedAnswers[writtenQ.id].answerText === SECRET_TEXT && Object.keys(refreshed.json.savedAnswers).length === 7, 'all saved answers (letters and written text) come back after a refresh');
  check(JSON.stringify(refreshed.json.questions.map((q: any) => q.id)) === JSON.stringify(a1.json.questions.map((q: any) => q.id)) && JSON.stringify(refreshed.json.questions[0].options) === JSON.stringify(a1.json.questions[0].options), 'same questions, same order, same option order after a refresh');
  check((await prisma.assessmentAttempt.count({ where: { userId: A.user.id } })) === 1, 'still exactly one attempt for this student');

  // ===== 6. server restart: all state is in the database ===============================================================
  await new Promise<void>((r) => server.close(() => r()));
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const afterRestart = await start(A);
  check(afterRestart.json.resumed === true && afterRestart.json.timing.deadlineAt === a1.json.timing.deadlineAt && Object.keys(afterRestart.json.savedAnswers).length === 7, 'after the HTTP server is stopped and started again the attempt, answers and deadline are intact');

  // ===== 7. tab hidden < 10 s =============================================================================================
  const h1 = await vis(A, a1.json.attemptId, { state: 'hidden' });
  check(h1.status === 200 && h1.json.recorded === true && (await rowOf(a1.json.attemptId)).timing!.hiddenSince !== null, 'hidden is recorded with a SERVER timestamp');
  advance(5_000);
  const v1 = await vis(A, a1.json.attemptId, { state: 'visible', hiddenForMs: 4800 });
  check(v1.status === 200 && v1.json.hadInterruption === true && v1.json.interruptionMs >= 5000 && v1.json.interruptionMs < 6000, 'back after 5 s: a warning-worthy interruption is reported');
  const afterShort = await rowOf(a1.json.attemptId);
  check(afterShort.status === 'in_progress' && afterShort.timing!.hiddenSince === null && (afterShort.timing!.visibilityEvents as any[]).length === 2, 'under 10 s: NOT submitted, the hidden marker is cleared, both events are logged');
  await vis(A, a1.json.attemptId, { state: 'hidden' });
  advance(9_000);
  const v2 = await vis(A, a1.json.attemptId, { state: 'visible' });
  check(v2.json.recorded === true && (await rowOf(a1.json.attemptId)).status === 'in_progress', 'hidden 9 s (inside the 10 s rule): still not submitted');
  check((await vis(A, a1.json.attemptId, { state: 'sideways' })).status === 400, 'an invalid visibility state is rejected');

  // ===== 8. manual submit: result fields, mastery once, idempotent replay ====================================
  await answerN(A, a1.json.attemptId, 10);
  const ctime = nowMs();
  const sub = await submit(A, a1.json.attemptId, { answers: [] });
  const rj = sub.json;
  check(sub.status === 200 && rj.status === 'completed' && rj.submitReason === 'MANUAL' && rj.autoSubmitted === false && rj.resultFlag === null, 'manual submit: reason MANUAL, not flagged AUTO_SUBMITTED');
  check(rj.score === 10 && rj.maxScore === 10 && rj.percentage === 100 && rj.correctCount === 10 && rj.incorrectCount === 0 && rj.unansweredCount === 0 && rj.attemptedAccuracy === 100 && rj.provisional === false, 'manual full-answer result: 10/10, counts and accuracy', JSON.stringify({ s: rj.score, m: rj.maxScore, c: rj.correctCount }));
  const m1 = await mastery(A);
  check(m1.length === 1 && m1[0].attempts === 1 && m1[0].masteryPercentage === 100, 'mastery was updated exactly once (100%)');
  check(rj.passed === true && rj.unlockedNextDifficulty === 'MEDIUM' && rj.passThreshold === 80, 'pass threshold / unlock rules unchanged: 100% passes Easy and unlocks Medium');
  const dup = await submit(A, a1.json.attemptId, { answers: [] });
  check(dup.status === 200 && dup.json.alreadySubmitted === true && dup.json.score === 10 && (await mastery(A))[0].attempts === 1, 'a duplicate submit returns the stored result and changes nothing (mastery still attempts=1)');
  check((await save(A, a1.json.attemptId, { questionId: q0.id, selectedAnswer: 'A' })).status === 409, 'saving after the end is refused (409)');
  check((await api('GET', `/api/topics/${topic.id}/assessment/state`, A.token)).json.difficulties.MEDIUM.unlocked === true, 'Medium is now unlocked in the state endpoint');
  void ctime;

  // ===== 9. timeout via the student's request (lazy settle) with PARTIAL answers =====================================
  const C = await newStudent('C');
  const c1 = await start(C);
  await answerN(C, c1.json.attemptId, 4, true); // 4 correct MCQ, 6 unanswered
  advance(900_000 + 1000); // deadline passed, still inside the grace
  const stAtDeadline = await getAttempt(C, c1.json.attemptId);
  check(stAtDeadline.json.timing.remainingMs === 0 && stAtDeadline.json.status === 'in_progress', 'at the deadline the countdown shows 0 and the server waits out the grace before finalising');
  const cSaved = (await rowOf(c1.json.attemptId)).timing!.savedAnswers as any;
  const cFree = (await served(c1.json.attemptId)).find((q: any) => q.questionType === 'MCQ' && !cSaved[q.id]);
  const lateNoProof = await save(C, c1.json.attemptId, { questionId: cFree.id, selectedAnswer: 'A', rev: 1 });
  check(lateNoProof.status === 409 && lateNoProof.json.code === 'DEADLINE_PASSED', 'a save after the deadline with no proof of timing is refused: the grace is not extra exam time');
  advance(5_000); // beyond deadline + grace
  const settle = await getAttempt(C, c1.json.attemptId);
  check(settle.json.status === 'completed' && settle.json.autoSubmitted === true && settle.json.submitReason === 'TIMEOUT', 'past deadline + grace the attempt is finalised by the server as TIMEOUT (no client involved)');
  const cr = settle.json.result;
  check(cr.resultFlag === 'AUTO_SUBMITTED' && cr.score === 4 && cr.maxScore === 10 && cr.percentage === 40, 'partial result: earned 4 of 10 possible marks (blanks get 0)', JSON.stringify([cr.score, cr.maxScore]));
  check(cr.correctCount === 4 && cr.incorrectCount === 0 && cr.unansweredCount === 6 && cr.answeredCount === 4 && cr.attemptedAccuracy === 100, 'counts: 4 correct, 0 incorrect, 6 unanswered; accuracy on attempted answers 100%');
  const mC = await mastery(C);
  check(mC.length === 1 && mC[0].attempts === 1 && mC[0].masteryPercentage === 40, 'auto-submitted attempt with answers follows the normal mastery pipeline (40%, once)');
  check((await api('GET', `/api/topics/${topic.id}/assessment/state`, C.token)).json.difficulties.MEDIUM.unlocked === false, '40% does not unlock Medium (thresholds unchanged)');
  const endedStart = await start(C);
  check(endedStart.status === 200 && endedStart.json.resumed === false, 'after the ended attempt a fresh attempt can be started on request');
  await prisma.assessmentAttempt.delete({ where: { id: endedStart.json.attemptId } });

  // ===== 10. grace window: an answer made in time but delivered late =========================================================
  const G = await newStudent('G');
  const g1 = await start(G);
  const gsv = await served(g1.json.attemptId);
  const gm = gsv.filter((q: any) => q.questionType === 'MCQ');
  const dl = new Date(g1.json.timing.deadlineAt).getTime();
  await save(G, g1.json.attemptId, { questionId: gm[0].id, selectedAnswer: gm[0].correctAnswer, rev: 1 });
  advance(900_000 + 2000);
  const inTime = await save(G, g1.json.attemptId, { questionId: gm[1].id, selectedAnswer: gm[1].correctAnswer, rev: 1, answeredAt: dl - 800 });
  check(inTime.status === 200, 'inside the 5 s grace, an answer made 0.8 s BEFORE the deadline is accepted (network latency)');
  const claimedLate = await save(G, g1.json.attemptId, { questionId: gm[2].id, selectedAnswer: gm[2].correctAnswer, rev: 1, answeredAt: dl + 500 });
  check(claimedLate.status === 409 && claimedLate.json.code === 'DEADLINE_PASSED', 'an answer made AFTER the deadline is refused even inside the grace window');
  const futureClaim = await save(G, g1.json.attemptId, { questionId: gm[2].id, selectedAnswer: gm[2].correctAnswer, rev: 1, answeredAt: nowMs() + 60_000 });
  check(futureClaim.status === 409, 'a made-up future timestamp is refused');
  const lateSubmit = await submit(G, g1.json.attemptId, { answers: [{ questionId: gm[3].id, selectedAnswer: gm[3].correctAnswer }] });
  check(lateSubmit.status === 200 && lateSubmit.json.submitReason === 'TIMEOUT' && lateSubmit.json.score === 2 && lateSubmit.json.answeredCount === 2, 'a submit that arrives after the deadline is TIMEOUT and grades only the SAVED answers (late body ignored)', JSON.stringify([lateSubmit.json.score, lateSubmit.json.submitReason]));

  // ===== 11. sweeper (also the startup sweep after a restart) + idempotency ============================================
  const S = await newStudent('S');
  const s1 = await start(S);
  await answerN(S, s1.json.attemptId, 1, true);
  advance(900_000 + 6000);
  const sw1 = await sweepTimedAttempts();
  check(sw1.finalised >= 1, 'the sweeper finalises an abandoned, overdue attempt on its own');
  const rowS = await rowOf(s1.json.attemptId);
  check(rowS.status === 'completed' && rowS.timing!.submitReason === 'TIMEOUT' && rowS.timing!.autoSubmitted === true && rowS.score === 1, 'swept attempt: TIMEOUT, AUTO_SUBMITTED, graded from the saved answer');
  const sw2 = await sweepTimedAttempts();
  check(sw2.finalised === 0 && (await mastery(S))[0].attempts === 1, 'a second sweep finalises nothing and does not touch mastery again');

  // ===== 12. EXPIRED_EMPTY ================================================================================================
  const E = await newStudent('E');
  const e1 = await start(E);
  const pathsBefore = await prisma.learningPath.count({ where: { userId: E.user.id } });
  advance(900_000 + 6000);
  await sweepTimedAttempts();
  const rowE = await rowOf(e1.json.attemptId);
  check(rowE.status === 'expired' && rowE.timing!.submitReason === 'EXPIRED_EMPTY' && rowE.timing!.autoSubmitted === true && rowE.score === null && rowE.percentage === null, 'no saved answers: finalised as EXPIRED_EMPTY (status expired, no score)');
  check((await mastery(E)).length === 0 && (await prisma.learningPath.count({ where: { userId: E.user.id } })) === pathsBefore && (await prisma.learningPathItem.count()) >= 0, 'EXPIRED_EMPTY creates no mastery row and no learning path');
  const eState = await api('GET', `/api/topics/${topic.id}/assessment/state`, E.token);
  check(eState.json.difficulties.EASY.bestPercentage === null && eState.json.difficulties.MEDIUM.unlocked === false && eState.json.activeAttempt === null, 'EXPIRED_EMPTY has no unlock effect and is not "in progress" any more');
  const eGet = await getAttempt(E, e1.json.attemptId);
  check(eGet.json.status === 'expired' && eGet.json.result?.submitReason === 'EXPIRED_EMPTY' && eGet.json.result.resultFlag === 'AUTO_SUBMITTED' && eGet.json.result.unansweredCount === 10 && eGet.json.result.score === null && /not scored/.test(eGet.json.result.notice), 'its result says: AUTO_SUBMITTED, 10 unanswered, not scored');
  const profile = await api('GET', '/api/profile/summary', E.token);
  void profile;
  check((await prisma.assessmentAttempt.count({ where: { userId: E.user.id, status: 'completed' } })) === 0, 'it is not counted as a completed assessment anywhere');
  // an expired-while-away attempt is reported as ended when the student comes back to resume
  const E2 = await newStudent('E2');
  const e2 = await start(E2);
  await answerN(E2, e2.json.attemptId, 2, true);
  advance(900_000 + 6000);
  const ended = await start(E2);
  check(ended.status === 409 && ended.json.code === 'ATTEMPT_ENDED' && ended.json.result?.submitReason === 'TIMEOUT' && (await prisma.assessmentAttempt.count({ where: { userId: E2.user.id } })) === 1, 'resuming after time ran out reports ATTEMPT_ENDED with the result; nothing is silently restarted');

  // ===== 13. hidden > 10 s ==================================================================================================
  const H = await newStudent('H');
  const hh = await start(H);
  await answerN(H, hh.json.attemptId, 3, true);
  await vis(H, hh.json.attemptId, { state: 'hidden' });
  advance(13_000);
  const back = await vis(H, hh.json.attemptId, { state: 'visible' });
  check(back.status === 200 && back.json.autoSubmitted === true && back.json.submitReason === 'HIDDEN_TIMEOUT' && back.json.result.resultFlag === 'AUTO_SUBMITTED', 'returning after 13 s hidden: auto-submitted as HIDDEN_TIMEOUT and flagged AUTO_SUBMITTED');
  check(back.json.result.score === 3 && back.json.result.unansweredCount === 7 && (await mastery(H))[0].attempts === 1, 'hidden-timeout result: saved answers graded, blanks zero, mastery once');
  // hidden with the page never returning: the SERVER enforces it
  const H2 = await newStudent('H2');
  const hh2 = await start(H2);
  await answerN(H2, hh2.json.attemptId, 2, true);
  await vis(H2, hh2.json.attemptId, { state: 'hidden' });
  advance(8_000);
  check((await sweepTimedAttempts()).finalised === 0 && (await rowOf(hh2.json.attemptId)).status === 'in_progress', 'sweeper leaves a page hidden for only 8 s alone');
  advance(5_000);
  await sweepTimedAttempts();
  const r2 = await rowOf(hh2.json.attemptId);
  check(r2.status === 'completed' && r2.timing!.submitReason === 'HIDDEN_TIMEOUT', 'a page hidden for 13 s and never reported back is auto-submitted by the server sweep (no client needed)');
  // hidden with no answers
  const H3 = await newStudent('H3');
  const hh3 = await start(H3);
  await vis(H3, hh3.json.attemptId, { state: 'hidden' });
  advance(14_000);
  const back3 = await vis(H3, hh3.json.attemptId, { state: 'visible' });
  check(back3.json.autoSubmitted === true && back3.json.result.submitReason === 'EXPIRED_EMPTY' && (await mastery(H3)).length === 0, 'hidden > 10 s with nothing answered: EXPIRED_EMPTY, no mastery');
  // lost "hidden" beacon: the client's own report is used only then
  const H4 = await newStudent('H4');
  const hh4 = await start(H4);
  await answerN(H4, hh4.json.attemptId, 1, true);
  const shortClaim = await vis(H4, hh4.json.attemptId, { state: 'visible', hiddenForMs: 3000 });
  check(shortClaim.json.recorded === true && (await rowOf(hh4.json.attemptId)).status === 'in_progress', 'a client-reported 3 s absence with no server record does not submit');
  const longClaim = await vis(H4, hh4.json.attemptId, { state: 'visible', hiddenForMs: 25_000 });
  check(longClaim.json.autoSubmitted === true && longClaim.json.submitReason === 'HIDDEN_TIMEOUT', 'if the hidden report was lost (offline), a client-reported 25 s absence still triggers the rule');
  const events = ((await rowOf(hh4.json.attemptId)).timing!.visibilityEvents as any[]);
  check(events.some((e) => e.clientReportedHiddenMs === 25000), 'such a decision is marked client-reported in the audit trail');
  // client fast path validation
  const H5 = await newStudent('H5');
  const hh5 = await start(H5);
  await answerN(H5, hh5.json.attemptId, 1, true);
  const early = await submit(H5, hh5.json.attemptId, { reason: 'HIDDEN_TIMEOUT' });
  check(early.status === 409 && early.json.code === 'NOT_DUE' && (await rowOf(hh5.json.attemptId)).status === 'in_progress', "the client's 10 s timer cannot end the exam unless the server also saw the page hidden that long");
  await vis(H5, hh5.json.attemptId, { state: 'hidden' });
  advance(10_500);
  const fast = await submit(H5, hh5.json.attemptId, { reason: 'HIDDEN_TIMEOUT' });
  check(fast.status === 200 && fast.json.submitReason === 'HIDDEN_TIMEOUT' && fast.json.autoSubmitted === true, "once the server agrees (hidden ~10.5 s), the client's fast-path submit is accepted as HIDDEN_TIMEOUT");

  // ===== 14. simultaneous timer + visibility + manual + read: ONE submission =============================================
  const X = await newStudent('X');
  const x1 = await start(X);
  await answerN(X, x1.json.attemptId, 5, true);
  advance(900_000 + 500);
  evalCalls = 0;
  const burst = await Promise.all([
    submit(X, x1.json.attemptId, { reason: 'TIMEOUT', answers: [] }),
    vis(X, x1.json.attemptId, { state: 'visible', hiddenForMs: 20_000 }),
    submit(X, x1.json.attemptId, { answers: [] }),
    submit(X, x1.json.attemptId, { reason: 'HIDDEN_TIMEOUT', hiddenForMs: 30_000 }),
    getAttempt(X, x1.json.attemptId),
    sweepTimedAttempts().then(() => ({ status: 200, json: null })),
  ]);
  check(burst.every((r) => [200, 202, 409].includes(r.status)), 'every concurrent request ends in a defined, safe response', JSON.stringify(burst.map((r) => r.status)));
  const xm = await mastery(X);
  check(xm.length === 1 && xm[0].attempts === 1 && xm[0].masteryPercentage === 50, 'simultaneous timer + visibility + manual events: mastery blended exactly ONCE (attempts=1, 50%)', JSON.stringify(xm.map((m) => [m.attempts, m.masteryPercentage])));
  const xr = await rowOf(x1.json.attemptId);
  check(xr.status === 'completed' && xr.score === 5 && (await prisma.assessmentAttempt.count({ where: { userId: X.user.id, status: 'completed' } })) === 1, 'exactly one finalised result exists for the attempt');
  check(evalCalls === 0, 'no AI call was made for MCQ-only answers (and none was duplicated)');
  const replays = burst.filter((r) => r.status === 200 && r.json && r.json.score !== undefined && r.json.score !== null);
  check(replays.every((r) => r.json.score === 5), 'every response that carries a result carries the same result');

  // ===== 15. short-answer evaluation delay / failure =========================================================================
  const W = await newStudent('W');
  const w1 = await start(W);
  await answerN(W, w1.json.attemptId, 10); // includes 4 written answers
  groqMode = 'slow';
  evalCalls = 0;
  const firstP = submit(W, w1.json.attemptId, { answers: [] });
  await sleep(150);
  const second = await submit(W, w1.json.attemptId, { answers: [] });
  check(second.status === 202 && second.json.status === 'grading', 'while AI grading is slow a second submit gets 202 "grading" instead of starting a second grading');
  const polled = await getAttempt(W, w1.json.attemptId);
  check(polled.json.status === 'grading' && polled.json.result === null, 'polling the attempt during grading reports grading with no result yet');
  const firstRes = await firstP;
  check(firstRes.status === 200 && evalCalls === 4 && firstRes.json.score === 10 && firstRes.json.provisional === false, 'the first submit completes; the AI grader ran once per written answer (4), not twice', JSON.stringify([firstRes.status, evalCalls]));
  groqMode = 'ok';
  const V = await newStudent('V');
  const v1a = await start(V);
  await answerN(V, v1a.json.attemptId, 10);
  groqMode = 'down';
  const prov = await submit(V, v1a.json.attemptId, { answers: [] });
  check(prov.status === 200 && prov.json.provisional === true, 'AI unavailable: the result is labelled provisional');
  const provMastery = (await mastery(V))[0].masteryPercentage;
  check(Object.values(prov.json.results).some((r: any) => r.source === 'fallback'), 'the provisional marks come from the keyword fallback and say so per question');
  groqMode = 'ok';
  advance(3_600_000);
  await sweepTimedAttempts();
  const provAgain = await getAttempt(V, v1a.json.attemptId);
  check(provAgain.json.result.provisional === true && provAgain.json.result.score === prov.json.score && (await mastery(V))[0].masteryPercentage === provMastery && (await mastery(V))[0].attempts === 1, 'no automatic re-grade: later the score, the label and mastery are unchanged');

  // ===== 16. stale grading claim recovery ====================================================================================
  const T = await newStudent('T');
  const tt = await start(T);
  await answerN(T, tt.json.attemptId, 2, true);
  await prisma.assessmentAttempt.update({ where: { id: tt.json.attemptId }, data: { status: 'grading' } });
  await prisma.assessmentTiming.update({ where: { attemptId: tt.json.attemptId }, data: { gradingStartedAt: new Date(nowMs() - 6 * 60_000) } });
  const rel = await sweepTimedAttempts();
  check(rel.released === 1 && (await rowOf(tt.json.attemptId)).status === 'in_progress', 'a grading claim stuck for 6 minutes (crashed request) is handed back');
  advance(900_000 + 6000);
  await sweepTimedAttempts();
  check((await rowOf(tt.json.attemptId)).status === 'completed' && (await rowOf(tt.json.attemptId)).score === 2, 'and the attempt is then finalised from its saved answers');
  const T2 = await newStudent('T2');
  const tt2 = await start(T2);
  await prisma.assessmentAttempt.update({ where: { id: tt2.json.attemptId }, data: { status: 'grading' } });
  await prisma.assessmentTiming.update({ where: { attemptId: tt2.json.attemptId }, data: { gradingStartedAt: new Date(nowMs() - 20_000) } });
  await sweepTimedAttempts();
  check((await rowOf(tt2.json.attemptId)).status === 'grading', 'a claim that is only 20 s old (grading in progress) is NOT interfered with');

  // ===== 17. legacy in-progress attempt (no deadline) gets a fresh server deadline on resume =================================
  const Lg = await newStudent('legacy');
  const lq = bank.slice(0, 2);
  const lserved = [
    { id: lq[0].id, questionType: 'MCQ', question: lq[0].question, subtopic: lq[0].subtopic, options: lq[0].options, correctAnswer: 'A', maxScore: 1 },
    { id: bank[7].id, questionType: 'SHORT_ANSWER', question: bank[7].question, subtopic: bank[7].subtopic, maxScore: 1 },
  ];
  const legacy = await prisma.assessmentAttempt.create({ data: { userId: Lg.user.id, courseId: course.id, topicId: topic.id, difficulty: 'EASY', questionIds: lserved.map((q) => q.id), servedQuestions: lserved as never, status: 'in_progress' } });
  const lstate = await api('GET', `/api/topics/${topic.id}/assessment/state`, Lg.token);
  check(lstate.json.activeAttempt?.id === legacy.id && !lstate.json.activeAttempt.timing, 'state: a legacy attempt is shown as resumable with no timer yet');
  const lNoAck = await api('POST', `/api/topics/${topic.id}/assessment/start`, Lg.token, { difficulty: 'EASY' });
  check(lNoAck.status === 400 && lNoAck.json.code === 'RULES_NOT_ACKNOWLEDGED' && (await prisma.assessmentTiming.count({ where: { attemptId: legacy.id } })) === 0, 'resuming a legacy attempt also needs the rules confirmed; no timer starts without it');
  const lStart = await start(Lg);
  check(lStart.status === 200 && lStart.json.attemptId === legacy.id && lStart.json.legacyTimerStarted === true && lStart.json.timing.deadlineSource === 'LEGACY_RESUME' && lStart.json.timing.remainingMs > 898_000, 'legacy attempt receives a fresh SERVER deadline (15 min) and the response flags the new timer');
  advance(60_000);
  const lAgain = await start(Lg);
  check(lAgain.json.legacyTimerStarted === false && lAgain.json.timing.deadlineAt === lStart.json.timing.deadlineAt, 'the legacy timer is issued once; later resumes do not reset it');
  const lParallel = await newStudent('legacy2');
  const legacy2 = await prisma.assessmentAttempt.create({ data: { userId: lParallel.user.id, courseId: course.id, topicId: topic.id, difficulty: 'EASY', questionIds: lserved.map((q) => q.id), servedQuestions: lserved as never, status: 'in_progress' } });
  const pair = await Promise.all([start(lParallel), start(lParallel)]);
  check(pair.every((r) => r.status === 200) && pair[0].json.timing.deadlineAt === pair[1].json.timing.deadlineAt && (await prisma.assessmentTiming.count({ where: { attemptId: legacy2.id } })) === 1, 'two simultaneous legacy resumes end up with ONE deadline');

  // ===== 18. network drop: an offline student keeps the clock running; nothing is lost =======================================
  const N = await newStudent('N');
  const n1 = await start(N);
  await answerN(N, n1.json.attemptId, 3, true);
  advance(600_000); // 10 minutes offline, tab visible
  const nBack = await start(N);
  check(nBack.json.resumed === true && nBack.json.timing.remainingMs < 305_000 && nBack.json.timing.remainingMs > 295_000 && Object.keys(nBack.json.savedAnswers).length === 3, 'after 10 minutes offline the timer kept running (about 5 min left) and the 3 saved answers are there');
  advance(400_000);
  const nLate = await save(N, n1.json.attemptId, { questionId: (await served(n1.json.attemptId))[9].id, selectedAnswer: 'A', rev: 1 });
  check(nLate.status === 409 && (await rowOf(n1.json.attemptId)).status === 'completed' && (await rowOf(n1.json.attemptId)).score === 3, 'an offline student who reconnects after the deadline is told it ended; the 3 saved answers were graded');

  // ===== 19. parity: the same answers give the same official result with and without timing ==================================
  const P = await newStudent('parityLegacy');
  const Q = await newStudent('parityTimed');
  groqMode = 'ok';
  const pServed = [
    { id: bank[0].id, questionType: 'MCQ', question: bank[0].question, subtopic: bank[0].subtopic, options: bank[0].options, correctAnswer: 'A', maxScore: 1 },
    { id: bank[1].id, questionType: 'MCQ', question: bank[1].question, subtopic: bank[1].subtopic, options: bank[1].options, correctAnswer: 'A', maxScore: 1 },
    { id: bank[7].id, questionType: 'SHORT_ANSWER', question: bank[7].question, subtopic: bank[7].subtopic, maxScore: 1 },
  ];
  const pLegacy = await prisma.assessmentAttempt.create({ data: { userId: P.user.id, courseId: course.id, topicId: topic.id, difficulty: 'EASY', questionIds: pServed.map((q) => q.id), servedQuestions: pServed as never, status: 'in_progress' } });
  const qStart = await start(Q);
  await prisma.assessmentAttempt.update({ where: { id: qStart.json.attemptId }, data: { questionIds: pServed.map((q) => q.id), servedQuestions: pServed as never } });
  const pAnswers = [{ questionId: bank[0].id, selectedAnswer: 'A' }, { questionId: bank[1].id, selectedAnswer: 'B' }, { questionId: bank[7].id, answerText: 'a node and a pointer' }];
  const pr = await submit(P, pLegacy.id, { answers: pAnswers });
  const qr = await submit(Q, qStart.json.attemptId, { answers: pAnswers });
  check(pr.status === 200 && qr.status === 200 && pr.json.score === qr.json.score && pr.json.maxScore === qr.json.maxScore && pr.json.percentage === qr.json.percentage, 'same answers: identical score, maximum and percentage with and without the timer', JSON.stringify([pr.json.score, qr.json.score]));
  check(JSON.stringify(pr.json.topicMastery) === JSON.stringify(qr.json.topicMastery) && JSON.stringify(pr.json.subtopicBreakdown) === JSON.stringify(qr.json.subtopicBreakdown) && pr.json.passed === qr.json.passed && JSON.stringify(pr.json.unlockedNextDifficulty) === JSON.stringify(qr.json.unlockedNextDifficulty), 'same answers: identical mastery blend, subtopic breakdown, pass result and unlock outcome');
  check(pr.json.submitReason === undefined && qr.json.submitReason === 'MANUAL', 'untimed submit has no timing fields; timed submit adds them');
  const pLegacyAgain = await submit(P, pLegacy.id, { answers: pAnswers });
  check(pLegacyAgain.status === 409, 'untimed duplicate submit is still rejected with 409, exactly as before');

  // ===== 20. privacy of logs ==========================================================================================
  const allLogs = logLines.join('\n');
  check(!allLogs.includes('SECRET-ANSWER-TEXT'), "student answer text never appears in the logs");
  check(!allLogs.includes('itest-groq-key'), 'no API key appears in the logs');

  setClockForTests(null);
  say(`\n${passed} passed, ${failed} failed (timed assessment on minova_test)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (e) => {
  say(`FAIL (crash): ${e instanceof Error ? e.stack || e.message : e}`);
  setClockForTests(null);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
