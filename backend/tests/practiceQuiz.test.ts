/**
 * Adaptive PRACTICE quiz (rolling-window engine: GET /topics/:id/practice/next + POST /practice/submit).
 * This is NOT the Adaptive Assessment Hub (level-locked, timed). Real Express app + real `minova_test` PostgreSQL.
 * No AI provider is involved in the practice quiz (it is multiple-choice only).
 *
 * Run: npm run test:practice
 */

import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';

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
  const user = await prisma.user.create({ data: { name: `PQ ${tag} ${n}`, studentId: `PQ-${n}-${Date.now()}`, email: `pq-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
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

  // ---------- fixtures: two courses, a rich topic, a topic with no EASY questions ----------
  const courseA = await prisma.course.create({ data: { code: 'PQA', name: 'Practice Course A' } });
  const courseB = await prisma.course.create({ data: { code: 'PQB', name: 'Practice Course B' } });
  const alpha = await prisma.topic.create({ data: { courseId: courseA.id, name: 'Alpha' } });
  const noEasy = await prisma.topic.create({ data: { courseId: courseA.id, name: 'NoEasy' } });
  const beta = await prisma.topic.create({ data: { courseId: courseB.id, name: 'Beta' } });
  const mkQ = (courseId: string, topicId: string, difficulty: 'EASY' | 'MEDIUM' | 'HARD', i: number, extra: object = {}) =>
    prisma.practiceQuestion.create({
      data: {
        courseId, topicId, question: `${difficulty} question ${i}`, difficulty, questionType: 'MCQ', subtopic: null,
        options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `${difficulty}-${i}-option-${l}` })),
        correctAnswer: ['A', 'B', 'C', 'D'][i % 4], explanation: `Because of ${difficulty} ${i}`, ...extra,
      },
    });
  const alphaQ = { EASY: [] as any[], MEDIUM: [] as any[], HARD: [] as any[] };
  for (let i = 0; i < 4; i++) alphaQ.EASY.push(await mkQ(courseA.id, alpha.id, 'EASY', i));
  for (let i = 0; i < 6; i++) alphaQ.MEDIUM.push(await mkQ(courseA.id, alpha.id, 'MEDIUM', i));
  for (let i = 0; i < 4; i++) alphaQ.HARD.push(await mkQ(courseA.id, alpha.id, 'HARD', i));
  // questions that must NEVER be served by the practice quiz: the assessment bank (has a subtopic) and follow-up questions
  const assessmentBankQ = await mkQ(courseA.id, alpha.id, 'MEDIUM', 90, { subtopic: 'Assessment only' });
  const followUpQ = await mkQ(courseA.id, alpha.id, 'MEDIUM', 91, { isFollowUp: true });
  for (let i = 0; i < 3; i++) await mkQ(courseA.id, noEasy.id, 'MEDIUM', i);
  for (let i = 0; i < 2; i++) await mkQ(courseA.id, noEasy.id, 'HARD', i);
  const betaQ = await mkQ(courseB.id, beta.id, 'EASY', 0);

  const next = (s: Student, topicId: string, count = 5) => api('GET', `/api/topics/${topicId}/practice/next?count=${count}`, s.token);
  const submit = (s: Student, body: unknown) => api('POST', '/api/practice/submit', s.token, body);
  const letterFor = (q: any, right: boolean) => (right ? q.correctAnswer : q.correctAnswer === 'A' ? 'B' : 'A');
  /** Put a student's history on a topic exactly where we want it (test data only). */
  async function seedHistory(s: Student, topicId: string, difficulty: 'EASY' | 'MEDIUM' | 'HARD', corrects: boolean[], pool: any[]) {
    const t0 = Date.now() - 3_600_000;
    for (let i = 0; i < corrects.length; i++) {
      await prisma.practiceQuestionAttempt.create({ data: { userId: s.user.id, questionId: pool[i % pool.length].id, topicId, difficulty, isCorrect: corrects[i], attemptedAt: new Date(t0 + i * 1000) } });
    }
  }

  // ===== 1. serving, per tier =====
  const A = await newStudent('first');
  const first = await next(A, alpha.id);
  check(first.status === 200 && first.json.recommendation.servedDifficulty === 'MEDIUM' && first.json.recommendation.recommendedDifficulty === 'MEDIUM', 'first visit to a topic starts at MEDIUM');
  const ids = first.json.questions.map((q: any) => q.id);
  check(first.json.questions.length === 5 && new Set(ids).size === 5, 'a session has 5 distinct questions (no duplicates within a session)');
  check(first.json.questions.every((q: any) => q.difficulty === 'MEDIUM' && q.topicId === alpha.id), 'every question is from the requested topic and tier');
  check(!ids.includes(assessmentBankQ.id) && !ids.includes(followUpQ.id), 'assessment-bank and follow-up questions are never served');
  check(first.json.questions.every((q: any) => Array.isArray(q.options) && q.options.length === 4 && q.options.some((o: any) => o.letter === q.correctAnswer) && typeof q.explanation === 'string'), 'every served question has options, a valid answer key and an explanation');

  const tiers: Array<['EASY' | 'MEDIUM' | 'HARD', boolean[], string]> = [
    ['MEDIUM', [false, false, false, true], 'EASY'],   // 25% over 4 MEDIUM answers -> step down to EASY
    ['MEDIUM', [true, true, true, true, true], 'HARD'], // 100% -> step up to HARD
    ['MEDIUM', [true, true, true, true, false], 'HARD'], // 80% exactly -> step up
    ['MEDIUM', [true, true, true, false, false], 'MEDIUM'], // 60% -> hold
  ];
  for (const [tier, hist, expected] of tiers) {
    const S = await newStudent('tier');
    await seedHistory(S, alpha.id, tier, hist, alphaQ[tier]);
    const r = await next(S, alpha.id);
    check(r.json.recommendation.servedDifficulty === expected && r.json.questions.length > 0 && r.json.questions.every((q: any) => q.difficulty === expected), `history ${tier} ${hist.map((x) => (x ? 'Y' : 'N')).join('')} -> serves ${expected} questions only`);
  }
  // each tier served on its own, from its own pool
  for (const tier of ['EASY', 'MEDIUM', 'HARD'] as const) {
    const S = await newStudent('own' + tier);
    await seedHistory(S, alpha.id, tier, [true, false, true], alphaQ[tier]); // 67%: holds at its own tier
    const r = await next(S, alpha.id);
    const pool = new Set(alphaQ[tier].map((q: any) => q.id));
    check(r.json.recommendation.servedDifficulty === tier && r.json.questions.length === Math.min(5, alphaQ[tier].length) && r.json.questions.every((q: any) => pool.has(q.id)), `${tier}: a student sitting at ${tier} gets ${tier} questions from the ${tier} pool`);
  }
  const H = await newStudent('hardFail');
  await seedHistory(H, alpha.id, 'HARD', [false, false, false, false], alphaQ.HARD);
  const hf = await next(H, alpha.id);
  check(hf.json.recommendation.servedDifficulty === 'MEDIUM' && hf.json.recommendation.direction === 'demote', 'HARD failure steps back ONE tier (to MEDIUM), never straight to EASY');
  check((await prisma.practiceQuestionAttempt.count({ where: { userId: H.user.id } })) === 4, 'and earlier progress (the history) is untouched by the step back');
  const noE = await newStudent('noEasy');
  await seedHistory(noE, noEasy.id, 'MEDIUM', [false, false, false], await prisma.practiceQuestion.findMany({ where: { topicId: noEasy.id, difficulty: 'MEDIUM' } }));
  const fb = await next(noE, noEasy.id);
  check(fb.json.recommendation.recommendedDifficulty === 'EASY' && fb.json.recommendation.servedDifficulty !== 'EASY' && /no EASY questions exist/.test(fb.json.recommendation.reason), 'a topic with no EASY questions: falls back honestly and says which tier was really served');
  check((await next(A, 'missing-topic')).status === 404, 'unknown topic: 404');
  check((await api('GET', `/api/topics/${alpha.id}/practice/next`, null)).status === 401, 'unauthenticated: 401');

  // ===== 2. submit: evaluation, saved rows, mastery =====
  const B = await newStudent('submit');
  const picks = alphaQ.MEDIUM.slice(0, 5);
  const ans = picks.map((q: any, i: number) => ({ questionId: q.id, selectedAnswer: letterFor(q, i < 4) })); // 4 right, 1 wrong
  const sub = await submit(B, { courseId: courseA.id, topicId: alpha.id, answers: ans });
  check(sub.status === 200 && sub.json.score === 4 && sub.json.totalQuestions === 5 && sub.json.results[0].correct === 4 && sub.json.results[0].total === 5 && sub.json.results[0].practiceScore === 80, 'MCQ evaluation: 4 of 5 correct = 80%');
  const rowsB = await prisma.practiceQuestionAttempt.findMany({ where: { userId: B.user.id } });
  check(rowsB.length === 5 && rowsB.filter((r) => r.isCorrect).length === 4 && rowsB.every((r) => r.difficulty === 'MEDIUM' && r.topicId === alpha.id), 'one history row per answered question with the right correctness, tier and topic');
  const pa = await prisma.practiceAttempt.findMany({ where: { userId: B.user.id } });
  check(pa.length === 1 && pa[0].score === 4 && pa[0].totalQuestions === 5 && pa[0].courseId === courseA.id && pa[0].topicId === alpha.id, 'one PracticeAttempt for the topic with the right student / course / topic / score');
  const mb = await prisma.topicMastery.findMany({ where: { userId: B.user.id } });
  check(mb.length === 1 && mb[0].courseId === courseA.id && mb[0].topicId === alpha.id && mb[0].attempts === 1 && mb[0].masteryPercentage === 80, 'mastery created once for this student / course / topic (existing blend rule)');
  const replay = await submit(B, { courseId: courseA.id, topicId: alpha.id, answers: ans });
  check(replay.status === 200 && replay.json.score === 4 && (await prisma.practiceQuestionAttempt.count({ where: { userId: B.user.id } })) === 5 && (await prisma.topicMastery.findMany({ where: { userId: B.user.id } }))[0].attempts === 1, 'an identical double-submit is replayed, writing nothing twice');
  check((await submit(B, { courseId: courseA.id, answers: [] })).status === 400 && (await submit(B, { answers: ans })).status === 400, 'missing courseId / empty answers: 400');
  check((await submit(B, { courseId: courseA.id, answers: [{ questionId: 'nope', selectedAnswer: 'A' }] })).status === 400, 'only unknown question ids: 400, nothing written');

  // ===== 3. duplicates inside one request =====
  const D = await newStudent('dupInRequest');
  const q0 = alphaQ.EASY[0];
  const dup = await submit(D, { courseId: courseA.id, topicId: alpha.id, answers: [{ questionId: q0.id, selectedAnswer: letterFor(q0, true) }, { questionId: q0.id, selectedAnswer: letterFor(q0, true) }, { questionId: q0.id, selectedAnswer: letterFor(q0, true) }] });
  check(dup.status === 200 && dup.json.totalQuestions === 1 && dup.json.score === 1 && (await prisma.practiceQuestionAttempt.count({ where: { userId: D.user.id } })) === 1, 'the same question listed three times in one request counts ONCE');

  // ===== 4. course / topic association =====
  const C = await newStudent('wrongCourse');
  const cross = await submit(C, { courseId: courseB.id, topicId: alpha.id, answers: [{ questionId: alphaQ.EASY[0].id, selectedAnswer: letterFor(alphaQ.EASY[0], true) }] });
  const crossMastery = await prisma.topicMastery.findMany({ where: { userId: C.user.id } });
  check(cross.status === 400 && crossMastery.length === 0 && (await prisma.practiceAttempt.count({ where: { userId: C.user.id } })) === 0, "a question from course A submitted under course B's id is rejected (never stored under the wrong course)", `status=${cross.status} mastery=${JSON.stringify(crossMastery.map((m) => m.courseId === courseB.id ? 'courseB' : m.courseId))}`);
  const betaSub = await submit(C, { courseId: courseB.id, answers: [{ questionId: betaQ.id, selectedAnswer: letterFor(betaQ, true) }] });
  check(betaSub.status === 200 && (await prisma.topicMastery.findMany({ where: { userId: C.user.id } }))[0]?.courseId === courseB.id, 'the right course id works and is stored with the topic');

  // ===== 5. failed requests must not leave partial records =====
  const F = await newStudent('partial');
  const bad = await submit(F, { courseId: 'course-that-does-not-exist', topicId: alpha.id, answers: [{ questionId: alphaQ.EASY[1].id, selectedAnswer: 'A' }] });
  check(bad.status >= 400 && bad.status < 500, 'an invalid course id is a clean 4xx (not a 500)', `status=${bad.status}`);
  check((await prisma.practiceQuestionAttempt.count({ where: { userId: F.user.id } })) === 0 && (await prisma.practiceAttempt.count({ where: { userId: F.user.id } })) === 0 && (await prisma.topicMastery.count({ where: { userId: F.user.id } })) === 0, 'and nothing at all was written (no half-saved attempt history)');

  // ===== 6. student isolation + refresh =====
  const X = await newStudent('X');
  const Y = await newStudent('Y');
  await seedHistory(X, alpha.id, 'MEDIUM', [true, true, true, true, true], alphaQ.MEDIUM);
  const xs = await next(X, alpha.id);
  const ys = await next(Y, alpha.id);
  check(xs.json.recommendation.servedDifficulty === 'HARD' && ys.json.recommendation.servedDifficulty === 'MEDIUM', "one student's history never changes another student's tier");
  const yBefore = await prisma.practiceQuestionAttempt.count({ where: { userId: X.user.id } });
  await submit(Y, { courseId: courseA.id, answers: [{ questionId: alphaQ.MEDIUM[0].id, selectedAnswer: 'A' }] });
  check((await prisma.practiceQuestionAttempt.count({ where: { userId: X.user.id } })) === yBefore && (await prisma.topicMastery.count({ where: { userId: X.user.id } })) === 0, "another student's submission never touches this student's records");
  const again = await next(X, alpha.id);
  check(again.json.recommendation.servedDifficulty === 'HARD', 'refresh / new request: the tier is rebuilt from saved history, not lost');
  const relog = { ...X, token: signToken({ userId: X.user.id, email: X.user.email }) };
  check((await next(relog, alpha.id)).json.recommendation.servedDifficulty === 'HARD', 'a brand-new login token sees the same tier');

  say(`\n${passed} passed, ${failed} failed (adaptive practice quiz on minova_test)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
