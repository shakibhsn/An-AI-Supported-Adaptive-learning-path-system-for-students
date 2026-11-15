/**
 * Loads the question-bank import package as UNVERIFIED / DRAFT questions. NOT approved to run on any database yet.
 * NOT for the Topic Final Test drafts: this package comes from the PRACTICE pool (which must never become Final Test content) and it drops model answers.
 * The Final Test drafts have their own guarded loader: scripts/importFinalTestDrafts.ts.
 *   npx tsx scripts/importBankPackage.ts --author-email=<developer email> --confirm-db=<db>                         # DRY RUN (default; reads only)
 *   npx tsx scripts/importBankPackage.ts --author-email=<e> --confirm-db=<db> --approved-for-db=<db> --apply         # writes
 * Guards: --confirm-db must equal the connected database; --apply needs --approved-for-db=<same db> (the owner's explicit approval); the 17 v2
 * tables must exist; the author must be an EXISTING account with the DEVELOPER/ADMIN role (never created here). Items are created only as
 * UNVERIFIED / DRAFT / outline UNKNOWN with no solution; verification and publishing are separate audited steps. Idempotent. No credentials printed.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/prisma';
import { prismaSql } from '../src/services/v2/sql';
import { importDrafts, ImportItem } from '../src/services/v2/bankImport.service';
import { V2_TABLES } from '../src/services/v2/runtime';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
(async () => {
  const apply = process.argv.includes('--apply');
  const db = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d as string;
  const stop = (m: string): never => { throw new Error('REFUSING: ' + m); };
  if (arg('confirm-db') !== db) stop(`--confirm-db must equal the connected database "${db}"`);
  if (/prod|live/i.test(db)) stop('production-looking database name');
  if (apply && arg('approved-for-db') !== db) stop(`writing to "${db}" needs --approved-for-db=${db} (the owner's explicit approval)`);
  const have = ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tablename = ANY($1::text[])`, [...V2_TABLES])) as any[])[0].n;
  if (have !== V2_TABLES.length) stop(`only ${have} of ${V2_TABLES.length} v2 tables exist in "${db}"`);
  const email = (arg('author-email') || '').trim().toLowerCase();
  const u = ((await prisma.$queryRawUnsafe(`SELECT u.id, r.role FROM "User" u LEFT JOIN "UserRole" r ON r."userId"=u.id WHERE lower(u.email)=$1`, email)) as any[])[0];
  if (!u) stop('no account with that email (an account is never created here)');
  if (u.role !== 'DEVELOPER' && u.role !== 'ADMIN') stop('the author account has no DEVELOPER/ADMIN role');
  const dir = path.join(__dirname, '..', 'content-drafts', 'bank-import-package');
  const sql = prismaSql(prisma as any);
  console.log(`database: ${db}; mode: ${apply ? 'APPLY' : 'DRY RUN'}; author role: ${u.role}`);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (pkg.status !== 'UNVERIFIED_DRAFTS') stop(f + ' is not marked UNVERIFIED_DRAFTS');
    const rep = await importDrafts(sql, { id: u.id, role: u.role }, pkg.items as ImportItem[], { dryRun: !apply });
    console.log(`${pkg.course}: ${JSON.stringify(rep)}`);
  }
  await prisma.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
