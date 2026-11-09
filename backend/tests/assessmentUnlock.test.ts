/**
 * Regression guard for the Adaptive ASSESSMENT Hub's approved level rules (this file only OBSERVES them; it changes nothing):
 *   Easy >= 80% unlocks Medium; Medium >= 85% unlocks Hard; Hard has no further tier; a failure never relocks a level
 *   already unlocked; a locked level cannot be started; the state survives refresh / a new login.
 * Real Express app + real `minova_test` PostgreSQL. The timed-assessment flag is OFF here (the plain, untimed hub).
 *
 * Run: npm run test:unlock
 */

import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';
delete process.env.TIMED_ASSESSMENT_ENABLED;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); }
}
console.log = () => undefined;
console.error = () => undefined;

let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function newStudent(tag: string) {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `UL ${tag} ${n}`, studentId: `UL-${n}-${Date.now()}`, email: `ul-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}
type Student = Awaited<ReturnType<typeof newStudent>>;

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'ULC', name: 'Unlock Course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Unlock Topic' } });
  // each level's bank: 13 multiple-choice questions, 1 mark each (so a real submit can score 70% / 80% exactly)
  for (const d of ['EASY', 'MEDIUM', 'HARD'] as const) {
    for (let i = 0; i < 13; i++) {
      await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} ${i}`, difficulty: d, questionType: 'MCQ', subtopic: `S${i % 3}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: l })), correctAnswer: 'A' } });
    }
  }
  const state = (s: Student) => api('GET', `/api/topics/${topic.id}/assessment/state`, s.token);
  const start = (s: Student, difficulty: string) => api('POST', `/api/topics/${topic.id}/assessment/start`, s.token, { difficulty });
  /** A finished attempt with a given percentage (test data only), exactly like a finalised assessment row. */
  const finished = (s: Student, difficulty: string, percentage: number) =>
    prisma.assessmentAttempt.create({ data: { userId: s.user.id, courseId: course.id, topicId: topic.id, difficulty, questionIds: [], servedQuestions: [], status: 'completed', score: percentage / 10, maxScore: 10, percentage, completedAt: new Date() } });
  /** Real flow: start, answer `right` of the 10 questions correctly, submit. */
  async function play(s: Student, difficulty: string, right: number) {
    const st = await start(s, difficulty);
    if (st.status !== 200) return { start: st, submit: null as any };
    const attempt = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st.json.attemptId } });
    const served = attempt.servedQuestions as any[];
    const answers = served.map((q, i) => ({ questionId: q.id, selectedAnswer: i < right ? q.correctAnswer : (q.correctAnswer === 'A' ? 'B' : 'A') }));
    const submit = await api('POST', `/api/assessment-attempts/${st.json.attemptId}/submit`, s.token, { answers });
    return { start: st, submit };
  }

  // ===== EASY -> MEDIUM at exactly 80% =====
  const E = await newStudent('easy');
  let s0 = (await state(E)).json.difficulties;
  check(s0.EASY.unlocked === true && s0.MEDIUM.unlocked === false && s0.HARD.unlocked === false, 'a new student starts with only EASY unlocked');
  check(s0.EASY.passThreshold === 80 && s0.MEDIUM.passThreshold === 85 && s0.HARD.passThreshold === null, 'thresholds reported: Easy 80, Medium 85, Hard none');
  check((await start(E, 'MEDIUM')).status === 403 && (await start(E, 'HARD')).status === 403, 'locked levels cannot be started (403)');
  const p70 = await play(E, 'EASY', 7);
  check(p70.submit.status === 200 && p70.submit.json.percentage === 70 && p70.submit.json.passed === false && p70.submit.json.unlockedNextDifficulty === null, 'EASY 7/10 = 70%: not passed, nothing unlocked');
  check((await state(E)).json.difficulties.MEDIUM.unlocked === false && (await start(E, 'MEDIUM')).status === 403, '...Medium stays locked');
  await finished(E, 'EASY', 79.9);
  check((await state(E)).json.difficulties.MEDIUM.unlocked === false, 'EASY 79.9% does not unlock MEDIUM');
  const p80 = await play(E, 'EASY', 8);
  check(p80.submit.status === 200 && p80.submit.json.percentage === 80 && p80.submit.json.passed === true && p80.submit.json.unlockedNextDifficulty === 'MEDIUM', 'EASY 8/10 = 80% passes and unlocks MEDIUM (real submit)');
  const sE = (await state(E)).json.difficulties;
  check(sE.MEDIUM.unlocked === true && sE.HARD.unlocked === false && sE.EASY.bestPercentage === 80, 'state after it: MEDIUM unlocked, HARD still locked, best Easy = 80');
  check((await start(E, 'MEDIUM')).status === 200, 'MEDIUM now starts and loads its questions');

  // ===== MEDIUM -> HARD at exactly 85% =====
  const M = await newStudent('medium');
  await finished(M, 'EASY', 100);
  await finished(M, 'MEDIUM', 84.9);
  check((await state(M)).json.difficulties.HARD.unlocked === false && (await start(M, 'HARD')).status === 403, 'MEDIUM 84.9% does not unlock HARD');
  await finished(M, 'MEDIUM', 85);
  const sM = (await state(M)).json.difficulties;
  check(sM.HARD.unlocked === true && sM.MEDIUM.bestPercentage === 85, 'MEDIUM 85% unlocks HARD');
  check((await start(M, 'HARD')).status === 200, 'HARD loads once unlocked');

  // ===== HARD failure never relocks or resets anything =====
  await prisma.topicMastery.create({ data: { userId: M.user.id, courseId: course.id, topicId: topic.id, masteryPercentage: 72, status: 'Developing', attempts: 4 } });
  const before = await prisma.assessmentAttempt.count({ where: { userId: M.user.id, status: 'completed' } });
  await prisma.assessmentAttempt.deleteMany({ where: { userId: M.user.id, status: 'in_progress' } }); // drop the HARD attempt we just opened, keep the history
  const hardFail = await play(M, 'HARD', 2);
  check(hardFail.submit.status === 200 && hardFail.submit.json.percentage === 20 && hardFail.submit.json.passed === null && hardFail.submit.json.unlockedNextDifficulty === null, 'HARD 2/10 = 20%: recorded, no higher tier exists');
  const sAfter = (await state(M)).json.difficulties;
  check(sAfter.EASY.unlocked && sAfter.MEDIUM.unlocked && sAfter.HARD.unlocked && sAfter.EASY.bestPercentage === 100 && sAfter.MEDIUM.bestPercentage === 85 && sAfter.HARD.bestPercentage === 20, 'after the HARD failure every level is still unlocked and earlier best scores are intact');
  check((await prisma.assessmentAttempt.count({ where: { userId: M.user.id, status: 'completed' } })) === before + 1, 'no earlier completed attempt was removed or altered by the failure');
  const mastery = await prisma.topicMastery.findMany({ where: { userId: M.user.id } });
  check(mastery.length === 1, 'mastery row for the topic still exists after the HARD failure (the official blend ran once; nothing was deleted)');

  // ===== a later worse retake never relocks =====
  await play(E, 'EASY', 3);
  check((await state(E)).json.difficulties.MEDIUM.unlocked === true && (await state(E)).json.difficulties.EASY.bestPercentage === 80, 'a later worse EASY retake (30%) does not relock MEDIUM; best score stays 80');

  // ===== refresh / new login / other students =====
  const relog = { ...M, token: signToken({ userId: M.user.id, email: M.user.email }) };
  const sRe = (await state(relog)).json.difficulties;
  check(sRe.HARD.unlocked === true && sRe.MEDIUM.unlocked === true, 'a brand-new login token sees the same unlock state (it lives in the database)');
  const O = await newStudent('other');
  const sO = (await state(O)).json.difficulties;
  check(sO.MEDIUM.unlocked === false && sO.HARD.unlocked === false && (await start(O, 'HARD')).status === 403, "another student's progress never unlocks anything for this student");
  check((await api('GET', `/api/topics/${topic.id}/assessment/state`, null)).status === 401, 'unauthenticated: 401');

  say(`\n${passed} passed, ${failed} failed (assessment hub level rules, regression guard)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
