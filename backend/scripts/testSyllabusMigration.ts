/**
 * Rehearses the PROPOSED additive migration (prisma/proposed/...) on the isolated
 * `minova_test` database ONLY. It never touches the dev/production database and never
 * regenerates the shared Prisma client.
 *
 *   npx tsx scripts/testSyllabusMigration.ts --print-sql     # show the exact SQL the 6 schema changes imply (no DB)
 *   npx tsx scripts/testSyllabusMigration.ts                 # full rehearsal; leaves minova_test MIGRATED
 *   npx tsx scripts/testSyllabusMigration.ts --restore       # rolls minova_test back to the repo's migration state
 *
 * What the rehearsal proves:
 *   1. the proposed migration.sql is byte-for-byte what the schema change implies,
 *   2. pre-existing records are unchanged (per-table checksums over the OLD columns),
 *   3. new columns/index exist with the documented defaults and existing rows get them,
 *   4. the DB has no drift from the patched schema (prisma migrate diff --exit-code),
 *   5. the CURRENT (old) Prisma client keeps working against the migrated schema,
 *   6. rollback.sql restores the old shape and records, and the migration can be re-applied.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import dotenv from 'dotenv';

const MIGRATION = '20261104120000_syllabus_visibility_and_diagnostic_kind';
const BACKEND = path.join(__dirname, '..');
const PROPOSED = path.join(BACKEND, 'prisma/proposed', MIGRATION);
const REPO_SCHEMA = path.join(BACKEND, 'prisma/schema.prisma');

// ---------------------------------------------------------------- guards ----
const dbNameOf = (url?: string) => (url ? new URL(url).pathname.slice(1) : '');
const testEnv = dotenv.parse(fs.readFileSync(path.join(BACKEND, '.env.test')));
const devEnv = fs.existsSync(path.join(BACKEND, '.env')) ? dotenv.parse(fs.readFileSync(path.join(BACKEND, '.env'))) : {};
if (dbNameOf(testEnv.DATABASE_URL) !== 'minova_test') throw new Error('REFUSING: .env.test does not target minova_test');
if (devEnv.DATABASE_URL && dbNameOf(devEnv.DATABASE_URL) === 'minova_test') throw new Error('REFUSING: dev .env points at minova_test');
process.env.DATABASE_URL = testEnv.DATABASE_URL; // process env wins over any .env file Prisma might read
const TEST_URL = testEnv.DATABASE_URL;

const say = (s = '') => process.stdout.write(s + '\n');
let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); }
}

// ------------------------------------------------- schema patch (exactly 6) ----
const TOPIC_FIELDS = `
  // Syllabus alignment (additive; the defaults keep every existing row exactly as it is today)
  syllabusTier String  @default("CORE") // CORE | OPTIONAL | EXTENSION | UNVERIFIED
  isActive     Boolean @default(true)   // false = hidden from the normal student view (never deleted)
  sortOrder    Int?                     // official weekly sequence, display only
  unit         String?                  // outline wording, e.g. "Weeks 9-11"
`;
const DIAG_FIELD = `
  kind           String   @default("FULL") // FULL | SUPPLEMENTARY (new-topics-only diagnostic, stored separately)
`;

function patchSchema(src: string): string {
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  let s = src.replace(/\r\n/g, '\n');
  const model = (name: string) => {
    const m = s.match(new RegExp(`model ${name} \\{[\\s\\S]*?\\n\\}`));
    if (!m) throw new Error(`model ${name} not found`);
    return m;
  };
  const topic = model('Topic');
  const topicPatched = topic[0]
    .replace('  prerequisiteTopicId String?\n', `  prerequisiteTopicId String?\n${TOPIC_FIELDS}`)
    .replace('  @@index([courseId])\n}', '  @@index([courseId])\n  @@index([courseId, isActive, sortOrder])\n}');
  if (topicPatched === topic[0] || !topicPatched.includes('@@index([courseId, isActive, sortOrder])') || !topicPatched.includes('syllabusTier')) throw new Error('Topic patch anchors not found');
  s = s.replace(topic[0], topicPatched);

  const diag = model('DiagnosticAttempt');
  const diagPatched = diag[0].replace(/(  completedAt +DateTime +@default\(now\(\)\)\n)/, `$1${DIAG_FIELD}`);
  if (diagPatched === diag[0]) throw new Error('DiagnosticAttempt patch anchor not found');
  s = s.replace(diag[0], diagPatched);
  return s.replace(/\n/g, eol);
}

const norm = (sql: string) => sql.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();

// -------------------------------------------------------------- prisma CLI ----
const PRISMA_CLI = path.join(BACKEND, 'node_modules/prisma/build/index.js');
function prisma(args: string[], schema: string | null, opts: { allowFail?: boolean } = {}): string {
  try {
    return execFileSync(process.execPath, [PRISMA_CLI, ...args, ...(schema ? ['--schema', schema] : [])], {
      cwd: BACKEND, encoding: 'utf8', env: { ...process.env, DATABASE_URL: TEST_URL }, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e: any) {
    if (opts.allowFail) return `EXIT ${e.status}\n${e.stdout ?? ''}${e.stderr ?? ''}`;
    throw new Error(`prisma ${args[0]} failed: ${String(e.stderr || e.message).slice(0, 600)}`);
  }
}

function buildWorkdir(): { dir: string; schema: string; patched: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-test-'));
  const pdir = path.join(dir, 'prisma');
  fs.mkdirSync(path.join(pdir, 'migrations'), { recursive: true });
  const src = fs.readFileSync(REPO_SCHEMA, 'utf8');
  const patched = patchSchema(src);
  const schema = path.join(pdir, 'schema.prisma');
  fs.writeFileSync(schema, patched);
  for (const entry of fs.readdirSync(path.join(BACKEND, 'prisma/migrations'))) {
    const from = path.join(BACKEND, 'prisma/migrations', entry);
    const to = path.join(pdir, 'migrations', entry);
    if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to); for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f)); } else fs.copyFileSync(from, to);
  }
  fs.mkdirSync(path.join(pdir, 'migrations', MIGRATION));
  fs.copyFileSync(path.join(PROPOSED, 'migration.sql'), path.join(pdir, 'migrations', MIGRATION, 'migration.sql'));
  return { dir, schema, patched };
}

// ------------------------------------------------------------------- main ----
async function main() {
  const restoreOnly = process.argv.includes('--restore');
  const printSql = process.argv.includes('--print-sql');

  // The exact SQL implied by the six schema changes (schema -> schema diff, no database involved).
  const tmpOld = path.join(os.tmpdir(), `old-schema-${process.pid}.prisma`);
  const tmpNew = path.join(os.tmpdir(), `new-schema-${process.pid}.prisma`);
  fs.writeFileSync(tmpOld, fs.readFileSync(REPO_SCHEMA, 'utf8'));
  fs.writeFileSync(tmpNew, patchSchema(fs.readFileSync(REPO_SCHEMA, 'utf8')));
  const implied = prisma(['migrate', 'diff', '--from-schema-datamodel', tmpOld, '--to-schema-datamodel', tmpNew, '--script'], null);
  if (printSql) { say(implied); return; }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PrismaClient } = require('@prisma/client') as typeof import('@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const q = async <T = any>(sql: string): Promise<T[]> => (await db.$queryRawUnsafe(sql)) as T[];
  const [{ current_database }] = await q<{ current_database: string }>('SELECT current_database()');
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}"`);
  say(`Connected to "${current_database}" (the only database this script will touch).`);

  const work = buildWorkdir();
  const hasCol = async (table: string, col: string) => (await q(`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name='${col}'`)).length > 0;
  const forward = () => prisma(['migrate', 'deploy'], work.schema);
  const rollback = async () => {
    prisma(['db', 'execute', '--file', path.join(PROPOSED, 'rollback.sql')], work.schema);
    await db.$executeRawUnsafe(`DELETE FROM "_prisma_migrations" WHERE migration_name = '${MIGRATION}'`);
  };

  if (restoreOnly) {
    if (await hasCol('Topic', 'syllabusTier')) { await rollback(); say('minova_test restored to the repo migration state.'); } else say('minova_test already at the repo migration state.');
    await db.$disconnect();
    return;
  }

  // 1. the proposed SQL is exactly what the schema change implies
  const proposedSql = fs.readFileSync(path.join(PROPOSED, 'migration.sql'), 'utf8');
  check(norm(proposedSql).replace(/^--.*\n/gm, '').trim() === norm(implied).replace(/^--.*\n/gm, '').trim(), 'migration.sql is exactly what the six schema changes imply (prisma migrate diff)');
  const stmts = proposedSql.split('\n').filter((l) => /^(ALTER|CREATE|DROP)/.test(l.trim()) || /^\s+ADD COLUMN/.test(l));
  say(`   (${stmts.length} SQL lines; see migration.sql)`);

  // 2. start from the repo's migration state with a clean, synthetic legacy dataset
  if (await hasCol('Topic', 'syllabusTier')) await rollback();
  const tables = (await q<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY 1`)).map((t) => t.tablename);
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
  check(!(await hasCol('Topic', 'syllabusTier')) && !(await hasCol('DiagnosticAttempt', 'kind')), 'test database starts at the repo migration state (no new columns)');

  // Synthetic legacy data (test-only): a course, topics with prerequisites, students with every kind of record.
  const course = await db.course.create({ data: { code: 'MIGTEST', name: 'Migration Rehearsal Course' } });
  const t1 = await db.topic.create({ data: { courseId: course.id, name: 'Alpha' } });
  const t2 = await db.topic.create({ data: { courseId: course.id, name: 'Beta', prerequisiteTopicId: t1.id } });
  const t3 = await db.topic.create({ data: { courseId: course.id, name: 'Gamma', prerequisiteTopicId: t2.id } });
  const u1 = await db.user.create({ data: { name: 'Mig One', studentId: 'MIG-1', email: 'mig1@example.test', passwordHash: 'x' } });
  const u2 = await db.user.create({ data: { name: 'Mig Two', studentId: 'MIG-2', email: 'mig2@example.test', passwordHash: 'x' } });
  const pq = await db.practiceQuestion.create({ data: { courseId: course.id, topicId: t1.id, question: 'Q?', options: [{ letter: 'A', text: 'x' }], correctAnswer: 'A', subtopic: 'S1', difficulty: 'EASY', questionType: 'MCQ' } });
  const dq = await db.diagnosticQuestion.create({ data: { courseId: course.id, topicId: t1.id, question: 'DQ?', optionA: 'a', optionB: 'b', optionC: 'c', optionD: 'd', correctAnswer: 'A' } });
  for (const u of [u1, u2]) {
    await db.topicMastery.create({ data: { userId: u.id, courseId: course.id, topicId: t1.id, masteryPercentage: 72.5, status: 'Developing', attempts: 3 } });
    await db.topicMastery.create({ data: { userId: u.id, courseId: course.id, topicId: t2.id, masteryPercentage: 31, status: 'Weak/Critical', attempts: 1 } });
    const da = await db.diagnosticAttempt.create({ data: { userId: u.id, courseId: course.id, score: 1, totalQuestions: 1 } });
    await db.diagnosticAnswer.create({ data: { attemptId: da.id, questionId: dq.id, topicId: t1.id, selectedAnswer: 'A', isCorrect: true } });
    await db.practiceQuestionAttempt.create({ data: { userId: u.id, questionId: pq.id, topicId: t1.id, difficulty: 'EASY', isCorrect: true } });
    await db.assessmentAttempt.create({ data: { userId: u.id, courseId: course.id, topicId: t1.id, difficulty: 'EASY', questionIds: [pq.id], servedQuestions: [{ id: pq.id }], status: 'completed', score: 1, maxScore: 1, percentage: 100, answers: { [pq.id]: { earned: 1 } } } });
    const lp = await db.learningPath.create({ data: { userId: u.id, courseId: course.id, status: 'active' } });
    await db.learningPathItem.create({ data: { learningPathId: lp.id, topicId: t2.id, sequenceOrder: 1, estimatedMinutes: 25 } });
    await db.learningActivity.create({ data: { userId: u.id, courseId: course.id, topicId: t1.id, activityType: 'PRACTICE', durationSeconds: 120 } });
    await db.aIInteraction.create({ data: { userId: u.id, courseId: course.id, topicId: t1.id, interactionType: 'chat', userMessage: 'hi', aiResponse: 'hello' } });
  }
  void t3;

  // 3. checksum every table over its PRE-migration columns
  const columnsBefore: Record<string, string[]> = {};
  for (const t of tables) columnsBefore[t] = (await q<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='${t}' ORDER BY ordinal_position`)).map((c) => c.column_name);
  const checksum = async (t: string) => (await q<{ c: string; n: number }>(`SELECT md5(coalesce(string_agg(row_to_json(x)::text, '|' ORDER BY x."id"), '')) AS c, count(*)::int AS n FROM (SELECT ${columnsBefore[t].map((c) => `"${c}"`).join(', ')} FROM "${t}") x`))[0];
  const snapshot = async () => { const m: Record<string, { c: string; n: number }> = {}; for (const t of tables) m[t] = await checksum(t); return m; };
  const before = await snapshot();
  const totalRows = Object.values(before).reduce((a, b) => a + b.n, 0);
  say(`Legacy fixture: ${tables.length} tables, ${totalRows} synthetic rows checksummed.`);
  const diffTables = (a: typeof before, b: typeof before) => tables.filter((t) => a[t].c !== b[t].c || a[t].n !== b[t].n);

  // 4. FORWARD migration through the real deploy path
  forward();
  const cols = await q<{ table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
    `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND (table_name='Topic' AND column_name IN ('syllabusTier','isActive','sortOrder','unit') OR table_name='DiagnosticAttempt' AND column_name='kind')`);
  const col = (t: string, c: string) => cols.find((x) => x.table_name === t && x.column_name === c);
  check(col('Topic', 'syllabusTier')?.data_type === 'text' && col('Topic', 'syllabusTier')?.is_nullable === 'NO' && /CORE/.test(col('Topic', 'syllabusTier')?.column_default ?? ''), 'Topic.syllabusTier: TEXT NOT NULL DEFAULT CORE');
  check(col('Topic', 'isActive')?.data_type === 'boolean' && col('Topic', 'isActive')?.is_nullable === 'NO' && /true/.test(col('Topic', 'isActive')?.column_default ?? ''), 'Topic.isActive: BOOLEAN NOT NULL DEFAULT true');
  check(col('Topic', 'sortOrder')?.data_type === 'integer' && col('Topic', 'sortOrder')?.is_nullable === 'YES' && col('Topic', 'sortOrder')?.column_default === null, 'Topic.sortOrder: INTEGER NULL, no default');
  check(col('Topic', 'unit')?.data_type === 'text' && col('Topic', 'unit')?.is_nullable === 'YES' && col('Topic', 'unit')?.column_default === null, 'Topic.unit: TEXT NULL, no default');
  check(col('DiagnosticAttempt', 'kind')?.data_type === 'text' && col('DiagnosticAttempt', 'kind')?.is_nullable === 'NO' && /FULL/.test(col('DiagnosticAttempt', 'kind')?.column_default ?? ''), 'DiagnosticAttempt.kind: TEXT NOT NULL DEFAULT FULL');
  const idx = await q(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='Topic' AND indexname='Topic_courseId_isActive_sortOrder_idx'`);
  check(idx.length === 1, 'index Topic(courseId, isActive, sortOrder) exists');
  const afterFwd = await snapshot();
  check(diffTables(before, afterFwd).length === 0, 'every pre-existing record is byte-identical after the migration (all tables, old columns)', diffTables(before, afterFwd).join(','));
  const defaults = (await q<{ tiers: string; active: string; sorted: number; kinds: string }>(`SELECT (SELECT string_agg(DISTINCT "syllabusTier", ',') FROM "Topic") AS tiers, (SELECT string_agg(DISTINCT "isActive"::text, ',') FROM "Topic") AS active, (SELECT count("sortOrder")::int FROM "Topic") AS sorted, (SELECT string_agg(DISTINCT kind, ',') FROM "DiagnosticAttempt") AS kinds`))[0];
  check(defaults.tiers === 'CORE' && defaults.active === 'true' && defaults.sorted === 0 && defaults.kinds === 'FULL', 'existing rows received the documented defaults (CORE / active / no order / FULL)', JSON.stringify(defaults));
  const drift = prisma(['migrate', 'diff', '--from-schema-datasource', work.schema, '--to-schema-datamodel', work.schema, '--exit-code'], null, { allowFail: true });
  check(!drift.startsWith('EXIT'), 'no drift between the migrated database and the patched schema (migrate diff --exit-code)', drift.slice(0, 200));
  const deployAgain = prisma(['migrate', 'deploy'], work.schema);
  check(/No pending migrations/i.test(deployAgain), 'running migrate deploy again is a no-op');

  // 5. the CURRENT (old) Prisma client still works against the migrated schema
  const topicsSeen = await db.topic.findMany({ where: { courseId: course.id }, orderBy: { name: 'asc' } });
  check(topicsSeen.length === 3 && topicsSeen.every((t) => !('syllabusTier' in t)), 'old Prisma client reads topics from the migrated database (unaware of the new columns)');
  const created = await db.topic.create({ data: { courseId: course.id, name: 'Delta' } });
  const delta = (await q<{ syllabusTier: string; isActive: boolean; sortOrder: number | null }>(`SELECT "syllabusTier","isActive","sortOrder" FROM "Topic" WHERE id='${created.id}'`))[0];
  check(delta.syllabusTier === 'CORE' && delta.isActive === true && delta.sortOrder === null, 'a topic created by the old client automatically gets the defaults');
  const da2 = await db.diagnosticAttempt.create({ data: { userId: u1.id, courseId: course.id, score: 0, totalQuestions: 1 } });
  check((await q<{ kind: string }>(`SELECT kind FROM "DiagnosticAttempt" WHERE id='${da2.id}'`))[0].kind === 'FULL', 'a diagnostic submitted by the old client is stored as kind FULL');
  check((await db.topicMastery.findMany({ where: { courseId: course.id } })).length === 4, 'old client reads existing mastery rows from the migrated database');
  await db.topic.delete({ where: { id: created.id } });
  await db.diagnosticAnswer.deleteMany({ where: { attemptId: da2.id } });
  await db.diagnosticAttempt.delete({ where: { id: da2.id } });
  check(diffTables(before, await snapshot()).length === 0, 'old-client writes and cleanup leave the original records unchanged');

  // 6. rollback restores the old shape and records; migration is re-appliable
  await rollback();
  check(!(await hasCol('Topic', 'syllabusTier')) && !(await hasCol('Topic', 'isActive')) && !(await hasCol('Topic', 'sortOrder')) && !(await hasCol('Topic', 'unit')) && !(await hasCol('DiagnosticAttempt', 'kind')), 'rollback.sql removes all five new columns');
  check((await q(`SELECT 1 FROM pg_indexes WHERE indexname='Topic_courseId_isActive_sortOrder_idx'`)).length === 0, 'rollback.sql removes the new index');
  check(diffTables(before, await snapshot()).length === 0, 'after rollback every record is still identical to the original');
  forward();
  check(diffTables(before, await snapshot()).length === 0 && (await hasCol('Topic', 'syllabusTier')), 'the migration re-applies cleanly after a rollback, records still identical');

  // 7. backup rehearsal (read-only dump of the TEST database)
  const pgDump = [process.env.PG_DUMP, 'C:/Program Files/PostgreSQL/17/bin/pg_dump.exe', 'C:/Program Files/PostgreSQL/16/bin/pg_dump.exe'].filter(Boolean).find((p) => p && fs.existsSync(p as string));
  if (pgDump) {
    const out = path.join(os.tmpdir(), `minova_test-backup-${process.pid}.dump`);
    const u = new URL(TEST_URL);
    execFileSync(pgDump as string, ['-Fc', '-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', 'minova_test', '-f', out], { env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password) }, stdio: 'ignore' });
    check(fs.existsSync(out) && fs.statSync(out).size > 1000, `pg_dump backup of minova_test works (${(fs.statSync(out).size / 1024).toFixed(0)} kB)`);
    fs.unlinkSync(out);
  } else say('NOTE: pg_dump not found; backup rehearsal skipped (set PG_DUMP to its path).');

  say(`\n${passed} passed, ${failed} failed (syllabus migration rehearsal on minova_test)`);
  say('minova_test is left MIGRATED so the regression suites can run against it; run with --restore to roll it back.');
  await db.$disconnect();
  fs.rmSync(work.dir, { recursive: true, force: true });
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { say(`FAIL: ${e instanceof Error ? e.message : e}`); process.exit(1); });
