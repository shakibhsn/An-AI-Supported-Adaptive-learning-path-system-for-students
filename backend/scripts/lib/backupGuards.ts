/**
 * Safety decisions for scripts/backupAndVerifyDev.ts, as PURE functions (no database, no file writes) so every rule is
 * unit-tested (tests/backupGuards.test.ts) before the script is ever pointed at a database.
 * Every function throws an Error with a plain reason; callers never "try anyway".
 */
import path from 'path';

/** All backups live under this root, in one sub-folder per source database (so the folder name says what is inside). */
export const BACKUP_ROOT = 'E:/trimester 12/fydp 2/db-backups';
/** The only databases this script may back up. Extend deliberately, in code review, never from the command line. */
export const ALLOWED_SOURCES: readonly string[] = ['studyguard'];
export const LOCAL_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '::1', '[::1]'];
/** Names that are never a valid source or restore target. */
const NEVER = new Set(['postgres', 'template0', 'template1', 'minova_test']);
export const RESTORE_DB_PATTERN = /^minova_restore_check_\d{8}_\d{6}$/;

export interface SourceCheckInput {
  dbName: string;
  host: string;
  nodeEnv: string | undefined;
  explicitSource: string | undefined; // --source=<name> typed by the operator
  allowList?: readonly string[];
}

export function assertSourceAllowed(i: SourceCheckInput): void {
  const allow = i.allowList ?? ALLOWED_SOURCES;
  if (!i.dbName) throw new Error('REFUSING: the source database name is empty or could not be read.');
  if (!i.explicitSource) throw new Error('REFUSING: pass --source=<database name>. The script never guesses its target.');
  if (i.explicitSource !== i.dbName) throw new Error(`REFUSING: --source=${i.explicitSource} does not match the database in .env ("${i.dbName}"). The target is ambiguous.`);
  if (NEVER.has(i.dbName)) throw new Error(`REFUSING: "${i.dbName}" is never a valid backup source.`);
  if (RESTORE_DB_PATTERN.test(i.dbName) || /^minova_restore_check/.test(i.dbName)) throw new Error('REFUSING: a restore-check database cannot be a backup source.');
  if (/prod|live/i.test(i.dbName)) throw new Error(`REFUSING: "${i.dbName}" looks like a production database.`);
  if (!allow.includes(i.dbName)) throw new Error(`REFUSING: "${i.dbName}" is not in the allowed source list (${allow.join(', ')}).`);
  if (!LOCAL_HOSTS.includes(i.host)) throw new Error(`REFUSING: host "${i.host}" is not local. Remote databases are never backed up by this script.`);
  if (String(i.nodeEnv || '').toLowerCase() === 'production') throw new Error('REFUSING: NODE_ENV is production.');
}

/** The shell must not silently override .env: a different DATABASE_URL in the environment makes the target ambiguous. */
export function assertEnvUnambiguous(shellUrl: string | undefined, envFileUrl: string | undefined, extraEnvFiles: string[]): void {
  if (!envFileUrl) throw new Error('REFUSING: backend/.env has no DATABASE_URL.');
  if (shellUrl && shellUrl !== envFileUrl) throw new Error('REFUSING: DATABASE_URL is also set in the shell and differs from backend/.env. Unset it so the target is unambiguous.');
  if (extraEnvFiles.length) throw new Error(`REFUSING: other environment files exist (${extraEnvFiles.join(', ')}). Remove or review them so it is clear which database is meant.`);
}

export function backupDirFor(dbName: string, root = BACKUP_ROOT): string {
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('REFUSING: unsafe database name for a folder.');
  return path.posix.join(root, dbName);
}

export function stampFrom(d: Date): string { return d.toISOString().replace(/[:.]/g, '-'); }

export function backupFileName(dbName: string, stamp: string, label?: string): string {
  const l = (label || 'backup').replace(/[^A-Za-z0-9_-]/g, '');
  if (!l) throw new Error('REFUSING: the label has no safe characters.');
  return `${dbName}__${l}__${stamp}.dump`;
}

/** The final path must stay inside the backup root (no "..", no other drive/folder). */
export function assertInsideBackupRoot(file: string, root = BACKUP_ROOT): void {
  const r = path.posix.resolve(root.replace(/\\/g, '/')), f = path.posix.resolve(file.replace(/\\/g, '/'));
  if (!(f === r || f.startsWith(r + '/'))) throw new Error(`REFUSING: "${file}" is outside the backup folder.`);
  if (file.includes('..')) throw new Error('REFUSING: path traversal in the backup path.');
}

export function assertNoOverwrite(alreadyExists: boolean, file: string): void {
  if (alreadyExists) throw new Error(`REFUSING: "${file}" already exists. Existing backups are never overwritten.`);
}

export function restoreDbNameFor(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const name = `minova_restore_check_${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  if (!RESTORE_DB_PATTERN.test(name)) throw new Error('internal error: generated an invalid restore-check name');
  return name;
}

export function assertRestoreTargetAllowed(name: string, source: string, existingDatabases: readonly string[]): void {
  if (!RESTORE_DB_PATTERN.test(name)) throw new Error(`REFUSING: "${name}" is not a valid isolated restore-check database name.`);
  if (name === source) throw new Error('REFUSING: the restore target is the source database.');
  if (existingDatabases.includes(name)) throw new Error(`REFUSING: a database named "${name}" already exists; the restore target must be new.`);
}

/** A rehearsal may only apply SQL that lives in the repository's migration folders. */
export function assertRehearsalSql(dirFromRepoRoot: string): void {
  const n = dirFromRepoRoot.replace(/\\/g, '/');
  if (!/^prisma\/(proposed|migrations)\/[A-Za-z0-9_]+$/.test(n)) throw new Error('REFUSING: --rehearse must be prisma/proposed/<migration> or prisma/migrations/<migration>.');
}

export interface Snapshot { counts: Record<string, number>; columns: string[]; indexes: string[]; constraints: number; migrations: string[]; /** md5 of every table's rows (content, not just counts) */ checksums?: Record<string, string> }
export interface Comparison { ok: boolean; tablesCompared: number; rowsCompared: number; differingTables: string[]; columnsIdentical: boolean; indexesIdentical: boolean; constraintsIdentical: boolean; migrationHistoryIdentical: boolean; contentChecksumsCompared: boolean; contentIdentical: boolean }

export function compareSnapshots(source: Snapshot, copy: Snapshot): Comparison {
  const tables = Object.keys(source.counts);
  const differing = tables.filter((t) => source.counts[t] !== copy.counts[t]);
  const columnsIdentical = JSON.stringify(source.columns) === JSON.stringify(copy.columns);
  const indexesIdentical = JSON.stringify(source.indexes) === JSON.stringify(copy.indexes);
  const constraintsIdentical = source.constraints === copy.constraints;
  const migrationHistoryIdentical = JSON.stringify(source.migrations) === JSON.stringify(copy.migrations);
  const extraTables = Object.keys(copy.counts).filter((t) => !(t in source.counts));
  const contentChecksumsCompared = !!source.checksums && !!copy.checksums;
  const badContent = contentChecksumsCompared ? tables.filter((t) => source.checksums![t] !== copy.checksums![t]) : [];
  const contentIdentical = badContent.length === 0;
  return {
    ok: differing.length === 0 && extraTables.length === 0 && columnsIdentical && indexesIdentical && constraintsIdentical && migrationHistoryIdentical && contentIdentical,
    tablesCompared: tables.length, rowsCompared: tables.reduce((a, t) => a + source.counts[t], 0), differingTables: [...new Set([...differing, ...extraTables, ...badContent])],
    columnsIdentical, indexesIdentical, constraintsIdentical, migrationHistoryIdentical, contentChecksumsCompared, contentIdentical,
  };
}
