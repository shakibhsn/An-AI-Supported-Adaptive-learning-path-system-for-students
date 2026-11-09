/**
 * Pure logic for checksum sidecar files next to backup dumps (no file access here; see scripts/checksumDumps.ts).
 * A sidecar describes a dump's CONTENT FINGERPRINT. It proves the file is unchanged since the checksum was taken; it does
 * NOT prove the dump can be restored (that needs a restore check).
 */
import path from 'path';
import { BACKUP_ROOT } from './backupGuards';

export interface ChecksumRecord {
  file: string;            // exact dump file name (no directory)
  algorithm: 'SHA-256';
  sha256: string;          // lowercase hex
  sizeBytes: number;
  dumpModifiedAt: string;  // ISO time of the dump file at calculation
  calculatedAt: string;    // ISO time the checksum was calculated
  note: string;
}

export function assertDumpPath(file: string, root = BACKUP_ROOT): void {
  const n = file.replace(/\\/g, '/');
  if (!n.toLowerCase().endsWith('.dump')) throw new Error(`REFUSING: "${file}" is not a .dump file.`);
  const r = path.posix.resolve(root), f = path.posix.resolve(n);
  if (!f.startsWith(r + '/')) throw new Error(`REFUSING: "${file}" is outside the backup folder.`);
  if (n.includes('..')) throw new Error('REFUSING: path traversal.');
}

/** Two sidecars: a machine-checkable `sha256sum` style file and a JSON record with the metadata. */
export function sidecarPaths(dump: string): { sha256: string; json: string } {
  return { sha256: dump + '.sha256', json: dump + '.checksum.json' };
}

export function buildChecksumRecord(dump: string, sha256: string, sizeBytes: number, dumpModifiedAt: Date, calculatedAt: Date): ChecksumRecord {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('not a SHA-256 hex digest');
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) throw new Error('invalid size');
  return {
    file: path.posix.basename(dump.replace(/\\/g, '/')), algorithm: 'SHA-256', sha256, sizeBytes,
    dumpModifiedAt: dumpModifiedAt.toISOString(), calculatedAt: calculatedAt.toISOString(),
    note: 'Integrity of the file only: it shows the dump is unchanged since this checksum was taken. It does not prove the dump restores; restore verification is separate.',
  };
}

export interface Verification { ok: boolean; problems: string[] }

/** Compares a stored record with freshly measured values. Every difference is reported by name. */
export function verifyAgainstRecord(record: ChecksumRecord, measured: { file: string; sha256: string; sizeBytes: number; dumpModifiedAt: Date }): Verification {
  const problems: string[] = [];
  if (record.algorithm !== 'SHA-256') problems.push(`unexpected algorithm ${record.algorithm}`);
  if (record.file !== measured.file) problems.push(`file name differs (${record.file} vs ${measured.file})`);
  if (record.sizeBytes !== measured.sizeBytes) problems.push(`size differs (${record.sizeBytes} vs ${measured.sizeBytes})`);
  if (record.sha256 !== measured.sha256) problems.push('SHA-256 differs - the file content has changed');
  if (record.dumpModifiedAt !== measured.dumpModifiedAt.toISOString()) problems.push(`modified time differs (${record.dumpModifiedAt} vs ${measured.dumpModifiedAt.toISOString()})`);
  return { ok: problems.length === 0, problems };
}

export function sha256File(line: string, file: string): string { return `${line}  ${file}\n`; }
