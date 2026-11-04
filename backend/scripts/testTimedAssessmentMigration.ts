/**
 * Rehearses the PROPOSED timed-assessment migration (prisma/proposed/20261105090000_timed_assessment)
 * on the isolated `minova_test` database ONLY. Never touches dev/production.
 *
 *   npx tsx scripts/testTimedAssessmentMigration.ts            # full rehearsal; leaves minova_test MIGRATED
 *   npx tsx scripts/testTimedAssessmentMigration.ts --restore  # rolls minova_test back to the repo migration state
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import dotenv from 'dotenv';

const MIGRATION = '20261105090000_timed_assessment';
const BACKEND = path.join(__dirname, '..');
const PROPOSED = path.join(BACKEND, 'prisma/proposed', MIGRATION);
const SCHEMA = path.join(BACKEND, 'prisma/schema.prisma');

const dbNameOf = (url?: string) => (url ? new URL(url).pathname.slice(1) : '');
const testEnv = dotenv.parse(fs.readFileSync(path.join(BACKEND, '.env.test')));
const devEnv = fs.existsSync(path.join(BACKEND, '.env')) ? dotenv.parse(fs.readFileSync(path.join(BACKEND, '.env'))) : {};
if (dbNameOf(testEnv.DATABASE_URL) !== 'minova_test') throw new Error('REFUSING: .env.test does not target minova_test');
if (devEnv.DATABASE_URL && dbNameOf(devEnv.DATABASE_URL) === 'minova_test') throw new Error('REFUSING: dev .env points at minova_test');
process.env.DATABASE_URL = testEnv.DATABASE_URL;
const TEST_URL = testEnv.DATABASE_URL;

const say = (s = '') => process.stdout.write(s + '\n');
let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); }
}
const norm = (sql: string) => sql.replace(/\r\n/g, '\n').replace(/^--.*\n/gm, '').replace(/[ \t]+$/gm, '').trim();

const PRISMA_CLI = path.join(BACKEND, 'node_modules/prisma/build/index.js');
function prisma(args: string[], opts: { allowFail?: boolean; schema?: string } = {}): string {
  try {
    return execFileSync(process.execPath, [PRISMA_CLI, ...args, ...(opts.schema ? ['--schema', opts.schema] : [])], {
      cwd: BACKEND, encoding: 'utf8', env: { ...process.env, DATABASE_URL: TEST_URL }, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e: any) {
    if (opts.allowFail) return `EXIT ${e.status}\n${e.stdout ?? ''}${e.stderr ?? ''}`;
    throw new Error(`prisma ${args[0]} failed: ${String(e.stderr || e.message).slice(0, 600)}`);
  }
}

// Work directory = repo schema + all repo migrations + the proposed one (the repo prisma/migrations is never modified).
function buildWorkdir(): { dir: string; schema: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timed-mig-'));
  const pdir = path.join(dir, 'prisma');
  fs.mkdirSync(path.join(pdir, 'migrations'), { recursive: true });
  fs.copyFileSync(SCHEMA, path.join(pdir, 'schema.prisma'));
  for (const entry of fs.readdirSync(path.join(BACKEND, 'prisma/migrations'))) {
    const from = path.join(BACKEND, 'prisma/migrations', entry);
    const to = path.join(pdir, 'migrations', entry);
    if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to); for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f)); } else fs.copyFileSync(from, to);
  }
  fs.mkdirSync(path.join(pdir, 'migrations', MIGRATION));
  fs.copyFileSync(path.join(PROPOSED, 'migration.sql'), path.join(pdir, 'migrations', MIGRATION, 'migration.sql'));
  return { dir, schema: path.join(pdir, 'schema.prisma') };
}

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PrismaClient } = require('@prisma/client') as typeof import('@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  const q = async <T = any>(sql: string): Promise<T[]> => (await db.$queryRawUnsafe(sql)) as T[];
  const [{ current_database }] = await q<{ current_database: string }>('SELECT current_database()');
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}"`);
  say(`Connected to "${current_database}" (the only database this script will touch).`);

  const work = buildWorkdir();
  const hasTable = async () => (await q(`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='AssessmentTiming'`)).length > 0;
  const forward = () => prisma(['migrate', 'deploy'], { schema: work.schema });
  const rollback = async () => {
    prisma(['db', 'execute', '--file', path.join(PROPOSED, 'rollback.sql')], { schema: work.schema });
    await db.$executeRawUnsafe(`DELETE FROM "_prisma_migrations" WHERE migration_name = '${MIGRATION}'`);
  };

  if (process.argv.includes('--restore')) {
    if (await hasTable()) { await rollback(); say('minova_test restored to the repo migration state.'); } else say('minova_test already at the repo migration state.');
    await db.$disconnect();
    return;
  }

  // 1. start from the repo migration state
  if (await hasTable()) await rollback();
  check(!(await hasTable()), 'test database starts at the repo migration state (no AssessmentTiming table)');

  // 2. the proposed SQL is exactly what the schema implies (diff of the real pre-migration DB -> schema)
  const implied = prisma(['migrate', 'diff', '--from-schema-datasource', SCHEMA, '--to-schema-datamodel', SCHEMA, '--script']);
  check(norm(fs.readFileSync(path.join(PROPOSED, 'migration.sql'), 'utf8')) === norm(implied), 'migration.sql is exactly what prisma migrate diff produces from the pre-migration database');
  const sql = fs.readFileSync(path.join(PROPOSED, 'migration.sql'), 'utf8');
  const stmts = norm(sql).split(';').map((x) => x.trim()).filter(Boolean);
  check(
    stmts.length > 0 && stmts.every((x) => /^(CREATE TABLE "AssessmentTiming"|CREATE (UNIQUE )?INDEX "AssessmentTiming_|ALTER TABLE "AssessmentTiming" ADD CONSTRAINT)/.test(x)),
    `migration.sql: all ${stmts.length} statements create or constrain only the new table (no ALTER/DROP/DELETE/UPDATE on existing tables)`,
  );

  // 3. synthetic legacy dataset (test-only) and per-table checksums
  const tables = (await q<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY 1`)).map((t) => t.tablename);
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const course = await db.course.create({ data: { code: 'TMIG', name: 'Timed Migration Rehearsal' } });
  const t1 = await db.topic.create({ data: { courseId: course.id, name: 'Alpha' } });
  const u1 = await db.user.create({ data: { name: 'T One', studentId: 'TM-1', email: 'tm1@example.test', passwordHash: 'x' } });
  const pq = await db.practiceQuestion.create({ data: { courseId: course.id, topicId: t1.id, question: 'Q?', options: [{ letter: 'A', text: 'x' }], correctAnswer: 'A', subtopic: 'S1', difficulty: 'EASY', questionType: 'MCQ' } });
  await db.topicMastery.create({ data: { userId: u1.id, courseId: course.id, topicId: t1.id, masteryPercentage: 66, status: 'Developing', attempts: 2 } });
  const doneAttempt = await db.assessmentAttempt.create({ data: { userId: u1.id, courseId: course.id, topicId: t1.id, difficulty: 'EASY', questionIds: [pq.id], servedQuestions: [{ id: pq.id }], status: 'completed', score: 1, maxScore: 1, percentage: 100, answers: { [pq.id]: { earned: 1 } } } });
  const liveAttempt = await db.assessmentAttempt.create({ data: { userId: u1.id, courseId: course.id, topicId: t1.id, difficulty: 'MEDIUM', questionIds: [pq.id], servedQuestions: [{ id: pq.id }], status: 'in_progress' } });

  const colsBefore: Record<string, string[]> = {};
  for (const t of tables) colsBefore[t] = (await q<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='${t}' ORDER BY ordinal_position`)).map((c) => c.column_name);
  const checksum = async (t: string) => (await q<{ c: string; n: number }>(`SELECT md5(coalesce(string_agg(row_to_json(x)::text, '|' ORDER BY x."id"), '')) AS c, count(*)::int AS n FROM (SELECT ${colsBefore[t].map((c) => `"${c}"`).join(', ')} FROM "${t}") x`))[0];
  const snapshot = async () => { const m: Record<string, { c: string; n: number }> = {}; for (const t of tables) m[t] = await checksum(t); return m; };
  const before = await snapshot();
  const diffTables = (a: typeof before, b: typeof before) => tables.filter((t) => a[t].c !== b[t].c || a[t].n !== b[t].n);
  const rows = Object.values(before).reduce((a, b) => a + b.n, 0);
  say(`Legacy fixture: ${tables.length} tables, ${rows} synthetic rows checksummed.`);

  // 4. the NEW Prisma client works against the NOT-YET-migrated database for every existing model
  const readBefore = await db.assessmentAttempt.findMany({ where: { userId: u1.id }, orderBy: { createdAt: 'asc' } });
  check(readBefore.length === 2, 'new Prisma client reads AssessmentAttempt rows from the un-migrated database');
  const claimed = await db.assessmentAttempt.updateMany({ where: { id: liveAttempt.id, status: 'in_progress' }, data: { status: 'grading' } });
  await db.assessmentAttempt.updateMany({ where: { id: liveAttempt.id, status: 'grading' }, data: { status: 'in_progress' } });
  check(claimed.count === 1, 'the existing claim/release writes work un-migrated');
  check(diffTables(before, await snapshot()).length === 0, 'those reads/writes left every record identical');

  // 5. forward migration through the real deploy path
  forward();
  check(await hasTable(), 'AssessmentTiming table created');
  const cols = await q<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='AssessmentTiming'`);
  const col = (c: string) => cols.find((x) => x.column_name === c);
  check(cols.length === 21, `AssessmentTiming has the 21 documented columns`, `got ${cols.length}`);
  check(col('deadlineAt')?.is_nullable === 'NO' && col('hiddenSince')?.is_nullable === 'YES' && col('submitReason')?.is_nullable === 'YES', 'required vs optional columns are as designed');
  check(/false/.test(col('autoSubmitted')?.column_default ?? '') && /false/.test(col('isProvisional')?.column_default ?? '') && /NEW/.test(col('deadlineSource')?.column_default ?? ''), 'defaults are as designed (autoSubmitted/isProvisional false, source NEW)');
  check(col('tabSwitchCount')?.is_nullable === 'NO' && /0/.test(col('tabSwitchCount')?.column_default ?? '') && col('warningState')?.is_nullable === 'NO' && /NONE/.test(col('warningState')?.column_default ?? '') && col('warningShownAt')?.is_nullable === 'YES' && col('warningAnsweredAt')?.is_nullable === 'YES', 'tab-switch columns: tabSwitchCount INT NOT NULL 0, warningState TEXT NOT NULL NONE, shown/answered timestamps nullable');
  check((await q(`SELECT 1 FROM pg_indexes WHERE tablename='AssessmentTiming' AND indexname='AssessmentTiming_attemptId_key'`)).length === 1, 'unique index on attemptId (one timing row per attempt)');
  const fk = await q<{ confdeltype: string }>(`SELECT confdeltype FROM pg_constraint WHERE conname='AssessmentTiming_attemptId_fkey'`);
  check(fk.length === 1 && fk[0].confdeltype === 'c', 'foreign key to AssessmentAttempt with ON DELETE CASCADE');
  check(diffTables(before, await snapshot()).length === 0, 'every pre-existing record is byte-identical after the migration (all tables, all columns)', diffTables(before, await snapshot()).join(','));
  const drift = prisma(['migrate', 'diff', '--from-schema-datasource', SCHEMA, '--to-schema-datamodel', SCHEMA, '--exit-code'], { allowFail: true });
  check(!drift.startsWith('EXIT'), 'no drift between the migrated database and schema.prisma', drift.slice(0, 200));
  check(/No pending migrations/i.test(prisma(['migrate', 'deploy'], { schema: work.schema })), 'running migrate deploy again is a no-op');

  // 6. the table works, enforces uniqueness, and cascades
  const tm = await db.assessmentTiming.create({ data: { attemptId: liveAttempt.id, timeLimitSeconds: 1200, startedAt: new Date(), deadlineAt: new Date(Date.now() + 1200_000) } });
  check(tm.deadlineSource === 'NEW' && tm.autoSubmitted === false && JSON.stringify(tm.savedAnswers) === '{}' && tm.tabSwitchCount === 0 && tm.warningState === 'NONE' && tm.warningShownAt === null && tm.warningAnsweredAt === null, 'a new timing row gets the defaults (no switches, no warning state)');
  let dup = false;
  try { await db.assessmentTiming.create({ data: { attemptId: liveAttempt.id, timeLimitSeconds: 1, startedAt: new Date(), deadlineAt: new Date() } }); } catch { dup = true; }
  check(dup, 'a second timing row for the same attempt is rejected (unique)');
  const withTiming = await db.assessmentAttempt.findUnique({ where: { id: liveAttempt.id }, include: { timing: true } });
  check(withTiming?.timing?.id === tm.id, 'attempt.timing relation resolves');
  await db.assessmentTiming.delete({ where: { id: tm.id } });
  check(diffTables(before, await snapshot()).length === 0, 'after test writes and cleanup, the original records are unchanged');
  void doneAttempt;

  // 7. rollback and re-apply
  await rollback();
  check(!(await hasTable()), 'rollback.sql removes the table');
  check(diffTables(before, await snapshot()).length === 0, 'after rollback every record is still identical to the original');
  forward();
  check((await hasTable()) && diffTables(before, await snapshot()).length === 0, 'the migration re-applies cleanly after a rollback, records still identical');

  // 8. backup rehearsal (read-only dump of the TEST database)
  const pgDump = [process.env.PG_DUMP, 'C:/Program Files/PostgreSQL/17/bin/pg_dump.exe', 'C:/Program Files/PostgreSQL/16/bin/pg_dump.exe'].filter(Boolean).find((p) => p && fs.existsSync(p as string));
  if (pgDump) {
    const out = path.join(os.tmpdir(), `minova_test-backup-${process.pid}.dump`);
    const u = new URL(TEST_URL);
    execFileSync(pgDump as string, ['-Fc', '-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', 'minova_test', '-f', out], { env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password) }, stdio: 'ignore' });
    check(fs.existsSync(out) && fs.statSync(out).size > 1000, `pg_dump backup of minova_test works (${(fs.statSync(out).size / 1024).toFixed(0)} kB)`);
    fs.unlinkSync(out);
  } else say('NOTE: pg_dump not found; backup rehearsal skipped (set PG_DUMP).');

  say(`\n${passed} passed, ${failed} failed (timed-assessment migration rehearsal on minova_test)`);
  say('minova_test is left MIGRATED so the regression suites can run against it; run with --restore to roll it back.');
  await db.$disconnect();
  fs.rmSync(work.dir, { recursive: true, force: true });
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { say(`FAIL: ${e instanceof Error ? e.message : e}`); process.exit(1); });
