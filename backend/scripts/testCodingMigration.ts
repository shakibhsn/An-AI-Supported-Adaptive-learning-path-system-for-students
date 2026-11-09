/**
 * Rehearsal of the PROPOSED additive migration prisma/proposed/20261109090000_coding on minova_test ONLY.
 * Not in prisma/migrations, so `prisma migrate deploy` can never apply it to dev/production. Leaves the tables APPLIED.
 *   npx tsx scripts/testCodingMigration.ts
 */
import '../tests/integration/testEnv';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }
const dir = path.join(__dirname, '../prisma/proposed/20261109090000_coding');
const NEW = ['CodingProblem', 'CodingTestCase', 'CodeSubmission'];
const statements = (sql: string) => sql.split(/;\s*(?:\r?\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
async function run(sql: string) { for (const st of statements(sql)) await prisma.$executeRawUnsafe(st); }
const exists = async (t: string) => ((await prisma.$queryRawUnsafe(`select 1 from information_schema.tables where table_schema='public' and table_name='${t}'`)) as unknown[]).length > 0;
async function snapshot() {
  const list = NEW.map((t) => `'${t}'`).join(',');
  const tables = ((await prisma.$queryRawUnsafe(`select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' and tablename not in (${list}) order by 1`)) as { tablename: string }[]).map((r) => r.tablename);
  const out: Record<string, unknown> = {};
  for (const t of tables) {
    out[t + ':count'] = Number(((await prisma.$queryRawUnsafe(`select count(*)::int c from "${t}"`)) as any[])[0].c);
    out[t + ':cols'] = ((await prisma.$queryRawUnsafe(`select column_name||':'||data_type||':'||is_nullable c from information_schema.columns where table_schema='public' and table_name='${t}' order by 1`)) as any[]).map((r) => r.c);
  }
  return JSON.stringify(out);
}
async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const up = fs.readFileSync(path.join(dir, 'migration.sql'), 'utf8');
  const down = fs.readFileSync(path.join(dir, 'rollback.sql'), 'utf8');
  await run(down);
  check((await Promise.all(NEW.map(exists))).every((x) => !x), 'before: none of the three new tables exist');
  const before = await snapshot();
  check(!/\bdrop\b|\btruncate\b|\bdelete\b/i.test(up.replace(/ON DELETE (CASCADE|RESTRICT)/gi, '')), 'the migration contains no DROP / TRUNCATE / DELETE');
  check(statements(up).every((s) => /^(CREATE TABLE "(CodingProblem|CodingTestCase|CodeSubmission)"|CREATE INDEX .* ON "(CodingProblem|CodingTestCase|CodeSubmission)"|ALTER TABLE "(CodingProblem|CodingTestCase|CodeSubmission)" ADD CONSTRAINT)/.test(s)), 'every statement creates or constrains ONLY the three new tables');
  await run(up);
  check((await Promise.all(NEW.map(exists))).every(Boolean), 'after: all three tables exist');
  check((await snapshot()) === before, 'every pre-existing table has identical columns and row counts');

  const user = await prisma.user.create({ data: { name: 'M', studentId: 'MC-' + Date.now(), email: `mc-${Date.now()}@example.test`, passwordHash: 'x' }, select: { id: true } });
  const course = await prisma.course.create({ data: { code: 'MC' + (Date.now() % 100000), name: 'Mig' }, select: { id: true } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Mig topic' }, select: { id: true } });
  const prob = await prisma.codingProblem.create({ data: { topicId: topic.id, title: 'T', statement: 'S', samples: [], starterCode: {}, languages: ['python'], limits: {} } });
  check(prob.contentStatus === 'UNVERIFIED' && prob.isActive === true && prob.maxScore === 10, 'CodingProblem defaults: UNVERIFIED, active, 10 points');
  const tc = await prisma.codingTestCase.create({ data: { problemId: prob.id, input: '1', expectedOutput: '1' } });
  check(tc.isHidden === true && tc.weight === 1, 'CodingTestCase defaults: hidden, weight 1');
  const att = await prisma.examAttempt.create({ data: { userId: user.id, topicId: topic.id, deadlineAt: new Date(Date.now() + 3600000), configSnapshot: {}, servedQuestions: [], isDevTest: true } });
  await prisma.codeSubmission.create({ data: { attemptId: att.id, problemId: prob.id, userId: user.id, language: 'python', source: 'x', kind: 'RUN', status: 'OK' } });
  await prisma.examAttempt.delete({ where: { id: att.id } });
  check((await prisma.codeSubmission.count()) === 0, 'deleting a (developer) attempt cascades to its code submissions');
  await prisma.codeSubmission.create({ data: { attemptId: (await prisma.examAttempt.create({ data: { userId: user.id, topicId: topic.id, deadlineAt: new Date(), configSnapshot: {}, servedQuestions: [] } })).id, problemId: prob.id, userId: user.id, language: 'python', source: 'x', kind: 'RUN', status: 'OK' } });
  await prisma.codingProblem.delete({ where: { id: prob.id } });
  check((await prisma.codingTestCase.count()) === 0 && (await prisma.codeSubmission.count()) === 0, 'deleting a problem cascades to its test cases and submissions');
  await prisma.examAttempt.deleteMany({}); await prisma.topic.delete({ where: { id: topic.id } }); await prisma.course.delete({ where: { id: course.id } }); await prisma.user.delete({ where: { id: user.id } });
  await run(down);
  check((await Promise.all(NEW.map(exists))).every((x) => !x), 'rollback removes the three new tables');
  check((await snapshot()) === before, 'after rollback every pre-existing table is identical to before');
  await run(up);
  check((await Promise.all(NEW.map(exists))).every(Boolean), 'migration re-applies cleanly (left applied on minova_test)');
  console.log(`\n${passed} passed, ${failed} failed (coding migration rehearsal, minova_test only)`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
