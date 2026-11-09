/**
 * Unit tests (no database, no network, nothing is backed up or restored): the safety rules of scripts/backupAndVerifyDev.ts,
 * plus a static scan of the script itself. These run BEFORE the script is ever pointed at a database.
 * Run: npx tsx tests/backupGuards.test.ts   (part of `npm test`)
 */
import * as G from '../scripts/lib/backupGuards';

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }
const throwsWith = (fn: () => void, re: RegExp) => { try { fn(); return false; } catch (e) { return re.test(String((e as Error).message)); } };

const ok = { dbName: 'studyguard', host: 'localhost', nodeEnv: 'development', explicitSource: 'studyguard' };
check(!throwsWith(() => G.assertSourceAllowed(ok), /./), 'the intended source (studyguard, local host, development, matching --source) is accepted');
check(throwsWith(() => G.assertSourceAllowed({ ...ok, explicitSource: undefined }), /pass --source/), 'without --source the script refuses to guess');
check(throwsWith(() => G.assertSourceAllowed({ ...ok, explicitSource: 'something_else' }), /does not match/), '--source that differs from .env is refused as ambiguous');
for (const bad of ['postgres', 'template0', 'template1', 'minova_test']) check(throwsWith(() => G.assertSourceAllowed({ ...ok, dbName: bad, explicitSource: bad }), /never a valid/), `"${bad}" is never a valid source`);
for (const bad of ['studyguard_prod', 'production_db', 'LIVE', 'myprod']) check(throwsWith(() => G.assertSourceAllowed({ ...ok, dbName: bad, explicitSource: bad }), /production/), `"${bad}" is refused as production-looking`);
check(throwsWith(() => G.assertSourceAllowed({ ...ok, dbName: 'unexpected_name', explicitSource: 'unexpected_name' }), /allowed source list/), 'an unexpected database name is refused (allow-list)');
check(throwsWith(() => G.assertSourceAllowed({ ...ok, dbName: 'minova_restore_check_20261106_052844', explicitSource: 'minova_restore_check_20261106_052844' }), /restore-check/), 'a restore-check database cannot be a source');
check(throwsWith(() => G.assertSourceAllowed({ ...ok, host: 'db.example.com' }), /not local/), 'a remote host is refused');
check(throwsWith(() => G.assertSourceAllowed({ ...ok, nodeEnv: 'production' }), /NODE_ENV is production/) && throwsWith(() => G.assertSourceAllowed({ ...ok, nodeEnv: 'Production' }), /production/), 'NODE_ENV=production is refused (any case)');
check(throwsWith(() => G.assertSourceAllowed({ ...ok, dbName: '', explicitSource: '' }), /empty/), 'an empty name is refused');
check(!throwsWith(() => G.assertSourceAllowed({ ...ok, nodeEnv: undefined }), /./), 'an unset NODE_ENV is fine (development machines often have none)');

// ambiguous environment
check(throwsWith(() => G.assertEnvUnambiguous('postgresql://x@h/other', 'postgresql://x@h/studyguard', []), /shell and differs/), 'a different DATABASE_URL in the shell is refused');
check(throwsWith(() => G.assertEnvUnambiguous(undefined, 'postgresql://x@h/studyguard', ['.env.production']), /other environment files/), 'a stray .env.production makes the target ambiguous');
check(throwsWith(() => G.assertEnvUnambiguous(undefined, undefined, []), /no DATABASE_URL/), 'no DATABASE_URL in .env is refused');
check(!throwsWith(() => G.assertEnvUnambiguous('postgresql://x@h/studyguard', 'postgresql://x@h/studyguard', []), /./), 'the same URL in shell and .env is fine');

// backup location and overwrite protection
check(G.backupDirFor('studyguard') === 'E:/trimester 12/fydp 2/db-backups/studyguard', 'backups go to their own folder named after the database');
check(throwsWith(() => G.backupDirFor('../etc'), /unsafe/) && throwsWith(() => G.backupDirFor('a b'), /unsafe/), 'a database name cannot escape the backup folder');
const stamp = G.stampFrom(new Date('2026-11-06T05:28:44.240Z'));
const name = G.backupFileName('studyguard', stamp, 'before-topic-exam');
check(name === 'studyguard__before-topic-exam__2026-11-06T05-28-44-240Z.dump', 'the file name says which database, why and when', name);
check(G.backupFileName('studyguard', stamp, '../../x').includes('..') === false && !G.backupFileName('studyguard', stamp, '../../x').includes('/'), 'a hostile label is stripped');
check(!throwsWith(() => G.assertInsideBackupRoot('E:/trimester 12/fydp 2/db-backups/studyguard/a.dump'), /./), 'a file inside the backup folder is accepted');
check(throwsWith(() => G.assertInsideBackupRoot('E:/somewhere/else/a.dump'), /outside/) && throwsWith(() => G.assertInsideBackupRoot('E:/trimester 12/fydp 2/db-backups/../x.dump'), /./), 'a path outside the backup folder (or with "..") is refused');
check(throwsWith(() => G.assertNoOverwrite(true, 'x.dump'), /never overwritten/) && !throwsWith(() => G.assertNoOverwrite(false, 'x.dump'), /./), 'an existing backup is never overwritten');

// restore-check database
const rn = G.restoreDbNameFor(new Date('2026-11-06T05:28:44Z'));
check(rn === 'minova_restore_check_20261106_052844', 'the restore-check database has a dated, clearly identified name', rn);
check(!throwsWith(() => G.assertRestoreTargetAllowed(rn, 'studyguard', ['studyguard', 'minova_test']), /./), 'a new restore-check name is accepted');
check(throwsWith(() => G.assertRestoreTargetAllowed(rn, 'studyguard', ['studyguard', rn]), /already exists/), 'an existing database is never reused as the restore target');
check(throwsWith(() => G.assertRestoreTargetAllowed('studyguard', 'studyguard', []), /not a valid/) && throwsWith(() => G.assertRestoreTargetAllowed('minova_test', 'studyguard', []), /not a valid/) && throwsWith(() => G.assertRestoreTargetAllowed('postgres', 'studyguard', []), /not a valid/), 'the restore target can never be the source, minova_test or postgres');

// rehearsal sql location
check(!throwsWith(() => G.assertRehearsalSql('prisma/proposed/20261107090000_topic_exam'), /./) && throwsWith(() => G.assertRehearsalSql('../../etc/passwd'), /--rehearse/) && throwsWith(() => G.assertRehearsalSql('scripts'), /--rehearse/), 'a rehearsal may only use a repository migration folder');

// comparison logic
const snap = { counts: { A: 3, B: 5 }, columns: ['A.id', 'B.id'], indexes: ['i1'], constraints: 4, migrations: ['m1'] };
check(G.compareSnapshots(snap, JSON.parse(JSON.stringify(snap))).ok, 'identical snapshots compare as identical');
check(!G.compareSnapshots(snap, { ...snap, counts: { A: 3, B: 4 } }).ok && G.compareSnapshots(snap, { ...snap, counts: { A: 3, B: 4 } }).differingTables.join() === 'B', 'a missing row is detected and the table is named');
check(!G.compareSnapshots(snap, { ...snap, columns: ['A.id'] }).ok && !G.compareSnapshots(snap, { ...snap, indexes: [] }).ok && !G.compareSnapshots(snap, { ...snap, constraints: 3 }).ok && !G.compareSnapshots(snap, { ...snap, migrations: [] }).ok && !G.compareSnapshots(snap, { ...snap, counts: { A: 3, B: 5, C: 0 } }).ok, 'column, index, constraint, migration-history and extra-table differences are all detected');

// content checksums: same row counts but different CONTENT must be detected
const withSums = { ...snap, checksums: { A: 'aaa', B: 'bbb' } };
check(G.compareSnapshots(withSums, JSON.parse(JSON.stringify(withSums))).ok && G.compareSnapshots(withSums, JSON.parse(JSON.stringify(withSums))).contentChecksumsCompared, 'identical content checksums compare as identical');
const changed = G.compareSnapshots(withSums, { ...withSums, checksums: { A: 'aaa', B: 'CHANGED' } });
check(!changed.ok && changed.contentIdentical === false && changed.differingTables.join() === 'B', 'a table whose row COUNT matches but whose content differs is detected and named');
check(G.compareSnapshots(snap, snap).contentChecksumsCompared === false && G.compareSnapshots(snap, snap).ok, 'snapshots without checksums (older callers) still compare on counts and schema');

// (the static scan of all backup scripts and the order-of-operations tests live in tests/backupCore.test.ts)

console.log(`\n${passed} passed, ${failed} failed (backup script safety rules)`);
process.exit(failed ? 1 : 0);
