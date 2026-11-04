/**
 * Rehearsal of the PROPOSED additive migration prisma/migrations/20261106090000_material_language (nullable
 * LearningMaterial.language). Runs ONLY against minova_test (refuses anything else). Not part of `prisma/migrations`,
 * so `prisma migrate deploy` can never apply it to dev/production.
 *
 *   npx tsx scripts/testMaterialLanguageMigration.ts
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
const dir = path.join(__dirname, '../prisma/migrations/20261106090000_material_language');
const up = fs.readFileSync(path.join(dir, 'migration.sql'), 'utf8');
const down = fs.readFileSync(path.join(dir, 'rollback.sql'), 'utf8');
const hasColumn = async () => ((await prisma.$queryRawUnsafe(`SELECT 1 FROM information_schema.columns WHERE table_name='LearningMaterial' AND column_name='language'`)) as unknown[]).length === 1;
const run = (sql: string) => prisma.$executeRawUnsafe(sql.replace(/;\s*$/, ''));

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);

  // start from the pre-migration state
  await run(down);
  check(!(await hasColumn()), 'before: no language column');

  // a pre-existing row (raw SQL, so it works without the new column)
  const suffix = Date.now();
  const course = await prisma.course.create({ data: { code: 'ML' + (suffix % 1000000), name: 'Mig course' }, select: { id: true } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Mig topic' }, select: { id: true } });
  await prisma.learningMaterial.create({ data: { id: 'm' + suffix, courseId: course.id, topicId: topic.id, title: 'Old', type: 'ARTICLE', url: 'https://example.test' }, select: { id: true } });
  const before = (await prisma.$queryRawUnsafe(`SELECT id,"courseId","topicId",title,description,type,url,provider,difficulty,"durationMinutes","sortOrder","isActive" FROM "LearningMaterial" WHERE id='m${suffix}'`)) as Record<string, unknown>[];

  await run(up);
  check(await hasColumn(), 'after migration: column exists');
  const col = (await prisma.$queryRawUnsafe(`SELECT is_nullable, column_default, data_type FROM information_schema.columns WHERE table_name='LearningMaterial' AND column_name='language'`)) as { is_nullable: string; column_default: string | null; data_type: string }[];
  check(col[0].is_nullable === 'YES' && col[0].column_default === null && col[0].data_type === 'text', 'column is nullable TEXT with no default');
  if (before.length) {
    const after = (await prisma.$queryRawUnsafe(`SELECT id,"courseId","topicId",title,description,type,url,provider,difficulty,"durationMinutes","sortOrder","isActive" FROM "LearningMaterial" WHERE id='m${suffix}'`)) as Record<string, unknown>[];
    const lang = (await prisma.$queryRawUnsafe(`SELECT language FROM "LearningMaterial" WHERE id='m${suffix}'`)) as { language: string | null }[];
    check(lang[0].language === null && JSON.stringify(after[0]) === JSON.stringify(before[0]), 'the pre-existing row is unchanged and its language is NULL');
  }

  // Prisma agrees the database now matches schema.prisma for this table (no drift)
  const diff = execFileSync(process.execPath, [path.join(__dirname, '../node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-url', process.env.DATABASE_URL!, '--to-schema-datamodel', path.join(__dirname, '../prisma/schema.prisma'), '--script'], { encoding: 'utf8' });
  check(!/language/i.test(diff), 'prisma migrate diff reports no remaining difference for the language column', diff.slice(0, 200));

  await run(down);
  check(!(await hasColumn()), 'rollback removes the column');
  if (before.length) {
    const back = (await prisma.$queryRawUnsafe(`SELECT id,"courseId","topicId",title,description,type,url,provider,difficulty,"durationMinutes","sortOrder","isActive" FROM "LearningMaterial" WHERE id='m${suffix}'`)) as Record<string, unknown>[];
    check(JSON.stringify(back[0]) === JSON.stringify(before[0]), 'rollback leaves the pre-existing row identical');
  }
  await run(up);
  check(await hasColumn(), 're-apply works');
  if (before.length) {
    await prisma.$executeRawUnsafe(`DELETE FROM "LearningMaterial" WHERE id='m${suffix}'`);
    await prisma.$executeRawUnsafe(`DELETE FROM "Topic" WHERE id='${topic.id}'`);
    await prisma.$executeRawUnsafe(`DELETE FROM "Course" WHERE id='${course.id}'`);
  }
  console.log(`\n${passed} passed, ${failed} failed (material language migration, minova_test only)`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch(async (e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
