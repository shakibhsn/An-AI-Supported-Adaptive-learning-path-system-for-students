/**
 * Applies the PROPOSED v2 migrations (M4a, M4b, M5) to the isolated `minova_test` database ONLY, one migration per transaction,
 * with pre/post checks and a stop on the first unexpected result. Approved by the owner for minova_test only (item 1).
 * Safety: the target is read from backend/.env.test; the script aborts unless it names `minova_test` and differs from the dev .env database.
 * Credentials are never printed. Rollback: the same wrapper method with each rollback.sql, in reverse order (see --rollback).
 *   node scripts/applyV2ToTestDb.cjs            (apply)
 *   node scripts/applyV2ToTestDb.cjs --rollback (reverse; only objects created by these migrations)
 */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto');
const backend = path.join(__dirname, '..');
const { PrismaClient } = require(path.join(backend, 'node_modules', '@prisma', 'client'));
const NAMES = ['20261110090000_question_bank', '20261111090000_course_exam', '20261112090000_testing'];
const NEW = ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog', 'CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent', 'TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'];
const PER = { [NAMES[0]]: NEW.slice(0, 5), [NAMES[1]]: NEW.slice(5, 12), [NAMES[2]]: NEW.slice(12) };
const EXPECT = { [NAMES[0]]: { fns: 2, trg: 4 }, [NAMES[1]]: { fns: 3, trg: 4 }, [NAMES[2]]: { fns: 3, trg: 3 } };   // from the safety pack inventory
const rollback = process.argv.includes('--rollback');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const dotenv = (f) => Object.fromEntries(read(f).split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '').trim()]));
const dbOf = (u) => new URL(u).pathname.slice(1);

const testUrl = dotenv(path.join(backend, '.env.test')).DATABASE_URL;
const devUrl = fs.existsSync(path.join(backend, '.env')) ? dotenv(path.join(backend, '.env')).DATABASE_URL : '';
if (dbOf(testUrl) !== 'minova_test') { console.error('ABORT: .env.test does not name minova_test'); process.exit(2); }
if (devUrl && dbOf(devUrl) === dbOf(testUrl)) { console.error('ABORT: dev and test databases are the same'); process.exit(2); }
const prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
const q = async (sql) => prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return tx.$queryRawUnsafe(sql); });
const stop = (m) => { console.error('STOP: ' + m); process.exitCode = 1; throw new Error(m); };
const log = (m) => console.log(m);

async function snapshot() {
  const tabs = (await q(`select tablename from pg_tables where schemaname='public' order by 1`)).map((r) => r.tablename);
  const counts = {}; for (const t of tabs.filter((t) => !NEW.includes(t))) counts[t] = Number((await q(`select count(*)::int c from "${t}"`))[0].c);
  const sums = Object.fromEntries(await Promise.all(Object.keys(counts).map(async (t) => [t, (await q(`select md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) h from "${t}" x`))[0].h])));
  const cols = (await q(`select table_name||'.'||column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,'') c from information_schema.columns where table_schema='public' and table_name <> all(ARRAY[${NEW.map((t) => `'${t}'`).join(',')}]) order by 1`)).map((r) => r.c);
  const cons = (await q(`select conrelid::regclass::text||'.'||conname||':'||pg_get_constraintdef(oid) c from pg_constraint where connamespace='public'::regnamespace and conrelid::regclass::text <> all(ARRAY[${NEW.map((t) => `'${t}','"${t}"'`).join(',')}]) order by 1`)).map((r) => r.c);
  const mig = (await q(`select migration_name from _prisma_migrations order by 1`)).map((r) => r.migration_name);
  return { tabs, counts, sums, schemaHash: crypto.createHash('sha256').update(JSON.stringify({ cols, cons })).digest('hex'), mig };
}
async function objectCounts() {
  const tabs = (await q(`select tablename from pg_tables where schemaname='public'`)).map((r) => r.tablename);
  const fns = (await q(`select proname from pg_proc where pronamespace='public'::regnamespace`)).map((r) => r.proname);
  const trg = (await q(`select tgname from pg_trigger where not tgisinternal`)).map((r) => r.tgname);
  return { tabs, fns, trg };
}
function runSql(file) {   // wrapper: BEGIN; <unchanged file>; COMMIT;  executed by prisma db execute with DATABASE_URL set for this child only
  const wrapper = path.join(os.tmpdir(), 'v2wrap_' + path.basename(path.dirname(file)) + '_' + path.basename(file));
  fs.writeFileSync(wrapper, 'BEGIN;\n' + read(file) + '\nCOMMIT;\n');
  try { return cp.execSync(`npx prisma db execute --file "${wrapper}" --schema prisma/schema.prisma`, { cwd: backend, env: { ...process.env, DATABASE_URL: testUrl }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  finally { fs.unlinkSync(wrapper); }
}

(async () => {
  log(`mode: ${rollback ? 'ROLLBACK' : 'APPLY'}; target database: ${dbOf(testUrl)} on ${new URL(testUrl).hostname}:${new URL(testUrl).port || 5432}`);
  // ---- pre-checks
  const who = (await q('select current_database() d'))[0].d; if (who !== 'minova_test') stop('connected database is ' + who);
  const others = Number((await q(`select count(*)::int c from pg_stat_activity where datname='minova_test' and pid <> pg_backend_pid()`))[0].c);
  log('other connections to minova_test: ' + others);
  const base = await snapshot(); const oc0 = await objectCounts();
  if (!rollback) {
    if (NEW.some((t) => oc0.tabs.includes(t))) stop('one of the new tables already exists');
    if (oc0.fns.some((f) => ['eqv_immutable_fn', 'append_only_fn', 'cer_official_attempt_fn', 'ceaq_published_only_fn', 'eqv_used_course_fn', 'toq_limit_fn', 'teaq_unverified_fn', 'eqv_used_testing_fn'].includes(f))) stop('a helper function already exists');
    if (!['User', 'Course', 'Topic'].every((t) => oc0.tabs.includes(t))) stop('parent tables missing');
  }
  log(`baseline: ${base.tabs.length} tables, ${Object.values(base.counts).reduce((a, b) => a + b, 0)} rows in ${Object.keys(base.counts).length} existing tables, migrations: ${base.mig.length}`);
  const order = rollback ? [...NAMES].reverse() : NAMES;
  for (const n of order) {
    const file = path.join(backend, 'prisma', 'proposed', 'v2', 'migrations', n, rollback ? 'rollback.sql' : 'migration.sql');
    log(`\n--- ${rollback ? 'rolling back' : 'applying'} ${n}`);
    try { runSql(file); } catch (e) { const post = await objectCounts(); log('prisma db execute failed: ' + String(e.stderr || e.message).slice(0, 400)); log('tables from this migration present after failure: ' + PER[n].filter((t) => post.tabs.includes(t)).length + ' (0 expected: the transaction rolls back)'); stop('statement failed in ' + n); }
    const now = await snapshot(), oc = await objectCounts();
    if (now.schemaHash !== base.schemaHash) stop('existing-table columns/constraints changed after ' + n);
    for (const t of Object.keys(base.counts)) if (now.counts[t] !== base.counts[t] || now.sums[t] !== base.sums[t]) stop('existing table data changed: ' + t);
    if (JSON.stringify(now.mig) !== JSON.stringify(base.mig)) stop('_prisma_migrations changed');
    if (!rollback) {
      for (const t of PER[n]) { if (!oc.tabs.includes(t)) stop('missing table ' + t); const c = Number((await q(`select count(*)::int c from "${t}"`))[0].c); if (c !== 0) stop(t + ' is not empty'); }
      const doneSoFar = NAMES.slice(0, NAMES.indexOf(n) + 1);
      const wantFns = doneSoFar.reduce((s, k) => s + EXPECT[k].fns, 0), wantTrg = doneSoFar.reduce((s, k) => s + EXPECT[k].trg, 0);
      if (oc.fns.length !== wantFns) stop(`function count ${oc.fns.length} != ${wantFns}`);
      if (oc.trg.length !== wantTrg) stop(`trigger count ${oc.trg.length} != ${wantTrg}`);
      log(`OK ${n}: ${PER[n].length} tables created and empty; functions ${oc.fns.length}, triggers ${oc.trg.length}; existing tables identical (${Object.keys(base.counts).length} tables, counts and checksums equal)`);
    } else {
      if (PER[n].some((t) => oc.tabs.includes(t))) stop('tables of ' + n + ' remain after rollback');
      log(`OK rollback ${n}: its tables are gone; existing tables identical`);
    }
  }
  const fin = await objectCounts();
  log(`\nFINAL: new tables present: ${NEW.filter((t) => fin.tabs.includes(t)).length}/17; functions ${fin.fns.length}; triggers ${fin.trg.length}; _prisma_migrations rows ${(await snapshot()).mig.length} (unchanged: ${JSON.stringify((await snapshot()).mig) === JSON.stringify(base.mig)})`);
})().catch((e) => { console.error(e.message); process.exitCode = process.exitCode || 1; }).finally(() => prisma.$disconnect());
