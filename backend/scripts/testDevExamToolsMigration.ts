/**
 * Rehearsal of the PROPOSED additive migration prisma/proposed/20261108090000_dev_exam_tools on minova_test ONLY.
 * Not in prisma/migrations, so `prisma migrate deploy` can never apply it to dev/production. Leaves the table APPLIED.
 *   npx tsx scripts/testDevExamToolsMigration.ts
 */
import '../tests/integration/testEnv';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }
const dir = path.join(__dirname, '../prisma/proposed/20261108090000_dev_exam_tools');
const statements = (sql: string) => sql.split(/;\s*(?:\r?\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
async function run(sql: string) { for (const st of statements(sql)) await prisma.$executeRawUnsafe(st); }
const exists = async () => ((await prisma.$queryRawUnsafe(`select 1 from information_schema.tables where table_schema='public' and table_name='DevExamOverride'`)) as unknown[]).length > 0;
async function snapshot() {
  const tables = ((await prisma.$queryRawUnsafe(`select tablename from pg_tables where schemaname='public' and tablename not in ('_prisma_migrations','DevExamOverride') order by 1`)) as { tablename: string }[]).map((r) => r.tablename);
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
  check(!(await exists()), 'before: DevExamOverride does not exist');
  const before = await snapshot();
  check(!/\bdrop\b|\btruncate\b|\bdelete\b|\balter table "(?!DevExamOverride)/i.test(up.replace(/ON DELETE (CASCADE|RESTRICT)/gi, '')), 'the migration contains no DROP / TRUNCATE / DELETE and alters no other table');
  await run(up);
  check(await exists(), 'after: DevExamOverride exists');
  check((await snapshot()) === before, 'every pre-existing table has identical columns and row counts');
  const user = await prisma.user.create({ data: { name: 'M', studentId: 'MD-' + Date.now(), email: `md-${Date.now()}@example.test`, passwordHash: 'x' }, select: { id: true } });
  const course = await prisma.course.create({ data: { code: 'MD' + (Date.now() % 100000), name: 'Mig' }, select: { id: true } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Mig topic' }, select: { id: true } });
  const o = await prisma.devExamOverride.create({ data: { userId: user.id, topicId: topic.id, expiresAt: new Date(Date.now() + 60000) } });
  check(o.unlockedForTesting === true, 'default unlockedForTesting = true');
  let dup = false; try { await prisma.devExamOverride.create({ data: { userId: user.id, topicId: topic.id, expiresAt: new Date() } }); } catch { dup = true; }
  check(dup, 'one override per user and topic (unique)');
  await prisma.user.delete({ where: { id: user.id } });
  check((await prisma.devExamOverride.count({ where: { id: o.id } })) === 0, 'deleting the user cascades to the override');
  await prisma.topic.delete({ where: { id: topic.id } }); await prisma.course.delete({ where: { id: course.id } });
  await run(down);
  check(!(await exists()), 'rollback removes the table');
  check((await snapshot()) === before, 'after rollback every pre-existing table is identical to before');
  await run(up);
  check(await exists(), 'migration re-applies cleanly (left applied on minova_test)');
  console.log(`\n${passed} passed, ${failed} failed`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
