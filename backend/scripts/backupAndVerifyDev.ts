/**
 * Backs up the DEV database and PROVES the backup restores, without ever writing to the source.
 *
 *   npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --preflight [--label=<text>]     # shows the validated target; touches nothing
 *   npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm [--label=<text>] [--rehearse=prisma/proposed/<migration>]
 *
 * This file is only the command line. The rules and the order of operations are in scripts/lib/backupCore.ts and
 * scripts/lib/backupGuards.ts (both unit-tested with fakes before this script is ever run); the real operations are in
 * scripts/lib/backupDeps.ts.
 *
 * SAFEGUARDS
 *  1. Explicit target: --source must equal the database named in backend/.env AND be on the allow-list (studyguard).
 *     Production-looking names, postgres/template*, minova_test, restore-check databases and non-local hosts are refused.
 *  2. Fail closed when ambiguous: a different DATABASE_URL in the shell, other .env.* files, NODE_ENV=production, no --confirm.
 *  3. No writes to the source: pg_dump only reads, and the counts are read in a READ ONLY, REPEATABLE READ transaction whose
 *     exported snapshot pg_dump then uses - so the counts and the dump describe exactly the same instant (live student
 *     activity cannot make them disagree).
 *  4. Backups live in their own folder, E:/trimester 12/fydp 2/db-backups/<database>/, named after the database, purpose and time.
 *     An existing file is never overwritten (the script aborts); the finished dump is made read-only; a SHA-256 sidecar is written.
 *  5. Integrity: non-empty, listable by pg_restore, checksum.
 *  6. Restore verification happens in a NEW isolated database (minova_restore_check_<date>_<time>) that must not exist yet.
 *     The script has no operation that drops, deletes, truncates or renames anything.
 *  7. --rehearse applies a repository migration ONLY to that restore-check copy.
 *  8. A JSON report is written next to the dump; the exit code is non-zero unless every check passed.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { assertEnvUnambiguous } from './lib/backupGuards';
import { runBackupVerification, planBackup } from './lib/backupCore';
import { realDeps } from './lib/backupDeps';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const repoBackend = path.join(__dirname, '..');

async function main() {
  const preflight = process.argv.includes('--preflight');
  if (!preflight && !process.argv.includes('--confirm')) throw new Error('REFUSING: add --confirm to run. (The target is printed first so you can see it.)');
  const envFile = path.join(repoBackend, '.env');
  if (!fs.existsSync(envFile)) throw new Error('REFUSING: backend/.env not found.');
  const fileUrl = dotenv.parse(fs.readFileSync(envFile)).DATABASE_URL;
  const extra = fs.readdirSync(repoBackend).filter((f) => /^\.env\.(?!example$|test$)/.test(f));
  assertEnvUnambiguous(process.env.DATABASE_URL, fileUrl, extra);
  const url = new URL(fileUrl);

  if (preflight) {
    // every refusal check runs; nothing is connected, read or written
    const plan = planBackup({ dbName: url.pathname.slice(1), host: url.hostname, nodeEnv: process.env.NODE_ENV, explicitSource: arg('source'), now: new Date(), label: arg('label'), rehearse: arg('rehearse') });
    const tools = ['C:/Program Files/PostgreSQL/17/bin', 'C:/Program Files/PostgreSQL/16/bin'].find((d) => fs.existsSync(path.join(d, 'pg_dump.exe')));
    console.log(JSON.stringify({ ...plan, pgToolsFound: tools ?? null, envFileUnambiguous: true }, null, 2));
    console.log('\nPREFLIGHT OK: the target passed every safety check. Nothing was connected to, read or written.');
    process.exit(0);
  }

  const report = await runBackupVerification(
    { dbName: url.pathname.slice(1), host: url.hostname, nodeEnv: process.env.NODE_ENV, explicitSource: arg('source'), now: new Date(), label: arg('label'), rehearse: arg('rehearse') },
    realDeps(url, repoBackend),
    (s) => console.log(s),
  );
  console.log(JSON.stringify(report, null, 2));
  console.log(report.allChecksPassed ? '\nRESULT: PASS' : '\nRESULT: FAIL');
  if (report.sourceChangedDuringRun) console.log('NOTE: other activity wrote to the source while this ran (normal on a live system). The backup and the counts are from one consistent snapshot, so the verification is still valid.');
  process.exit(report.allChecksPassed ? 0 : 1);
}
main().catch((e) => { console.error(String(e instanceof Error ? e.message : e).replace(/postgres(ql)?:\/\/[^\s]+/g, '[url]')); process.exit(1); });
