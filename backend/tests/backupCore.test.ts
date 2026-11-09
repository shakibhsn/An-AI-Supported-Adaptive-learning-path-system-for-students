/**
 * Tests of the backup orchestration (scripts/lib/backupCore.ts) with FAKE operations: no database, no files, no pg_dump.
 * They prove the order of operations, that every refusal happens before anything is attempted, and the failure behaviour.
 * Run: npx tsx tests/backupCore.test.ts   (part of `npm test`)
 */
import fs from 'fs';
import path from 'path';
import { runBackupVerification, planBackup, Deps, Options } from '../scripts/lib/backupCore';
import type { Snapshot } from '../scripts/lib/backupGuards';

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }

const SNAP: Snapshot = { counts: { User: 10, Topic: 5 }, columns: ['User.id', 'Topic.id'], indexes: ['i1'], constraints: 4, migrations: ['m1'] };
const NOW = new Date('2026-11-06T06:30:15Z');
const RESTORE = 'minova_restore_check_20261106_063015';
const FILE = 'E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__backup__2026-11-06T06-30-15-000Z.dump';

function fakes(over: Partial<Deps> = {}, state: { existing?: string[]; files?: Set<string>; restored?: Snapshot; afterSource?: Snapshot; size?: number; toc?: number } = {}) {
  const calls: string[] = [];
  const files = state.files ?? new Set<string>();
  const written: Record<string, string> = {};
  const d: Deps = {
    fileExists: (p) => { calls.push('fileExists'); return files.has(p); },
    makeDir: () => { calls.push('makeDir'); },
    makeReadOnly: () => { calls.push('makeReadOnly'); },
    fileSize: () => { calls.push('fileSize'); return state.size ?? 549000; },
    sha256: () => { calls.push('sha256'); return 'abc123'; },
    writeNew: (p, c) => { calls.push('writeNew:' + path.posix.basename(p).replace(/^.*\.dump/, '.dump')); if (files.has(p)) throw new Error('exists'); files.add(p); written[p] = c; },
    readMigrationSql: () => { calls.push('readMigrationSql'); return 'CREATE TABLE "Exam" (id text);\nCREATE INDEX x ON "Exam"(id);\n'; },
    dumpSourceConsistently: async (db, file, hook) => { calls.push('dump:' + db); if (hook) await hook(); files.add(file); return { snapshot: SNAP }; },
    tocTableEntries: () => { calls.push('toc'); return state.toc ?? 19; },
    listDatabases: async () => { calls.push('listDatabases'); return state.existing ?? ['postgres', 'studyguard', 'minova_test']; },
    createDatabase: async (n) => { calls.push('create:' + n); },
    restoreInto: async (db) => { calls.push('restore:' + db); },
    currentDatabase: async (db) => { calls.push('current:' + db); return db; },
    snapshotOf: async (db) => { calls.push('snapshot:' + db); return db === 'studyguard' ? (state.afterSource ?? SNAP) : (state.restored ?? SNAP); },
    applyStatements: async (db, s) => { calls.push(`apply:${db}:${s.length}`); },
    ...over,
  };
  return { d, calls, written, files };
}
const base: Options = { dbName: 'studyguard', host: 'localhost', nodeEnv: 'development', explicitSource: 'studyguard', now: NOW };
const rejects = async (p: Promise<unknown>, re: RegExp) => { try { await p; return false; } catch (e) { return re.test(String((e as Error).message)); } };

(async () => {
  // ===== happy path: order of operations =====
  const h = fakes();
  const r = await runBackupVerification(base, h.d);
  check(r.allChecksPassed && r.source === 'studyguard' && r.restoreCheckDatabase === RESTORE && r.writesToSourceByThisScript === false, 'happy path: every check passes; the report names the source and the isolated restore-check database');
  check(r.backupFile === FILE, 'the backup goes to its own folder, named after the database', r.backupFile);
  const order = ['current:studyguard', 'makeDir', 'dump:studyguard', 'makeReadOnly', 'fileSize', 'toc', 'sha256', 'listDatabases', 'create:' + RESTORE, 'restore:' + RESTORE, 'current:' + RESTORE, 'snapshot:' + RESTORE, 'snapshot:studyguard'];
  const idx = order.map((c) => h.calls.indexOf(c));
  check(idx.every((i) => i >= 0) && idx.every((v, i) => i === 0 || v > idx[i - 1]), 'operations happen in the safe order: verify target -> consistent dump -> make read-only -> integrity -> new restore DB -> restore -> verify copy -> final source check', h.calls.join(' > '));
  check(h.calls.filter((c) => c.startsWith('create:')).length === 1 && h.calls.filter((c) => c.startsWith('restore:')).length === 1, 'exactly one database is created and one restore performed');
  check(!h.calls.some((c) => c.startsWith('apply:')), 'without --rehearse nothing is applied anywhere');
  check(h.calls.filter((c) => /^(create|restore|apply):/.test(c)).every((c) => c.includes(RESTORE)) && !h.calls.some((c) => /^(create|restore|apply):studyguard/.test(c)), 'every create / restore / apply targets the restore-check database, never the source');
  check(Object.keys(h.written).some((p) => p.endsWith('.sha256')) && Object.keys(h.written).some((p) => p.endsWith('.report.json')), 'a SHA-256 sidecar and a JSON report are written next to the backup');
  check(JSON.parse(h.written[FILE + '.report.json']).allChecksPassed === true, 'the report on disk says PASS');

  // ===== refusals happen before ANY operation =====
  for (const [label, o, re] of [
    ['a missing --source', { ...base, explicitSource: undefined }, /pass --source/],
    ['a --source that differs from .env', { ...base, explicitSource: 'x' }, /does not match/],
    ['minova_test', { ...base, dbName: 'minova_test', explicitSource: 'minova_test' }, /never a valid/],
    ['a production-looking name', { ...base, dbName: 'studyguard_prod', explicitSource: 'studyguard_prod' }, /production/],
    ['an unexpected database name', { ...base, dbName: 'mystery', explicitSource: 'mystery' }, /allowed source list/],
    ['a remote host', { ...base, host: 'db.example.com' }, /not local/],
    ['NODE_ENV=production', { ...base, nodeEnv: 'production' }, /production/],
    ['a rehearsal outside the migration folders', { ...base, rehearse: '../../etc' }, /--rehearse/],
  ] as [string, Options, RegExp][]) {
    const f = fakes();
    check(await rejects(runBackupVerification(o, f.d), re) && f.calls.length === 0, `${label}: refused with NO operation attempted`, f.calls.join(','));
  }

  // ===== overwrite protection =====
  for (const existing of [FILE, FILE + '.sha256', FILE + '.report.json']) {
    const f = fakes({}, { files: new Set([existing]) });
    check(await rejects(runBackupVerification(base, f.d), /never overwritten/) && !f.calls.some((c) => c.startsWith('dump:') || c.startsWith('create:')), `an existing ${existing.endsWith('.dump') ? 'backup' : existing.split('.').pop()} file stops the run before any dump or database is created`);
  }
  const twice = fakes();
  await runBackupVerification(base, twice.d);
  check(await rejects(runBackupVerification(base, twice.d), /never overwritten/), 'running again in the same second cannot overwrite the first backup');

  // ===== target verification =====
  const wrongDb = fakes({ currentDatabase: async () => 'something_else' });
  check(await rejects(runBackupVerification(base, wrongDb.d), /connected to "something_else"/) && !wrongDb.calls.some((c) => c.startsWith('dump:')), 'if the connection is not the intended database nothing is dumped');

  // ===== restore-check isolation =====
  const exists = fakes({}, { existing: ['postgres', 'studyguard', RESTORE] });
  check(await rejects(runBackupVerification(base, exists.d), /already exists/) && !exists.calls.some((c) => c.startsWith('create:') || c.startsWith('restore:')), 'an already-existing database is never reused as the restore target (the dump is kept, nothing is restored)');
  const wrongRestoreConn = fakes({ currentDatabase: async (db) => (db === RESTORE ? 'studyguard' : db) });
  check(await rejects(runBackupVerification(base, wrongRestoreConn.d), /expected the restore-check database/), 'if the restore connection somehow points at the source the run stops before reading or changing it');

  // ===== integrity and comparison failures =====
  const small = await runBackupVerification(base, fakes({}, { size: 10 }).d);
  check(!small.allChecksPassed && small.checks.backupNonEmpty === false, 'an empty or tiny dump fails the run');
  const notListable = await runBackupVerification(base, fakes({}, { toc: 0 }).d);
  check(!notListable.allChecksPassed && notListable.checks.backupListable === false, 'a dump pg_restore cannot list fails the run');
  const mismatch = await runBackupVerification(base, fakes({}, { restored: { ...SNAP, counts: { User: 9, Topic: 5 } } }).d);
  check(!mismatch.allChecksPassed && mismatch.restoreComparison.differingTables.join() === 'User', 'a restored copy that differs fails the run and names the table');
  const colDiff = await runBackupVerification(base, fakes({}, { restored: { ...SNAP, columns: ['User.id'] } }).d);
  check(!colDiff.allChecksPassed, 'a schema difference in the copy fails the run');

  // ===== live activity must not cause a false failure =====
  const live = await runBackupVerification(base, fakes({}, { afterSource: { ...SNAP, counts: { User: 12, Topic: 5 } } }).d);
  check(live.allChecksPassed && live.sourceChangedDuringRun === true && live.writesToSourceByThisScript === false, 'new student activity during the run is reported but does not fail it (counts and dump come from one snapshot)');
  let hookRan = false;
  const hooked = fakes();
  await runBackupVerification(base, hooked.d, () => undefined, async () => { hookRan = true; });
  check(hookRan, 'the consistent-snapshot step lets a concurrent write happen between the snapshot and the dump (used to prove the design)');

  // ===== rehearsal =====
  const reh = fakes();
  const rr = await runBackupVerification({ ...base, rehearse: 'prisma/proposed/20261107090000_topic_exam' }, reh.d);
  check(rr.allChecksPassed && !!rr.rehearsal && rr.rehearsal.statements === 2, 'a rehearsal applies the migration statements');
  check(reh.calls.filter((c) => c.startsWith('apply:')).every((c) => c.startsWith('apply:' + RESTORE)) && reh.calls.some((c) => c.startsWith('apply:')), 'and only to the restore-check database');

  // ===== failures inside the run =====
  const restoreFails = fakes({ restoreInto: async () => { throw new Error('pg_restore failed'); } });
  check(await rejects(runBackupVerification(base, restoreFails.d), /pg_restore failed/) && !Object.keys(restoreFails.written).some((p) => p.endsWith('.report.json')) && restoreFails.files.has(FILE), 'if the restore fails the error stops the run, no PASS report is written, and the backup file is kept');
  const dumpFails = fakes({ dumpSourceConsistently: async () => { throw new Error('pg_dump failed'); } });
  check(await rejects(runBackupVerification(base, dumpFails.d), /pg_dump failed/) && !dumpFails.calls.some((c) => c.startsWith('create:')), 'if the dump fails no restore database is created');

  // ===== preflight: the validated plan, with no operations at all =====
  const plan = planBackup(base);
  check(plan.validatedSource === 'studyguard' && plan.backupDirectory === 'E:/trimester 12/fydp 2/db-backups/studyguard' && plan.backupFileIfStartedNow === FILE && plan.restoreCheckDatabaseIfStartedNow === RESTORE && /none/.test(plan.operationsPerformedByPreflight), 'preflight names the validated source, the backup folder and file, and the restore-check database, and performs no operation');
  check(plan.sidecarsIfStartedNow.length === 2 && plan.sidecarsIfStartedNow.every((p) => p.startsWith(FILE)), 'preflight lists the sidecar files that would be created');
  for (const o of [{ ...base, explicitSource: undefined }, { ...base, dbName: 'minova_test', explicitSource: 'minova_test' }, { ...base, nodeEnv: 'production' }, { ...base, host: 'db.example.com' }, { ...base, rehearse: '../../etc' }] as Options[]) {
    let threw = false; try { planBackup(o); } catch { threw = true; }
    check(threw, `preflight refuses the same unsafe inputs as the real run (${o.dbName}/${o.nodeEnv}/${o.host}/${o.explicitSource}/${o.rehearse})`);
  }

  // ===== static scan of the whole script set =====
  const here = path.join(__dirname, '../scripts');
  const sources = ['backupAndVerifyDev.ts', 'lib/backupCore.ts', 'lib/backupDeps.ts', 'lib/backupGuards.ts'].map((f) => fs.readFileSync(path.join(here, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));
  const code = sources.join('\n');
  for (const w of ['DROP ', 'TRUNCATE', 'DELETE FROM', 'ALTER ', 'UPDATE ', 'INSERT ']) check(!code.includes(w), `no "${w.trim()}" statement anywhere in the backup scripts`);
  check((code.match(/CREATE DATABASE/g) || []).length === 1, 'the only DDL is a single CREATE DATABASE (in backupDeps.createDatabase)');
  check(/REPEATABLE READ, READ ONLY/.test(sources[2]) && /pg_export_snapshot/.test(sources[2]) && /--snapshot=/.test(sources[2]), 'the source is read in a READ ONLY, REPEATABLE READ transaction and pg_dump uses its exported snapshot');
  check(!/rmSync|unlinkSync|rmdirSync|renameSync|copyFileSync/.test(code), 'no file is ever deleted, renamed or copied over');
  check(!/interface Deps[\s\S]*?(drop|delete|truncate|rename)\w*\(/i.test(sources[1]), 'the Deps interface offers no operation that drops, deletes, truncates or renames');

  console.log(`\n${passed} passed, ${failed} failed (backup orchestration with fake operations)`);
  process.exit(failed ? 1 : 0);
})();
