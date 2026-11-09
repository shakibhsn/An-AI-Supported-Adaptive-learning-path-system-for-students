/**
 * Unit tests (no files, no database): checksum sidecar record building and verification.
 * Run: npx tsx tests/checksumRecord.test.ts   (part of `npm test`)
 */
import * as C from '../scripts/lib/checksumRecord';

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }
const throws = (fn: () => void, re: RegExp) => { try { fn(); return false; } catch (e) { return re.test(String((e as Error).message)); } };

const dump = 'E:/trimester 12/fydp 2/db-backups/studyguard-2026-11-04T16-10-35-710Z.dump';
const sha = 'a'.repeat(64);
const mod = new Date('2026-11-04T16:10:36.226Z'), calc = new Date('2026-11-06T07:00:00.000Z');
const rec = C.buildChecksumRecord(dump, sha, 555000, mod, calc);
check(rec.file === 'studyguard-2026-11-04T16-10-35-710Z.dump' && rec.algorithm === 'SHA-256' && rec.sha256 === sha && rec.sizeBytes === 555000 && rec.dumpModifiedAt === mod.toISOString() && rec.calculatedAt === calc.toISOString(), 'a record carries the exact file name, algorithm, checksum, size, the dump\'s modified time and the calculation timestamp');
check(/does not prove the dump restores/.test(rec.note), 'the record states it is not a restore test');
check(throws(() => C.buildChecksumRecord(dump, 'xyz', 10, mod, calc), /SHA-256/) && throws(() => C.buildChecksumRecord(dump, sha, 0, mod, calc), /size/), 'a malformed checksum or size is refused');
const measured = { file: rec.file, sha256: sha, sizeBytes: 555000, dumpModifiedAt: mod };
check(C.verifyAgainstRecord(rec, measured).ok, 'identical measurements verify');
check(C.verifyAgainstRecord(rec, { ...measured, sha256: 'b'.repeat(64) }).problems.join().includes('content has changed'), 'a different checksum is reported as changed content');
check(C.verifyAgainstRecord(rec, { ...measured, sizeBytes: 1 }).problems.join().includes('size differs'), 'a different size is reported');
check(C.verifyAgainstRecord(rec, { ...measured, dumpModifiedAt: new Date('2026-11-07T00:00:00Z') }).problems.join().includes('modified time differs'), 'a different modified time is reported');
check(C.verifyAgainstRecord(rec, { ...measured, file: 'other.dump' }).problems.join().includes('file name differs'), 'a different file name is reported');
check(C.verifyAgainstRecord({ ...rec, algorithm: 'MD5' as never }, measured).problems.join().includes('algorithm'), 'a different algorithm is reported');
check(C.sidecarPaths(dump).sha256 === dump + '.sha256' && C.sidecarPaths(dump).json === dump + '.checksum.json', 'sidecars sit next to the dump with predictable names');
check(!throws(() => C.assertDumpPath(dump), /./), 'a dump inside the backup folder is accepted');
check(throws(() => C.assertDumpPath('E:/elsewhere/x.dump'), /outside/) && throws(() => C.assertDumpPath('E:/trimester 12/fydp 2/db-backups/x.sql'), /not a .dump/) && throws(() => C.assertDumpPath('E:/trimester 12/fydp 2/db-backups/../x.dump'), /./) && throws(() => C.assertDumpPath('E:/trimester 12/fydp 2/db-backups'), /not a .dump/), 'files outside the folder, non-dump files, traversal and whole folders are refused');
console.log(`\n${passed} passed, ${failed} failed (checksum sidecar logic)`);
process.exit(failed ? 1 : 0);
