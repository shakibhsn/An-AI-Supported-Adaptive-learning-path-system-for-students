/**
 * Topic Assessments (Easy / Medium / Hard) are untimed and have NO tab-switch restrictions - even if the old
 * TIMED_ASSESSMENT_ENABLED flag is set to true (it is deliberately ignored now). The progression rules are unchanged.
 * Real Express app + real `minova_test` PostgreSQL.
 *
 * Run: npm run test:untimed
 */
import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';
process.env.TIMED_ASSESSMENT_ENABLED = 'true'; // must make no difference

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const T = require('../src/services/assessmentTiming.service') as typeof import('../src/services/assessmentTiming.service');

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined;
console.error = () => undefined;

let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  check(T.timedAssessmentEnabled() === false, 'the timed Topic Assessment switch is off even though TIMED_ASSESSMENT_ENABLED=true');

  const course = await prisma.course.create({ data: { code: 'UNT', name: 'Untimed Course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Untimed Topic' } });
  for (const d of ['EASY', 'MEDIUM', 'HARD'] as const) {
    for (let i = 0; i < 13; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} ${i}`, difficulty: d, questionType: 'MCQ', subtopic: `S${i % 3}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: l })), correctAnswer: 'A' } });
  }
  const user = await prisma.user.create({ data: { name: 'U', studentId: 'UNT-1', email: 'unt@example.test', passwordHash: 'x' } });
  const token = signToken({ userId: user.id, email: user.email });
  const state = () => api('GET', `/api/topics/${topic.id}/assessment/state`, token);
  const start = (difficulty: string) => api('POST', `/api/topics/${topic.id}/assessment/start`, token, { difficulty });
  async function play(difficulty: string, right: number) {
    const st = await start(difficulty);
    const attempt = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st.json.attemptId } });
    const answers = (attempt.servedQuestions as any[]).map((q, i) => ({ questionId: q.id, selectedAnswer: i < right ? q.correctAnswer : (q.correctAnswer === 'B' ? 'A' : 'B') }));
    return { st, attemptId: st.json.attemptId as string, submit: await api('POST', `/api/assessment-attempts/${st.json.attemptId}/submit`, token, { answers }) };
  }

  const s0 = await state();
  check(s0.status === 200 && s0.json.timed === false && !s0.json.rules && !s0.json.timerUnavailable, 'the levels list reports no timer, no rules and no "timer unavailable" notice');

  const st = await start('EASY');
  check(st.status === 200 && st.json.timed === false && !st.json.timing && !st.json.deadlineAt && !/deadline|timeLimit|remaining/i.test(st.text), 'starting an Easy assessment: no deadline, no time limit, no countdown data');
  check(st.json.questions.length === 10, 'still 10 questions');
  const id = st.json.attemptId as string;
  const timingTable = ((await prisma.$queryRawUnsafe(`select 1 from information_schema.tables where table_name='AssessmentTiming'`)) as unknown[]).length === 1;
  if (timingTable) check(Number(((await prisma.$queryRawUnsafe(`select count(*)::int c from "AssessmentTiming"`)) as any[])[0].c) === 0, 'no timing record is created for a Topic Assessment');
  for (const [m, p, b] of [['PUT', `/api/assessment-attempts/${id}/answer`, { questionId: 'x', selectedAnswer: 'A' }], ['POST', `/api/assessment-attempts/${id}/visibility`, { state: 'hidden', eventId: 'e1' }], ['POST', `/api/assessment-attempts/${id}/tab-warning`, { choice: 'SUBMIT' }]] as const) {
    check((await api(m, p, token, b)).status === 404, `${m} ${p.split('/').slice(-1)[0]} is not available for Topic Assessments (404)`);
  }
  check(!(await api('GET', `/api/assessment-attempts/${id}`, token)).text.includes('tabSwitch'), 'the attempt carries no tab-switch data');

  // an attempt left open for many hours is NOT expired or auto-submitted
  await prisma.assessmentAttempt.update({ where: { id }, data: { startedAt: new Date(Date.now() - 6 * 3600 * 1000) } });
  const later = await api('GET', `/api/assessment-attempts/${id}`, token);
  check(later.json.status === 'in_progress' && later.json.result === null, 'an attempt open for 6 hours is still in progress (no timeout)');
  const resume = await start('EASY');
  check(resume.status === 200 && resume.json.attemptId === id, 'and it resumes with the same questions (untimed)');
  const attempt = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id } });
  const sub = await api('POST', `/api/assessment-attempts/${id}/submit`, token, { answers: (attempt.servedQuestions as any[]).slice(0, 8).map((q) => ({ questionId: q.id, selectedAnswer: q.correctAnswer })) });
  check(sub.status === 200 && sub.json.percentage === 80 && sub.json.passed === true && sub.json.unlockedNextDifficulty === 'MEDIUM' && !sub.json.autoSubmitted && !sub.json.submitReason, 'a late manual submit is graded normally: 8/10 = 80% passes Easy and unlocks Medium (no auto-submit flags)');

  // progression unchanged
  check((await state()).json.difficulties.MEDIUM.unlocked === true && (await state()).json.difficulties.HARD.unlocked === false, 'progression: Medium unlocked, Hard still locked');
  const m = await play('MEDIUM', 8);
  check(m.submit.json.percentage === 80 && m.submit.json.passed === false && (await state()).json.difficulties.HARD.unlocked === false, 'Medium 80% does not unlock Hard (needs 85%)', JSON.stringify([m.submit.status, m.submit.json?.percentage, m.submit.json?.passed, m.submit.json?.error]));
  const m2 = await play('MEDIUM', 9);
  check(m2.submit.json.percentage === 90 && m2.submit.json.passed === true && (await state()).json.difficulties.HARD.unlocked === true, 'Medium 90% unlocks Hard');
  const h = await play('HARD', 2);
  check(h.submit.status === 200 && h.submit.json.passThreshold === null && !h.submit.json.autoSubmitted, 'Hard has no threshold and no timer/auto-submit');
  check((await prisma.assessmentAttempt.count({ where: { userId: user.id, status: 'completed' } })) === 4, 'every submission is a normal completed attempt');

  say(`\n${passed} passed, ${failed} failed (Topic Assessment is untimed and unrestricted)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
