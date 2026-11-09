/**
 * Seeds minova_test (ONLY) for the load test: wipes it (same rule as every real-DB test: all tables except _prisma_migrations and AuditLog), then creates
 * 1 course, 2 topics, Easy practice questions, learning materials, a VERIFIED + PUBLISHED Final Test bank for topic A (via the real question-bank service,
 * author != verifier), and N students with bcrypt passwords whose Easy/Medium/Hard prerequisites for topic A are complete (so the Final Test is unlocked).
 *   npx tsx tests/load/seedLoad.ts <students> <out.json>
 */
import '../integration/testEnv';
import fs from 'fs';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prismaSql } = require('../../src/services/v2/sql') as typeof import('../../src/services/v2/sql');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const qb = require('../../src/services/v2/questionBank.service') as typeof import('../../src/services/v2/questionBank.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fx = require('../v2/fixtures') as typeof import('../v2/fixtures');

(async () => {
  const n = Number(process.argv[2] || 200), out = process.argv[3];
  const db = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (db !== 'minova_test') throw new Error('REFUSING: ' + db);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('_prisma_migrations','AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const course = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures (load test)' } });
  const tA = await prisma.topic.create({ data: { courseId: course.id, name: 'Arrays' } }), tB = await prisma.topic.create({ data: { courseId: course.id, name: 'Stacks' } });
  for (const t of [tA, tB]) {
    for (let i = 0; i < 10; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `${t.name} easy MCQ ${i}?`, options: [{ letter: 'A', text: 'a' }, { letter: 'B', text: 'b' }, { letter: 'C', text: 'c' }, { letter: 'D', text: 'd' }], correctAnswer: 'A', difficulty: 'EASY', questionType: 'MCQ', subtopic: i % 2 ? 'Traversal' : 'Indexing' } });
    for (let i = 0; i < 3; i++) for (const type of ['SHORT_ANSWER', 'PROBLEM_SOLVING']) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `${t.name} easy ${type} ${i}: explain.`, options: [], correctAnswer: '', difficulty: 'EASY', questionType: type, subtopic: 'Traversal', expectedConcepts: ['contiguous memory', 'constant time access'], maxScore: type === 'SHORT_ANSWER' ? 2 : 5 } });
    for (let i = 0; i < 5; i++) await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: t.id, title: `${t.name} video ${i}`, type: 'VIDEO', url: `https://www.youtube.com/watch?v=load${i}`, provider: 'YouTube', language: 'EN', sortOrder: i } });
  }
  const d1 = await prisma.user.create({ data: { id: 'dev1', name: 'Dev One', studentId: 'DEV1', email: 'dev1@load.test', passwordHash: 'x' } });
  const d2 = await prisma.user.create({ data: { id: 'dev2', name: 'Dev Two', studentId: 'DEV2', email: 'dev2@load.test', passwordHash: 'x' } });
  for (const u of [d1, d2]) await prisma.userRole.create({ data: { userId: u.id, role: 'DEVELOPER' } });
  const sql = prismaSql(prisma as any);
  for (const [type, marks, mins, k] of [['PROBLEM_SOLVING', 5, 9, 8], ['SHORT_ANSWER', 2, 3, 8]] as const) for (let i = 0; i < k; i++) {
    const c = await qb.createQuestion(sql, fx.dev1, { courseId: course.id, topicId: tA.id, subtopic: i % 2 ? 'Insertion' : 'Searching', questionType: type, stem: `Load ${type} ${i}: analyse and justify.`, difficulty: 'HARD', marks, expectedMinutes: mins, rubric: fx.rubricForMarks(marks) });
    await qb.verifyVersion(sql, fx.dev2, c.versionId, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); await qb.setOutline(sql, fx.dev2, c.versionId, 'IN_OUTLINE', 'Week 5'); await qb.publishVersion(sql, fx.dev2, c.versionId);
  }
  const pw = await hashPassword('LoadTest#2026');
  const users: { email: string; id: string }[] = [];
  for (let i = 0; i < n; i++) {
    const u = await prisma.user.create({ data: { name: 'Load Student ' + i, studentId: 'LT' + String(10000 + i), email: `load${i}@load.test`, passwordHash: pw } });
    users.push({ email: u.email, id: u.id });
    for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 50]] as const) await prisma.assessmentAttempt.create({ data: { userId: u.id, courseId: course.id, topicId: tA.id, difficulty: d, questionIds: [], status: 'completed', percentage: p, completedAt: new Date() } });
  }
  fs.writeFileSync(out, JSON.stringify({ courseId: course.id, topicA: tA.id, topicB: tB.id, password: 'LoadTest#2026', users }, null, 1));
  console.info(JSON.stringify({ seeded: users.length, course: course.id }));
  await prisma.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
