/**
 * The orchestration of a verified backup, written against an injected set of operations (Deps) so that EVERY safety rule and
 * the exact order of operations can be unit-tested with fakes - no database, no files (tests/backupCore.test.ts).
 * The real operations live in backupDeps.ts; the command line is backupAndVerifyDev.ts.
 *
 * The Deps interface deliberately has NO operation that drops, deletes, truncates, renames or writes to the source database.
 * The only things that can be created are: a backup file (never overwriting), its sidecars, and ONE new restore-check database.
 */
import path from 'path';
import {
  BACKUP_ROOT, assertSourceAllowed, backupDirFor, stampFrom, backupFileName, assertInsideBackupRoot, assertNoOverwrite,
  restoreDbNameFor, assertRestoreTargetAllowed, assertRehearsalSql, compareSnapshots, Snapshot, Comparison,
} from './backupGuards';

export interface Deps {
  fileExists(p: string): boolean;
  makeDir(p: string): void;
  makeReadOnly(p: string): void;
  fileSize(p: string): number;
  sha256(p: string): string;
  /** Creates a file and FAILS if it already exists. */
  writeNew(p: string, content: string): void;
  readMigrationSql(dirFromRepoRoot: string): string;
  /** Opens ONE read-only, repeatable-read transaction on the source, exports its snapshot, reads the counts/schema in it, then
   *  runs pg_dump against that very snapshot. The returned snapshot therefore describes exactly what the dump contains. */
  dumpSourceConsistently(sourceDb: string, file: string, afterSnapshotExported?: () => Promise<void>): Promise<{ snapshot: Snapshot }>;
  tocTableEntries(file: string): number;
  listDatabases(): Promise<string[]>;
  createDatabase(name: string): Promise<void>;
  restoreInto(db: string, file: string): Promise<void>;
  currentDatabase(db: string): Promise<string>;
  snapshotOf(db: string): Promise<Snapshot>;
  applyStatements(db: string, statements: string[]): Promise<void>;
}

export interface Options {
  dbName: string;
  host: string;
  nodeEnv: string | undefined;
  explicitSource: string | undefined;
  now: Date;
  allowList?: readonly string[];
  backupRoot?: string;
  label?: string;
  rehearse?: string;
}

export interface Report {
  startedAt: string; finishedAt: string; source: string; host: string; backupFile: string; sizeBytes: number; tocTableDataEntries: number; sha256: string;
  restoreCheckDatabase: string; restoreComparison: Comparison; rehearsal?: { migration: string; statements: number; newTables: string[] };
  sourceChangedDuringRun: boolean; writesToSourceByThisScript: false; checks: Record<string, boolean>; allChecksPassed: boolean;
}

/**
 * PREFLIGHT: runs every refusal check and computes exactly where things would go, WITHOUT any operation: no database
 * connection, no file access. Used to show the validated target before the owner authorises a run.
 */
export function planBackup(o: Options) {
  assertSourceAllowed({ dbName: o.dbName, host: o.host, nodeEnv: o.nodeEnv, explicitSource: o.explicitSource, allowList: o.allowList });
  if (o.rehearse) assertRehearsalSql(o.rehearse);
  const root = o.backupRoot ?? BACKUP_ROOT;
  const dir = backupDirFor(o.dbName, root);
  const file = path.posix.join(dir, backupFileName(o.dbName, stampFrom(o.now), o.label));
  assertInsideBackupRoot(file, root);
  return {
    validatedSource: o.dbName, host: o.host, backupDirectory: dir, backupFileIfStartedNow: file,
    sidecarsIfStartedNow: [file + '.sha256', file + '.report.json'],
    restoreCheckDatabaseNamePattern: 'minova_restore_check_<YYYYMMDD>_<HHMMSS> (must not exist; created new)',
    restoreCheckDatabaseIfStartedNow: restoreDbNameFor(o.now),
    rehearsal: o.rehearse ?? null,
    operationsPerformedByPreflight: 'none (no database connection, no file read or written)',
  };
}

const statementsOf = (sql: string) => sql.split(/;\s*(?:\r?\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

export async function runBackupVerification(o: Options, d: Deps, log: (s: string) => void = () => undefined, hook?: () => Promise<void>): Promise<Report> {
  // 1. every refusal happens BEFORE any operation is attempted
  assertSourceAllowed({ dbName: o.dbName, host: o.host, nodeEnv: o.nodeEnv, explicitSource: o.explicitSource, allowList: o.allowList });
  if (o.rehearse) assertRehearsalSql(o.rehearse);
  const root = o.backupRoot ?? BACKUP_ROOT;
  const dir = backupDirFor(o.dbName, root);
  const file = path.posix.join(dir, backupFileName(o.dbName, stampFrom(o.now), o.label));
  assertInsideBackupRoot(file, root);
  assertNoOverwrite(d.fileExists(file) || d.fileExists(file + '.sha256') || d.fileExists(file + '.report.json'), file);

  log(`TARGET  source database: ${o.dbName} on ${o.host} (READ-ONLY)   backup file: ${file}`);
  const checks: Record<string, boolean> = {};
  const startedAt = o.now.toISOString();

  // 2. the connection really is the database we think it is
  const actual = await d.currentDatabase(o.dbName);
  if (actual !== o.dbName) throw new Error(`REFUSING: connected to "${actual}", expected "${o.dbName}".`);
  checks.targetVerified = true;

  // 3. consistent backup: counts and dump come from the same snapshot
  d.makeDir(dir);
  const { snapshot: sourceSnapshot } = await d.dumpSourceConsistently(o.dbName, file, hook);
  d.makeReadOnly(file);

  // 4. integrity
  const sizeBytes = d.fileSize(file);
  const toc = d.tocTableEntries(file);
  const sha = d.sha256(file);
  d.writeNew(file + '.sha256', `${sha}  ${path.posix.basename(file)}\n`);
  checks.backupNonEmpty = sizeBytes > 1000;
  checks.backupListable = toc > 0;

  // 5. isolated restore-check database: must be new, must look like one, must not be the source
  const restoreDb = restoreDbNameFor(o.now);
  assertRestoreTargetAllowed(restoreDb, o.dbName, await d.listDatabases());
  await d.createDatabase(restoreDb);
  await d.restoreInto(restoreDb, file);
  const inRestore = await d.currentDatabase(restoreDb);
  if (inRestore !== restoreDb || inRestore === o.dbName) throw new Error(`REFUSING: expected the restore-check database "${restoreDb}", connected to "${inRestore}".`);
  const restored = await d.snapshotOf(restoreDb);
  const restoreComparison = compareSnapshots(sourceSnapshot, restored);
  checks.restoreMatchesSource = restoreComparison.ok;

  // 6. optional: rehearse a repository migration on the COPY only
  let rehearsal: Report['rehearsal'];
  if (o.rehearse) {
    const stmts = statementsOf(d.readMigrationSql(o.rehearse));
    await d.applyStatements(restoreDb, stmts); // the target is the variable restoreDb - it can never be the source
    const after = await d.snapshotOf(restoreDb);
    checks.rehearsalKeepsExistingRows = Object.keys(sourceSnapshot.counts).every((t) => sourceSnapshot.counts[t] === after.counts[t]);
    checks.rehearsalKeepsExistingColumns = sourceSnapshot.columns.every((c) => after.columns.includes(c));
    rehearsal = { migration: o.rehearse, statements: stmts.length, newTables: Object.keys(after.counts).filter((t) => !(t in sourceSnapshot.counts)) };
  }

  // 7. informational: did anybody else write to the source while we worked? (live student activity can; this script cannot)
  const nowSource = await d.snapshotOf(o.dbName);
  const sourceChangedDuringRun = JSON.stringify(nowSource.counts) !== JSON.stringify(sourceSnapshot.counts);

  const report: Report = {
    startedAt, finishedAt: new Date().toISOString(), source: o.dbName, host: o.host, backupFile: file, sizeBytes, tocTableDataEntries: toc, sha256: sha,
    restoreCheckDatabase: restoreDb, restoreComparison, ...(rehearsal ? { rehearsal } : {}), sourceChangedDuringRun, writesToSourceByThisScript: false,
    checks, allChecksPassed: Object.values(checks).every(Boolean),
  };
  d.writeNew(file + '.report.json', JSON.stringify(report, null, 2));
  return report;
}
