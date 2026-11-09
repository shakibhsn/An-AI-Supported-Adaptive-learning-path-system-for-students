/**
 * Rehearsal of the PROPOSED additive migration prisma/proposed/20261107090000_topic_exam on minova_test ONLY.
 * Not in prisma/migrations, so `prisma migrate deploy` can never apply it to dev/production.
 *   npx tsx scripts/testTopicExamMigration.ts
 */
import '../tests/integration/testEnv';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }
const dir = path.join(__dirname, '../prisma/proposed/20261107090000_topic_exam');
const NEW = ['UserRole', 'TopicExamSettings', 'ExamConfig', 'ExamAttempt', 'TopicExamResult', 'ContentReview'];
const statements = (sql: string) => sql.split(/;\s*(?:\r?\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
async function run(sql: string) { for (const st of statements(sql)) await prisma.$executeRawUnsafe(st); }
const exists = async (t: string) => ((await prisma.$queryRawUnsafe(`select 1 from information_schema.tables where table_schema='public' and table_name='${t}'`)) as unknown[]).length === 1;
async function existingSnapshot() {
  const tables = ((await prisma.$queryRawUnsafe(`select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by 1`)) as { tablename: string }[]).map((t) => t.tablename).filter((t) => !NEW.includes(t));
  const out: Record<string, unknown> = {};
  for (const t of tables) {
    out[t + ':count'] = Number(((await prisma.$queryRawUnsafe(`select count(*)::int c from "${t}"`)) as any[])[0].c);
    out[t + ':cols'] = ((await prisma.$queryRawUnsafe(`select column_name||':'||data_type||':'||is_nullable c from information_schema.columns where table_schema='public' and table_name='${t}' order by 1`)) as any[]).map((r) => r.c).join(',');
  }
  return JSON.stringify(out);
}

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const up = fs.readFileSync(path.join(dir, 'migration.sql'), 'utf8');
  const down = fs.readFileSync(path.join(dir, 'rollback.sql'), 'utf8');

  // later phases add tables that reference ExamAttempt (coding). They have their own rehearsals: take them off first, put them back at the end.
  const codingDir = path.join(__dirname, '../prisma/proposed/20261109090000_coding');
  await run(fs.readFileSync(path.join(codingDir, 'rollback.sql'), 'utf8'));
  await run(down); // start from the pre-migration state
  check((await Promise.all(NEW.map(exists))).every((x) => !x), 'before: none of the six new tables exist');
  const before = await existingSnapshot();

  check(!/\bdrop\b|\btruncate\b|\bdelete\b/i.test(up.replace(/ON DELETE (CASCADE|RESTRICT)/gi, '')), 'the migration contains no DROP / TRUNCATE / DELETE');
  const stmts = statements(up);
  check(stmts.every((s) => /^(CREATE TABLE "(UserRole|TopicExamSettings|ExamConfig|ExamAttempt|TopicExamResult|ContentReview)"|CREATE (UNIQUE )?INDEX .* ON "(UserRole|TopicExamSettings|ExamConfig|ExamAttempt|TopicExamResult|ContentReview)"|ALTER TABLE "(UserRole|TopicExamSettings|ExamConfig|ExamAttempt|TopicExamResult|ContentReview)" ADD CONSTRAINT)/.test(s)), `all ${stmts.length} statements only create/attach the new tables (no existing table is altered)`);

  await run(up);
  check((await Promise.all(NEW.map(exists))).every(Boolean), 'after: all six tables exist');
  check((await existingSnapshot()) === before, 'every pre-existing table has identical columns and row counts');

  const diff = execFileSync(process.execPath, [path.join(__dirname, '../node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-url', process.env.DATABASE_URL!, '--to-schema-datamodel', path.join(__dirname, '../prisma/schema.prisma'), '--script'], { encoding: 'utf8' });
  const diffWithoutDevTools = diff.split(/\n\s*\n/).filter((blk) => !/DevExamOverride|CodingProblem|CodingTestCase|CodeSubmission/.test(blk)).join('\n\n'); // that table has its own rehearsal
  check(!/CREATE|ALTER|DROP/.test(diffWithoutDevTools.replace(/-- This is an empty migration\./, '')), 'prisma migrate diff reports no remaining difference (no drift)', diff.slice(0, 200));

  // defaults and constraints, using the real client
  const user = await prisma.user.create({ data: { name: 'M', studentId: 'MIG-' + Date.now(), email: `mig-${Date.now()}@example.test`, passwordHash: 'x' }, select: { id: true } });
  const course = await prisma.course.create({ data: { code: 'MG' + (Date.now() % 100000), name: 'Mig' }, select: { id: true } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Mig topic' }, select: { id: true } });
  const role = await prisma.userRole.create({ data: { userId: user.id } });
  check(role.role === 'STUDENT', 'UserRole defaults to STUDENT');
  const set = await prisma.topicExamSettings.create({ data: { topicId: topic.id } });
  check(set.examEligible && set.isActive && set.studentVisible, 'TopicExamSettings defaults: eligible, active, visible');
  const cfg = await prisma.examConfig.create({ data: { topicId: topic.id, distribution: { MCQ: 15, SHORT_ANSWER: 5, PROBLEM_SOLVING: 5, CODING: 0 } } });
  check(cfg.durationSeconds === 3600 && cfg.passPercentage === 80 && cfg.maxAttempts === 3 && cfg.cooldownHours === 24 && cfg.enabled && cfg.reviewMode === 'PASS_OR_EXHAUSTED', 'ExamConfig defaults: 60 min, 80 %, 3 attempts, 24 h cooldown');
  const att = await prisma.examAttempt.create({ data: { userId: user.id, topicId: topic.id, deadlineAt: new Date(Date.now() + 3600000), configSnapshot: {}, servedQuestions: [] } });
  check(att.status === 'in_progress' && !att.isDevTest && att.tabSwitchCount === 0 && att.warningState === 'NONE' && !att.masteryApplied && att.rev === 0, 'ExamAttempt defaults: in progress, not a dev test, no tab switches, mastery not applied');
  await prisma.topicExamResult.create({ data: { userId: user.id, topicId: topic.id } });
  let dup = false; try { await prisma.topicExamResult.create({ data: { userId: user.id, topicId: topic.id } }); } catch { dup = true; }
  check(dup, 'one TopicExamResult per student and topic (unique)');
  let dup2 = false; try { await prisma.userRole.create({ data: { userId: user.id } }); } catch { dup2 = true; }
  check(dup2, 'one role row per user (unique)');
  const cr = await prisma.contentReview.create({ data: { targetType: 'SOLUTION', targetKey: 'q1' } });
  check(cr.status === 'UNVERIFIED', 'ContentReview defaults to UNVERIFIED');
  await prisma.user.delete({ where: { id: user.id } }).then(() => check(false, 'deleting a user with exam rows is blocked (RESTRICT)')).catch(() => check(true, 'a user with exam attempts cannot be deleted by accident (RESTRICT)'));

  // rollback leaves everything that existed identical
  await prisma.examAttempt.deleteMany({}); await prisma.topicExamResult.deleteMany({});
  await prisma.userRole.deleteMany({}); await prisma.topicExamSettings.deleteMany({}); await prisma.examConfig.deleteMany({}); await prisma.contentReview.deleteMany({});
  await prisma.topic.delete({ where: { id: topic.id } }); await prisma.course.delete({ where: { id: course.id } }); await prisma.user.delete({ where: { id: user.id } });
  await run(down);
  check((await Promise.all(NEW.map(exists))).every((x) => !x), 'rollback removes the six new tables');
  check((await existingSnapshot()) === before, 'after rollback every pre-existing table is identical to before');
  await run(up);
  check((await Promise.all(NEW.map(exists))).every(Boolean), 're-apply works');
  await run(fs.readFileSync(path.join(codingDir, 'migration.sql'), 'utf8')); // leave the later-phase tables applied on minova_test

  console.log(`\n${passed} passed, ${failed} failed (topic exam migration rehearsal, minova_test only)`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch(async (e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
