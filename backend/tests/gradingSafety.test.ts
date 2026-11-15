/**
 * Grading safety: a keyword fallback must never become an OFFICIAL AI grade.
 *  - AI success -> official ('completed', unlock + mastery apply)
 *  - provider unavailable / malformed reply / out-of-range score -> PROVISIONAL ('pending_review'): answers saved, no unlock, no mastery change
 *  - regrade after recovery -> official exactly once; duplicate regrades never double-count
 * Mock provider only (a global fetch stub answers for the fake Groq host). Real Express app + isolated `minova_test`.
 *
 * Run: npm run test:grading-safety
 */
import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';
process.env.REGRADE_COOLDOWN_MS = '0';
process.env.GROQ_RPM_LIMIT = '0';
process.env.GROQ_BREAKER_FAILURES = '100000';   // this test flips the mock between up and down; the circuit breaker has its own tests

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { validateShortAnswerReply } = require('../src/services/llm.service') as typeof import('../src/services/llm.service');

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined; console.error = () => undefined;

// ---- mock provider: mode decides what the fake Groq host answers
type Mode = 'ok' | 'down' | 'malformed' | 'noscore' | 'range';
let mode: Mode = 'ok';
let providerCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
  const u = typeof input === 'string' ? input : input?.url ?? String(input);
  if (!u.startsWith('https://groq.mock/')) return realFetch(input, init);
  providerCalls++;
  const body = (c: string) => new Response(JSON.stringify({ choices: [{ message: { content: c }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (mode === 'down') return new Response(JSON.stringify({ error: { message: 'unavailable' } }), { status: 503, headers: { 'content-type': 'application/json' } });
  if (mode === 'malformed') return body('this is not json at all');
  if (mode === 'noscore') return body(JSON.stringify({ matchedConcepts: [], feedback: 'x' }));
  if (mode === 'range') return body(JSON.stringify({ earnedScore: 999, matchedConcepts: [], feedback: 'x' }));
  return body(JSON.stringify({ earnedScore: 2, matchedConcepts: ['c'], feedback: 'Good answer.' }));    // full marks for a 2-mark question
}) as typeof fetch;

let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // ---- reply validation (pure)
  check(validateShortAnswerReply({ earnedScore: 1.5, matchedConcepts: ['a'], feedback: 'ok' }, 2).ok === true, 'validation: a good reply is accepted');
  check(validateShortAnswerReply({ matchedConcepts: [], feedback: 'x' }, 2).ok === false, 'validation: missing earnedScore is a failure, not a zero');
  check(validateShortAnswerReply({ earnedScore: 'abc', matchedConcepts: [], feedback: 'x' }, 2).ok === false, 'validation: non-numeric earnedScore is a failure');
  check(validateShortAnswerReply({ earnedScore: null, matchedConcepts: [], feedback: 'x' }, 2).ok === false, 'validation: null earnedScore is a failure');
  check(validateShortAnswerReply({ earnedScore: 3, matchedConcepts: [], feedback: 'x' }, 2).ok === false, 'validation: score above the maximum is rejected (not clamped)');
  check(validateShortAnswerReply({ earnedScore: -1, matchedConcepts: [], feedback: 'x' }, 2).ok === false, 'validation: negative score is rejected');
  check(validateShortAnswerReply({ earnedScore: 1, matchedConcepts: 'no', feedback: 'x' }, 2).ok === false, 'validation: malformed matchedConcepts is rejected');
  check(validateShortAnswerReply({ earnedScore: 1, matchedConcepts: [] }, 2).ok === false, 'validation: missing feedback is rejected');
  check(validateShortAnswerReply({ earnedScore: 0, matchedConcepts: [], feedback: '' }, 2).ok === true, 'validation: a real zero is still accepted');

  // ---- data: topic with Easy (10 = 6 MCQ + 2 short + 2 problem) and Medium questions
  const course = await prisma.course.create({ data: { code: 'GRS', name: 'Grading Safety' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Safety Topic' } });
  for (const d of ['EASY', 'MEDIUM', 'HARD'] as const) {
    for (let i = 0; i < 8; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} MCQ ${i}`, difficulty: d, questionType: 'MCQ', subtopic: `S${i % 3}`, options: ['A', 'B', 'C', 'D'] as never, correctAnswer: 'A', explanation: 'e', maxScore: 1 } as never });
    for (let i = 0; i < 4; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} SA ${i}`, difficulty: d, questionType: i < 2 ? 'SHORT_ANSWER' : 'PROBLEM_SOLVING', subtopic: `S${i % 3}`, options: [] as never, correctAnswer: '', expectedConcepts: ['alpha', 'beta'] as never, explanation: 'e', maxScore: 2 } as never });
  }
  const user = await prisma.user.create({ data: { name: 'U', studentId: 'GRS-1', email: 'grs@example.test', passwordHash: 'x' } });
  const token = signToken({ userId: user.id, email: user.email });
  const state = async () => (await api('GET', `/api/topics/${topic.id}/assessment/state`, token)).json;
  async function play(difficulty: string, written = 'alpha beta answer text') {
    const st = await api('POST', `/api/topics/${topic.id}/assessment/start`, token, { difficulty });
    const attempt = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st.json.attemptId } });
    const answers = (attempt.servedQuestions as any[]).map((q) => q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: q.correctAnswer } : { questionId: q.id, answerText: written });
    return { id: st.json.attemptId as string, res: await api('POST', `/api/assessment-attempts/${st.json.attemptId}/submit`, token, { answers }), answers };
  }
  const masteryRow = () => prisma.topicMastery.findUnique({ where: { userId_topicId: { userId: user.id, topicId: topic.id } } });

  // 1) provider down -> provisional, nothing official
  mode = 'down';
  const a = await play('EASY');
  check(a.res.status === 200 && a.res.json.gradingStatus === 'PROVISIONAL' && a.res.json.official === false && a.res.json.status === 'pending_review', 'provider unavailable: result is PROVISIONAL (pending_review), not official', a.res.text.slice(0, 200));
  check(a.res.json.passed === null && a.res.json.unlockedNextDifficulty === null, 'provisional: no pass/fail and no unlock in the response');
  check((await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: a.id } })).status === 'pending_review', 'provisional: stored as pending_review');
  check((await masteryRow()) === null, 'provisional: mastery was not created or changed');
  let s = await state();
  check(s.difficulties.MEDIUM.unlocked === false, 'provisional EASY (even with a high keyword score) does NOT unlock Medium', JSON.stringify(s.difficulties.MEDIUM));
  const stored = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: a.id } });
  check(Object.values(stored.answers as any).some((r: any) => r.answerText === 'alpha beta answer text'), 'the student answers are preserved for re-marking');
  check((await api('GET', `/api/assessment-attempts/${a.id}`, token)).json.status === 'pending_review', 'the attempt can still be fetched and reports pending_review');

  // 2) regrade while still down -> stays provisional, no duplicate attempt, answers intact
  const before = await prisma.assessmentAttempt.count({ where: { userId: user.id } });
  const r1 = await api('POST', `/api/assessment-attempts/${a.id}/regrade`, token);
  check(r1.status === 200 && r1.json.gradingStatus === 'PROVISIONAL', 'regrade while the provider is still down: stays provisional', r1.text.slice(0, 160));
  check((await prisma.assessmentAttempt.count({ where: { userId: user.id } })) === before && (await masteryRow()) === null, 'regrade creates no new attempt and changes no mastery');

  // 3) malformed / missing score / out-of-range replies are failures -> provisional
  for (const m of ['malformed', 'noscore', 'range'] as const) {
    mode = m;
    const b = await play('EASY');
    check(b.res.json.gradingStatus === 'PROVISIONAL', `a "${m}" model reply never becomes an official score`, b.res.text.slice(0, 120));
  }
  check((await masteryRow()) === null && (await state()).difficulties.MEDIUM.unlocked === false, 'after all failures: still no mastery and Medium still locked');

  // 4) provider recovers -> regrade makes it official, once
  mode = 'ok';
  const calls0 = providerCalls;
  const [g1, g2] = await Promise.all([api('POST', `/api/assessment-attempts/${a.id}/regrade`, token), api('POST', `/api/assessment-attempts/${a.id}/regrade`, token)]);
  const okOne = [g1, g2].filter((x) => x.status === 200 && x.json.gradingStatus === 'AI_GRADED');
  check(okOne.length === 1, 'two simultaneous regrade requests: exactly one grades, the other is refused', JSON.stringify([g1.status, g2.status]));
  check(okOne[0]?.json.official === true && okOne[0]?.json.percentage === 100 && okOne[0]?.json.passed === true && okOne[0]?.json.unlockedNextDifficulty === 'MEDIUM', 'regrade after recovery: official 100%, passed, unlocks Medium', JSON.stringify(okOne[0]?.json && { p: okOne[0].json.percentage, g: okOne[0].json.gradingStatus }));
  check(providerCalls - calls0 <= 4, 'only the provisional written answers were sent to the AI (MCQ not re-sent)', String(providerCalls - calls0));
  const m1 = await masteryRow();
  check(m1 !== null && m1.attempts === 1, 'mastery was recorded exactly once', JSON.stringify(m1 && m1.attempts));
  const g3 = await api('POST', `/api/assessment-attempts/${a.id}/regrade`, token);
  check(g3.status === 409 && g3.json.code === 'NOT_PROVISIONAL', 'regrading an already official attempt is refused (no double count)');
  check((await masteryRow())!.attempts === 1, 'mastery unchanged by the repeated regrade');
  s = await state();
  check(s.difficulties.MEDIUM.unlocked === true, 'official EASY result unlocks Medium');

  // 5) another student cannot regrade my attempt
  const other = await prisma.user.create({ data: { name: 'O', studentId: 'GRS-2', email: 'grs2@example.test', passwordHash: 'x' } });
  mode = 'down';
  const c = await play('EASY');
  const otherTok = signToken({ userId: other.id, email: other.email });
  check((await api('POST', `/api/assessment-attempts/${c.id}/regrade`, otherTok)).status === 404, 'another student cannot regrade my attempt (404)');

  // 6) Medium: provisional never unlocks Hard; official 85%+ does
  mode = 'down';
  const med = await play('MEDIUM');
  check(med.res.json.gradingStatus === 'PROVISIONAL' && (await state()).difficulties.HARD.unlocked === false, 'provisional MEDIUM does NOT unlock Hard');
  mode = 'ok';
  const medOk = await api('POST', `/api/assessment-attempts/${med.id}/regrade`, token);
  check(medOk.json.gradingStatus === 'AI_GRADED' && medOk.json.passed === true && (await state()).difficulties.HARD.unlocked === true, 'official MEDIUM >= 85% unlocks Hard after regrade');

  // 7) all-MCQ style / healthy provider: normal submit is official straight away
  mode = 'ok';
  const d = await play('EASY');
  check(d.res.json.gradingStatus === 'AI_GRADED' && d.res.json.official === true && d.res.json.status === 'completed', 'AI success on submit: official AI_GRADED result');

  say(`\n${passed} passed, ${failed} failed (grading safety)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
