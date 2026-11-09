/**
 * Applies the PROPOSED v2 migrations (M4a, M4b, M5) to the REAL development database `studyguard`. *** NOT APPROVED TO RUN WITH --apply. ***
 *   node scripts/applyV2ToStudyguard.cjs --backup=<dump path>                                          # DRY RUN (default): read-only pre-checks, changes nothing
 *   node scripts/applyV2ToStudyguard.cjs --backup=<dump path> --apply --approved-for-db=studyguard    # only after the owner's explicit approval
 * Guards: connected database must be studyguard; --apply needs --approved-for-db=studyguard; --backup must be a verified dump of studyguard
 * (file + .sha256 sidecar + report.json with allChecksPassed=true) made within the last 2 hours; history must be exactly 9 rows; none of the 17 tables or 8
 * helper functions may exist; existing tables must be identical (counts + checksums) after every migration; stops at the first surprise.
 * One migration per transaction. Never rolls back automatically, never registers migrations (a separate step), never prints credentials.
 */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto');
const backend = path.join(__dirname, '..');
const { PrismaClient } = require(path.join(backend, 'node_modules', '@prisma', 'client'));
const NAMES = ['20261110090000_question_bank', '20261111090000_course_exam', '20261112090000_testing'];
const NEW = ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog', 'CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent', 'TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'];
const PER = { [NAMES[0]]: NEW.slice(0, 5), [NAMES[1]]: NEW.slice(5, 12), [NAMES[2]]: NEW.slice(12) };
const EXPECT = { [NAMES[0]]: { fns: 2, trg: 4 }, [NAMES[1]]: { fns: 3, trg: 4 }, [NAMES[2]]: { fns: 3, trg: 3 } };   // from the safety pack inventory
if (process.argv.includes('--rollback')) { console.error('ABORT: rollback is a separate, manual procedure (see FINAL_MIGRATION_EXECUTION_PLAN_V2.md)'); process.exit(2); }
const APPLY = process.argv.includes('--apply');
const rollback = false;
const target = 'studyguard';
const arg = (n) => (process.argv.find((a) => a.startsWith('--' + n + '=')) || '').slice(n.length + 3);
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const dotenv = (f) => Object.fromEntries(read(f).split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '').trim()]));
const dbOf = (u) => new URL(u).pathname.slice(1);

const devUrl = dotenv(path.join(backend, '.env')).DATABASE_URL;
if (dbOf(devUrl) !== 'studyguard') { console.error('ABORT: backend/.env does not name studyguard'); process.exit(2); }
if (APPLY && arg('approved-for-db') !== 'studyguard') { console.error('ABORT: --apply needs --approved-for-db=studyguard (the owner\'s explicit approval)'); process.exit(2); }
{ // verified, fresh backup of studyguard
  const dump = arg('backup'); const fail = (m) => { console.error('ABORT: backup check failed: ' + m); process.exit(2); };
  if (!dump || !fs.existsSync(dump) || !/studyguard__.*\.dump$/.test(path.basename(dump))) fail('--backup must be an existing studyguard dump');
  if (Date.now() - fs.statSync(dump).mtimeMs > 2 * 3600e3) fail('the dump is older than 2 hours; take a fresh verified backup');
  if (!fs.existsSync(dump + '.sha256') || !fs.existsSync(dump + '.report.json')) fail('sidecar files missing');
  const rep = JSON.parse(fs.readFileSync(dump + '.report.json', 'utf8')); if (rep.allChecksPassed !== true || rep.source !== 'studyguard') fail('the backup report does not show allChecksPassed for studyguard');
}
const u = new URL(devUrl); u.pathname = '/' + target; const testUrl = u.toString();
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
  log(`mode: ${APPLY ? 'APPLY' : 'DRY RUN'}; target database: ${dbOf(testUrl)} on ${new URL(testUrl).hostname}:${new URL(testUrl).port || 5432}`);
  // ---- pre-checks
  const who = (await q('select current_database() d'))[0].d; if (who !== target) stop('connected database is ' + who);
  const others = Number((await q(`select count(*)::int c from pg_stat_activity where datname='${target}' and pid <> pg_backend_pid()`))[0].c);
  log('other connections to minova_test: ' + others);
  const base = await snapshot(); const oc0 = await objectCounts(); const FN0 = oc0.fns.length, TR0 = oc0.trg.length; if (base.mig.length !== 9) stop('expected 9 migration-history rows, found ' + base.mig.length); log('pre-existing functions: ' + FN0 + ', triggers: ' + TR0);
  if (!rollback) {
    if (NEW.some((t) => oc0.tabs.includes(t))) stop('one of the new tables already exists');
    if (oc0.fns.some((f) => ['eqv_immutable_fn', 'append_only_fn', 'cer_official_attempt_fn', 'ceaq_published_only_fn', 'eqv_used_course_fn', 'toq_limit_fn', 'teaq_unverified_fn', 'eqv_used_testing_fn'].includes(f))) stop('a helper function already exists');
    if (!['User', 'Course', 'Topic'].every((t) => oc0.tabs.includes(t))) stop('parent tables missing');
  }
  if (!APPLY) { log('\nDRY RUN: pre-checks passed; nothing was changed. Re-run with --apply --approved-for-db=studyguard after approval.'); return; }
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
      if (oc.fns.length - FN0 !== wantFns) stop(`function delta ${oc.fns.length - FN0} != ${wantFns}`);
      if (oc.trg.length - TR0 !== wantTrg) stop(`trigger delta ${oc.trg.length - TR0} != ${wantTrg}`);
      log(`OK ${n}: ${PER[n].length} tables created and empty; functions +${oc.fns.length - FN0}, triggers +${oc.trg.length - TR0}; existing tables identical (${Object.keys(base.counts).length} tables, counts and checksums equal)`);
    } else {
      if (PER[n].some((t) => oc.tabs.includes(t))) stop('tables of ' + n + ' remain after rollback');
      log(`OK rollback ${n}: its tables are gone; existing tables identical`);
    }
  }
  const fin = await objectCounts();
  log(`\nFINAL: new tables present: ${NEW.filter((t) => fin.tabs.includes(t)).length}/17; functions ${fin.fns.length}; triggers ${fin.trg.length}; _prisma_migrations rows ${(await snapshot()).mig.length} (unchanged: ${JSON.stringify((await snapshot()).mig) === JSON.stringify(base.mig)})`);
  // Prisma drift check: database vs the v2 schema proposal
  try {
    const out = cp.execSync('npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/proposed/v2/schema.v2.prisma --script', { cwd: backend, env: { ...process.env, DATABASE_URL: testUrl }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    log('\nDRIFT CHECK output (empty/"empty migration" = database matches the proposal):\n' + out.trim().slice(0, 1500));
  } catch (e) { log('\nDRIFT CHECK command failed: ' + String(e.stderr || e.message).slice(0, 500)); }
})().catch((e) => { console.error(e.message); process.exitCode = process.exitCode || 1; }).finally(() => prisma.$disconnect());
