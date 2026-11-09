/**
 * Creates and verifies SHA-256 sidecar files for existing backup dumps. READ-ONLY for the dumps: they are only read.
 *
 *   npx tsx scripts/checksumDumps.ts --file=<dump> [--file=<dump> ...]            # verify (and report what is missing)
 *   npx tsx scripts/checksumDumps.ts --file=<dump> [...] --write                  # create MISSING sidecars, then verify
 *
 * - Only .dump files inside E:/trimester 12/fydp 2/db-backups are accepted, one --file at a time (no folder scans).
 * - It never modifies or rewrites a dump, and never overwrites a sidecar: if one exists it is left as it is and the current
 *   measurement is compared with it (a mismatch is reported, not "fixed").
 * - New sidecars are created exclusively (flag wx) and then made read-only.
 * - It also checks that pg_restore can read the dump's table of contents. That is NOT a restore test.
 */
import fs from 'fs';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { assertDumpPath, sidecarPaths, buildChecksumRecord, verifyAgainstRecord, ChecksumRecord } from './lib/checksumRecord';

const files = process.argv.filter((a) => a.startsWith('--file=')).map((a) => a.slice(7));
const write = process.argv.includes('--write');

function main() {
  if (files.length === 0) throw new Error('REFUSING: pass at least one --file=<dump>.');
  const bin = ['C:/Program Files/PostgreSQL/17/bin', 'C:/Program Files/PostgreSQL/16/bin'].find((d) => fs.existsSync(d + '/pg_restore.exe'));
  let bad = 0;
  for (const raw of files) {
    const dump = raw.replace(/\\/g, '/');
    assertDumpPath(dump);
    console.log(`\n${dump}`);
    if (!fs.existsSync(dump)) { console.log('  MISSING: the dump does not exist'); bad++; continue; }
    const bytes = fs.readFileSync(dump);                       // read only
    const stat = fs.statSync(dump);
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    let toc = -1;
    try { toc = bin ? execFileSync(bin + '/pg_restore.exe', ['-l', dump], { encoding: 'utf8' }).split('\n').filter((l) => /TABLE DATA/.test(l)).length : -1; } catch { toc = -1; }
    console.log(`  measured: ${stat.size} bytes, sha256 ${sha}, modified ${stat.mtime.toISOString()}, readable by pg_restore: ${toc >= 0 ? 'yes (' + toc + ' table-data entries)' : 'NO - UNREADABLE'}`);
    if (toc < 0) bad++;

    const sc = sidecarPaths(dump);
    const record = buildChecksumRecord(dump, sha, stat.size, stat.mtime, new Date());
    if (write) {
      if (fs.existsSync(sc.json) || fs.existsSync(sc.sha256)) console.log('  sidecar already exists - NOT overwritten (it is compared below)');
      else {
        fs.writeFileSync(sc.json, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
        fs.writeFileSync(sc.sha256, `${sha}  ${record.file}\n`, { flag: 'wx' });
        fs.chmodSync(sc.json, 0o444); fs.chmodSync(sc.sha256, 0o444);
        console.log(`  created ${sc.json.split('/').pop()} and ${sc.sha256.split('/').pop()} (read-only)`);
      }
    }
    // verification by recalculating and comparing (re-reads the dump, independent of the value just written)
    if (!fs.existsSync(sc.json)) { console.log('  no sidecar yet (run with --write to create it)'); continue; }
    const stored = JSON.parse(fs.readFileSync(sc.json, 'utf8')) as ChecksumRecord;
    const again = crypto.createHash('sha256').update(fs.readFileSync(dump)).digest('hex');
    const v = verifyAgainstRecord(stored, { file: record.file, sha256: again, sizeBytes: fs.statSync(dump).size, dumpModifiedAt: fs.statSync(dump).mtime });
    const txt = fs.existsSync(sc.sha256) ? fs.readFileSync(sc.sha256, 'utf8').trim().split(/\s+/)[0] : null;
    const textOk = txt === again;
    console.log(`  verification by recalculation: ${v.ok && textOk ? 'MATCH' : 'MISMATCH'}${v.problems.length ? ' - ' + v.problems.join('; ') : ''}${textOk ? '' : ' - the .sha256 file differs'}`);
    if (!(v.ok && textOk)) bad++;
  }
  console.log(`\n${bad === 0 ? 'ALL OK' : bad + ' PROBLEM(S)'} - this is an integrity check of the files, not a restore test.`);
  process.exit(bad === 0 ? 0 : 1);
}
try { main(); } catch (e) { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); }
