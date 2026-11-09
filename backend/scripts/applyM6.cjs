/**
 * Applies (or rolls back) migration M6 (20261114090000_testing_topic_final: TOPIC_FINAL testing grants; constraint-only) to ONE named database.
 *   node scripts/applyM6.cjs --target=<db>                                   # DRY RUN: read-only pre-checks only
 *   node scripts/applyM6.cjs --target=<db> --apply [--rollback] [--register] # restore-check copies and minova_test
 *   node scripts/applyM6.cjs --target=studyguard --apply --register --approved-for-db=studyguard --backup=<verified studyguard dump, < 2 h old>
 * Guards: target must be studyguard, minova_test or minova_restore_check_<date>_<time>, and the connected database must report that name.
 * Pre-state must be EXACTLY the expected constraint definitions (old ones to apply, new ones to roll back); otherwise it stops and changes nothing.
 * Rollback refuses while any TOPIC_FINAL row exists. One transaction; TestingOverride row count and every other table's row count must be unchanged.
 * --register records (or, with --rollback, removes) the _prisma_migrations row with Prisma's checksum (sha256 of migration.sql). Never prints credentials.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const backend = path.join(__dirname, '..');
const { PrismaClient } = require(path.join(backend, 'node_modules', '@prisma', 'client'));
const NAME = '20261114090000_testing_topic_final';
const arg = (n) => (process.argv.find((a) => a.startsWith('--' + n + '=')) || '').slice(n.length + 3);
const has = (f) => process.argv.includes('--' + f);
const target = arg('target'), APPLY = has('apply'), ROLLBACK = has('rollback'), REGISTER = has('register');
const die = (m) => { console.error('ABORT: ' + m); process.exit(2); };
if (!(target === 'studyguard' || target === 'minova_test' || /^minova_restore_check_\d{8}_\d{6}$/.test(target))) die('--target must be studyguard, minova_test or a minova_restore_check_<date>_<time> database');
if (target === 'studyguard' && APPLY) {
  if (arg('approved-for-db') !== 'studyguard') die('--apply on studyguard needs --approved-for-db=studyguard');
  if (ROLLBACK) die('rollback on studyguard is a separate decision; run it only when the owner asks');
  const dump = arg('backup');
  if (!dump || !fs.existsSync(dump) || !/studyguard__.*\.dump$/.test(path.basename(dump))) die('--backup must be an existing studyguard dump');
  if (Date.now() - fs.statSync(dump).mtimeMs > 2 * 3600e3) die('the dump is older than 2 hours; take a fresh verified backup');
  if (!fs.existsSync(dump + '.sha256') || !fs.existsSync(dump + '.report.json')) die('backup sidecar files missing');
  const rep = JSON.parse(fs.readFileSync(dump + '.report.json', 'utf8'));
  if (rep.allChecksPassed !== true || rep.source !== 'studyguard') die('the backup report does not show allChecksPassed for studyguard');
  const sha = crypto.createHash('sha256').update(fs.readFileSync(dump)).digest('hex');
  if (!fs.readFileSync(dump + '.sha256', 'utf8').startsWith(sha)) die('the backup file does not match its checksum');
}
const line = fs.readFileSync(path.join(backend, '.env'), 'utf8').split(/\r?\n/).find((l) => /^DATABASE_URL=/.test(l));
const u = new URL(line.slice(13).replace(/^["']|["']$/g, '').trim()); u.pathname = '/' + target;
const prisma = new PrismaClient({ datasources: { db: { url: u.toString() } } });
const migFile = path.join(backend, 'prisma', 'migrations', NAME, 'migration.sql');
const sqlFile = ROLLBACK ? path.join(backend, 'prisma', 'proposed', 'v2', 'm6_rollback.sql') : migFile;
const statements = fs.readFileSync(sqlFile, 'utf8').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n').split(';').map((s) => s.trim()).filter(Boolean);
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const OLD = {
  TO_scope_chk: `CHECK (("scopeType" = ANY (ARRAY['COURSE_EXAM'::text, 'TOPIC_ASSESSMENT'::text])))`,
  TO_scope_fields_chk: `CHECK (((("scopeType" = 'TOPIC_ASSESSMENT'::text) AND ("topicId" IS NOT NULL) AND (difficulty IS NOT NULL) AND (difficulty = ANY (ARRAY['EASY'::text, 'MEDIUM'::text, 'HARD'::text]))) OR (("scopeType" = 'COURSE_EXAM'::text) AND ("topicId" IS NULL) AND (difficulty IS NULL))))`,
};
const NEW = {
  TO_scope_chk: `CHECK (("scopeType" = ANY (ARRAY['COURSE_EXAM'::text, 'TOPIC_ASSESSMENT'::text, 'TOPIC_FINAL'::text])))`,
  TO_scope_fields_chk: `CHECK (((("scopeType" = 'TOPIC_ASSESSMENT'::text) AND ("topicId" IS NOT NULL) AND (difficulty IS NOT NULL) AND (difficulty = ANY (ARRAY['EASY'::text, 'MEDIUM'::text, 'HARD'::text]))) OR (("scopeType" = 'COURSE_EXAM'::text) AND ("topicId" IS NULL) AND (difficulty IS NULL)) OR (("scopeType" = 'TOPIC_FINAL'::text) AND ("topicId" IS NOT NULL) AND (difficulty IS NULL))))`,
};
async function state(tx) {
  const defs = Object.fromEntries((await tx.$queryRawUnsafe(`select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid='"TestingOverride"'::regclass and conname in ('TO_scope_chk','TO_scope_fields_chk')`)).map((r) => [r.conname, norm(r.def)]));
  const counts = await tx.$queryRawUnsafe(`select relname t, (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || quote_ident(relname), false, true, '')))[1]::text::int n from pg_class where relkind='r' and relnamespace='public'::regnamespace order by relname`);
  const reg = (await tx.$queryRawUnsafe(`select count(*)::int n from "_prisma_migrations" where migration_name=$1`, NAME))[0].n;
  const topicFinal = (await tx.$queryRawUnsafe(`select count(*)::int n from "TestingOverride" where "scopeType"='TOPIC_FINAL'`))[0].n;
  return { defs, counts: Object.fromEntries(counts.map((r) => [r.t, r.n])), reg, topicFinal };
}
const same = (a, b) => Object.keys(b).every((k) => a[k] === norm(b[k]));
(async () => {
  const db = (await prisma.$queryRawUnsafe('select current_database() d'))[0].d;
  if (db !== target) die('connected to ' + db + ', expected ' + target);
  const before = await prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return state(tx); });
  const expectBefore = ROLLBACK ? NEW : OLD;
  console.log(JSON.stringify({ target, mode: APPLY ? (ROLLBACK ? 'ROLLBACK' : 'APPLY') : 'DRY RUN', statements: statements.length, preStateAsExpected: same(before.defs, expectBefore), alreadyNew: same(before.defs, NEW), registered: before.reg, topicFinalRows: before.topicFinal, testingOverrideRows: before.counts.TestingOverride }, null, 1));
  if (!same(before.defs, expectBefore)) die('the current constraint definitions are not the expected ' + (ROLLBACK ? 'M6' : 'pre-M6') + ' definitions; nothing changed');
  if (ROLLBACK && before.topicFinal > 0) die(before.topicFinal + ' TOPIC_FINAL grant(s) exist; rollback refused');
  if (!APPLY) { console.log('DRY RUN OK: nothing was changed.'); await prisma.$disconnect(); return; }
  const checksum = crypto.createHash('sha256').update(fs.readFileSync(migFile)).digest('hex');
  await prisma.$transaction(async (tx) => {
    for (const s of statements) await tx.$executeRawUnsafe(s);
    const after = await state(tx);
    if (!same(after.defs, ROLLBACK ? OLD : NEW)) throw new Error('post-check: constraint definitions are not as expected');
    for (const [t, n] of Object.entries(before.counts)) if (t !== '_prisma_migrations' && after.counts[t] !== n) throw new Error('post-check: row count changed in ' + t);
    if (REGISTER && !ROLLBACK && before.reg === 0) await tx.$executeRawUnsafe(`INSERT INTO "_prisma_migrations"(id,checksum,finished_at,migration_name,logs,rolled_back_at,started_at,applied_steps_count) VALUES (gen_random_uuid()::text,$1,now(),$2,NULL,NULL,now(),1)`, checksum, NAME);
    if (REGISTER && ROLLBACK) await tx.$executeRawUnsafe(`DELETE FROM "_prisma_migrations" WHERE migration_name=$1`, NAME);
  }, { timeout: 60000 });
  const fin = await prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return state(tx); });
  console.log(JSON.stringify({ result: 'OK', constraintsNow: same(fin.defs, NEW) ? 'M6 (TOPIC_FINAL allowed)' : same(fin.defs, OLD) ? 'pre-M6' : 'UNEXPECTED', registered: fin.reg, testingOverrideRows: fin.counts.TestingOverride, rowCountsUnchanged: Object.entries(before.counts).every(([t, n]) => t === '_prisma_migrations' || fin.counts[t] === n), checksum: REGISTER && !ROLLBACK ? checksum : undefined }, null, 1));
  await prisma.$disconnect();
})().catch(async (e) => { console.error('STOPPED (transaction rolled back, nothing changed): ' + String(e.message).slice(0, 300)); await prisma.$disconnect(); process.exit(1); });
