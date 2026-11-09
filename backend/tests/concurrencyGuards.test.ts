/**
 * Concurrency guards on the real app + minova_test: a student double-clicking (or two tabs) must never create two open attempts or finalize an
 * attempt twice. Fires parallel requests for: assessment start, assessment submit, Final Test start, Final Test submit.
 * Run: npx tsx tests/concurrencyGuards.test.ts
 */
import './integration/testEnv';
process.env.FINAL_TEST_SOURCE = 'bank'; process.env.FINAL_TEST_DURATION_MODE = 'complexity';
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prismaSql } = require('../src/services/v2/sql') as typeof import('../src/services/v2/sql');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const qb = require('../src/services/v2/questionBank.service') as typeof import('../src/services/v2/questionBank.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fx = require('./v2/fixtures') as typeof import('./v2/fixtures');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.error = () => undefined;
let base = '';
const call = (tok: string, method: string, p: string, body?: unknown) => fetch(base + '/api' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: (await r.json().catch(() => null)) as any }));

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'connected to minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('_prisma_migrations','AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const course = await prisma.course.create({ data: { code: 'CC', name: 'Concurrency' } });
  const t = await prisma.topic.create({ data: { courseId: course.id, name: 'Arrays' } });
  for (let i = 0; i < 12; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `MCQ ${i}?`, options: [{ letter: 'A', text: 'a' }, { letter: 'B', text: 'b' }], correctAnswer: 'A', difficulty: 'EASY', questionType: 'MCQ', subtopic: 'S' + (i % 2) } });
  for (const id of ['dev1', 'dev2']) { await prisma.user.create({ data: { id, name: id, studentId: id, email: id + '@cc.test', passwordHash: 'x' } }); await prisma.userRole.create({ data: { userId: id, role: 'DEVELOPER' } }); }
  const sql = prismaSql(prisma as any);
  for (const [type, marks, k] of [['PROBLEM_SOLVING', 5, 6], ['SHORT_ANSWER', 2, 6]] as const) for (let i = 0; i < k; i++) {
    const c = await qb.createQuestion(sql, fx.dev1, { courseId: course.id, topicId: t.id, subtopic: 'S' + (i % 2), questionType: type, stem: `CC ${type} ${i}: explain carefully.`, difficulty: 'HARD', marks, expectedMinutes: 5, rubric: fx.rubricForMarks(marks) });
    await qb.verifyVersion(sql, fx.dev2, c.versionId, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); await qb.setOutline(sql, fx.dev2, c.versionId, 'IN_OUTLINE', 'W1'); await qb.publishVersion(sql, fx.dev2, c.versionId);
  }
  const u = await prisma.user.create({ data: { name: 'Stu', studentId: 'S1', email: 's1@cc.test', passwordHash: 'x' } });
  const tok = signToken({ userId: u.id, email: u.email });

  // assessment start x8 in parallel
  const starts = await Promise.all(Array.from({ length: 8 }, () => call(tok, 'POST', `/topics/${t.id}/assessment/start`, { difficulty: 'EASY' })));
  const open = await prisma.assessmentAttempt.findMany({ where: { userId: u.id, topicId: t.id, status: 'in_progress' } });
  const ids = new Set(starts.map((s) => s.json?.attemptId).filter(Boolean));
  check(open.length === 1 && ids.size === 1, 'ASSESSMENT START: 8 simultaneous starts create exactly ONE open attempt and all return it', `open=${open.length} ids=${ids.size} statuses=${starts.map((s) => s.status).join(',')}`);
  // assessment submit x5 in parallel
  const aid = [...ids][0] as string; const qs: any[] = starts.find((s) => s.json?.questions)?.json?.questions || [];
  const answers = qs.map((q) => ({ questionId: q.id, selectedAnswer: 'A' }));
  const subs = await Promise.all(Array.from({ length: 5 }, () => call(tok, 'POST', `/assessment-attempts/${aid}/submit`, { answers })));
  const done = await prisma.assessmentAttempt.findMany({ where: { userId: u.id, topicId: t.id } });
  const pqa = ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "PracticeQuestionAttempt" WHERE "userId"=$1`, u.id)) as any[])[0].n;
  check(done.length === 1 && done[0].status === 'completed' && subs.filter((s) => s.status === 200).length >= 1 && subs.every((s) => s.status < 500), 'ASSESSMENT SUBMIT: 5 simultaneous submits finalize the attempt once, without a server error', subs.map((s) => s.status).join(','));
  check(pqa <= qs.length, 'ASSESSMENT SUBMIT: per-question records are written once, not once per submit', `rows=${pqa} questions=${qs.length}`);
  // Final Test start x8 in parallel (unlock first)
  for (const [d, p] of [['MEDIUM', 90], ['HARD', 50]] as const) await prisma.assessmentAttempt.create({ data: { userId: u.id, courseId: course.id, topicId: t.id, difficulty: d, questionIds: [], status: 'completed', percentage: p, completedAt: new Date() } });
  await prisma.assessmentAttempt.updateMany({ where: { userId: u.id, difficulty: 'EASY' }, data: { percentage: 100 } });
  const fstarts = await Promise.all(Array.from({ length: 8 }, () => call(tok, 'POST', `/topics/${t.id}/exam/start`, {})));
  const fopen = await prisma.examAttempt.findMany({ where: { userId: u.id, topicId: t.id } });
  check(fopen.length === 1 && new Set(fstarts.map((s) => s.json?.attemptId)).size === 1, 'FINAL TEST START: 8 simultaneous starts create exactly ONE attempt', `attempts=${fopen.length} statuses=${fstarts.map((s) => s.status).join(',')}`);
  const fid = fopen[0].id;
  const fsubs = await Promise.all(Array.from({ length: 5 }, () => call(tok, 'POST', `/exam-attempts/${fid}/submit`, {})));
  const after = await prisma.examAttempt.findUniqueOrThrow({ where: { id: fid } });
  const results = await prisma.topicExamResult.findMany({ where: { userId: u.id } });
  check(after.status === 'completed' && fsubs.every((s) => s.status < 500) && results.length <= 1, 'FINAL TEST SUBMIT: 5 simultaneous submits finalize once (no server error, at most one result row)', fsubs.map((s) => s.status).join(','));
  server.close(); await prisma.$disconnect();
  console.info(`\n${passed} passed, ${failed} failed (concurrency guards: duplicate starts and submits)`);
  setTimeout(() => process.exit(failed ? 1 : 0), 50);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
