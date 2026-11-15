/**
 * Seeds the isolated `minova_test` database for staging: two courses, topics, materials, diagnostic / practice / assessment / Final Test questions and
 * dedicated TEST accounts (all `@staging.test`). It first EMPTIES the database (as every suite does). No real student data exists in minova_test.
 *
 * Run: cd backend && npx tsx staging/seedStaging.ts
 */
import fs from 'fs';
import crypto from 'crypto';
import { RUN, credsFile, ensureRun, guardedPrisma } from './common';

const letters = ['A', 'B', 'C', 'D'];
async function main() {
  const prisma = await guardedPrisma();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { hashPassword } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms', description: 'Staging test course' } as any });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming', description: 'Staging test course' } as any });
  const topics: Record<string, { id: string; courseId: string; full: boolean }> = {};
  for (const [course, names] of [[dsa, ['Linked List', 'Stack', 'Queue']], [oop, ['Inheritance', 'Polymorphism']]] as const) {
    for (const name of names) {
      const t = await prisma.topic.create({ data: { courseId: course.id, name } });
      topics[name] = { id: t.id, courseId: course.id, full: name === 'Linked List' || name === 'Inheritance' };
    }
  }

  for (const [name, t] of Object.entries(topics)) {
    const base = { courseId: t.courseId, topicId: t.id };
    await prisma.learningMaterial.create({ data: { ...base, title: `${name}: reading notes`, type: 'ARTICLE', url: 'https://example.edu/notes', provider: 'Staging', difficulty: 'EASY', language: 'EN', sortOrder: 1 } as any });
    // a public YouTube video, so the player and StudyGuard can be tried on a real device (this is the DEVICE reaching YouTube, not the server)
    await prisma.learningMaterial.create({ data: { ...base, title: `${name}: sample video`, type: 'VIDEO', url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', provider: 'YouTube', difficulty: 'EASY', language: 'EN', durationMinutes: 1, sortOrder: 2 } as any });
    for (let i = 1; i <= 4; i++) await prisma.diagnosticQuestion.create({ data: { ...base, question: `${name} D${i}: which statement is correct?`, optionA: `${name} D${i} correct answer`, optionB: 'A plausible but wrong statement', optionC: 'Another wrong statement', optionD: 'Yet another wrong statement', correctAnswer: 'A' } as any });
    const opts = (tag: string, right: number) => letters.map((l, k) => ({ letter: l, text: k === right ? `${tag} - the correct statement` : `${tag} - wrong option ${k + 1}` }));
    const pq = (data: Record<string, unknown>) => prisma.practiceQuestion.create({ data: { ...base, options: [], correctAnswer: '', ...data } as any });
    for (let i = 1; i <= 8; i++) await pq({ question: `${name} P${i}: which statement is correct?`, options: opts(`${name} P${i}`, i % 4), correctAnswer: letters[i % 4], explanation: 'Because it follows the definition.', difficulty: 'MEDIUM' });
    if (t.full) {
      for (const [diff, n] of [['EASY', 14], ['MEDIUM', 12], ['HARD', 12]] as const) {
        for (let i = 1; i <= n; i++) await pq({ question: `${name} ${diff[0]}${i}: which statement is correct?`, options: opts(`${name} ${diff[0]}${i}`, (i + 1) % 4), correctAnswer: letters[(i + 1) % 4], difficulty: diff, subtopic: i % 2 ? 'Insertion' : 'Deletion', questionType: 'MCQ', maxScore: 1, explanation: 'Because it follows the definition.' });
      }
      for (let i = 1; i <= 3; i++) await pq({ question: `${name} SA${i}: explain in two sentences how the structure keeps its elements connected.`, difficulty: 'EASY', subtopic: 'Traversal', questionType: 'SHORT_ANSWER', maxScore: 2, expectedConcepts: ['pointer', 'node'] });
      await pq({ question: `${name} PS1: trace the code below and state the final state.\n\`\`\`\nnode.next = head;\nhead = node;\n\`\`\``, difficulty: 'EASY', subtopic: 'Traversal', questionType: 'PROBLEM_SOLVING', maxScore: 2, expectedConcepts: ['pointer', 'node'] });
      for (let i = 2; i <= 3; i++) await pq({ question: `${name} PS${i}: write the steps to insert a node at the front.`, difficulty: 'EASY', subtopic: 'Insertion', questionType: 'PROBLEM_SOLVING', maxScore: 2, expectedConcepts: ['pointer', 'node'] });
      await prisma.examConfig.create({ data: { topicId: t.id, durationSeconds: 1800, passPercentage: 50, distribution: { MCQ: 4, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } as any });
    }
  }

  const password = crypto.randomBytes(9).toString('base64url');
  const pw = await hashPassword(password);
  const mk = async (role: 'STUDENT' | 'DEVELOPER' | 'ADMIN', name: string, email: string, sid: string, note: string) => {
    const u = await prisma.user.create({ data: { name, email, studentId: sid, passwordHash: pw } });
    if (role !== 'STUDENT') await prisma.userRole.create({ data: { userId: u.id, role } });
    return { u, entry: { role, name, email, note } };
  };
  const accounts = [] as { role: string; name: string; email: string; note: string }[];
  for (const [name, email, sid, ready, note] of [
    ['Android Tester', 'android.tester@staging.test', 'ST-0001', true, 'Has progress in DSA (Easy/Medium passed, Hard submitted): the Final Test for Linked List is unlocked.'],
    ['iPhone Tester', 'iphone.tester@staging.test', 'ST-0002', false, 'Brand new: first-time setup (welcome, choose courses, diagnostic).'],
    ['Spare Student', 'student3@staging.test', 'ST-0003', false, 'Brand new spare account.'],
    ['Tablet Tester', 'tablet.tester@staging.test', 'ST-0004', true, 'Same progress as Android Tester, for a second device.'],
  ] as const) {
    const { u, entry } = await mk('STUDENT', name, email, sid, note);
    accounts.push(entry);
    if (ready) {
      for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 60]] as const) {
        await prisma.assessmentAttempt.create({ data: { userId: u.id, courseId: dsa.id, topicId: topics['Linked List'].id, difficulty: d, questionIds: [], status: 'completed', completedAt: new Date(), score: p, maxScore: 100, percentage: p } as any });
      }
      // a diagnostic baseline for DSA, so these accounts are returning students (the app sends a student with no assessed topic to first-time setup)
      for (const [name, pct, status] of [['Linked List', 75, 'Developing'], ['Stack', 45, 'Needs Improvement'], ['Queue', 30, 'Weak/Critical']] as const) {
        await prisma.topicMastery.create({ data: { userId: u.id, courseId: dsa.id, topicId: topics[name].id, masteryPercentage: pct, status } });
      }
    }
  }
  accounts.push((await mk('DEVELOPER', 'Staging Developer', 'dev@staging.test', 'DEV-1', 'Developer console: question bank, testing sessions, Teacher Review.')).entry);
  accounts.push((await mk('ADMIN', 'Staging Admin', 'admin@staging.test', 'ADM-1', 'Admin console (audit trail, admin-only actions).')).entry);

  ensureRun();
  fs.writeFileSync(credsFile(), JSON.stringify({ password, accounts }, null, 2));
  const counts = { courses: await prisma.course.count(), topics: await prisma.topic.count(), users: await prisma.user.count(), questions: await prisma.practiceQuestion.count() };
  console.log(`Staging data seeded in minova_test: ${JSON.stringify(counts)}`);
  console.log(`Test accounts and the shared test password were written to ${credsFile().replace(RUN, 'backend/staging/run')} (local only, never committed).`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
