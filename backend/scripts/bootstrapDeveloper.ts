/**
 * Assigns the DEVELOPER (or ADMIN) role to an EXISTING account. The only code that ever writes a role.
 *
 *   npx tsx scripts/bootstrapDeveloper.ts --test-db --email=<e> --confirm-db=minova_test            # dry run (default)
 *   npx tsx scripts/bootstrapDeveloper.ts --test-db --email=<e> --confirm-db=minova_test --apply
 *   (other databases: --confirm-db=<name> --approved-for-db=<name>, which exists for the owner's explicit approval)
 *
 * Rules
 *  - Looks the user up by lower-cased email (User.email is unique, so a duplicate cannot exist). Not found => report and STOP.
 *    It NEVER creates a user, NEVER reads or accepts a password, and never touches passwordHash.
 *  - Updates/creates only the UserRole row (upsert on userId). Idempotent: a second run changes nothing.
 *  - --confirm-db must equal the database actually connected to. Production-looking names and non-local hosts are refused.
 *  - Writes freely only on minova_test / isolated check databases; any other database needs --approved-for-db=<name>.
 *  - --test-db points the script at backend/.env.test (minova_test) instead of backend/.env.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const flag = (n: string) => process.argv.includes(`--${n}`);
const FREELY_WRITABLE = /^(minova_test|minova_restore_check_\d+_\d+|minova_exam_migration_check_\d+_\d+)$/;
const ROLES = ['DEVELOPER', 'ADMIN'];

export interface Decision { action: 'REFUSE' | 'NOT_FOUND' | 'NO_CHANGE' | 'CREATE_ROLE' | 'UPDATE_ROLE'; reason?: string }
/** Pure decision logic (unit-tested). */
export function decide(i: { db: string; host: string; confirmDb?: string; approvedForDb?: string; apply: boolean; nodeEnv?: string; userExists: boolean; currentRole: string | null; target: string }): Decision {
  if (!ROLES.includes(i.target)) return { action: 'REFUSE', reason: 'role must be DEVELOPER or ADMIN' };
  if (i.nodeEnv === 'production') return { action: 'REFUSE', reason: 'NODE_ENV is production' };
  if (!['localhost', '127.0.0.1', '::1'].includes(i.host)) return { action: 'REFUSE', reason: 'non-local database host' };
  if (/prod|live/i.test(i.db)) return { action: 'REFUSE', reason: 'production-looking database name' };
  if (i.confirmDb !== i.db) return { action: 'REFUSE', reason: `--confirm-db must equal the connected database "${i.db}"` };
  if (i.apply && !FREELY_WRITABLE.test(i.db) && i.approvedForDb !== i.db) return { action: 'REFUSE', reason: `"${i.db}" needs --approved-for-db=${i.db} (owner approval)` };
  if (!i.userExists) return { action: 'NOT_FOUND', reason: 'no account with that email; nothing is created' };
  if (i.currentRole === i.target) return { action: 'NO_CHANGE' };
  return { action: i.currentRole ? 'UPDATE_ROLE' : 'CREATE_ROLE' };
}

async function main() {
  const email = (arg('email') || '').trim().toLowerCase();
  const target = (arg('role') || 'DEVELOPER').toUpperCase();
  if (!email || !email.includes('@')) throw new Error('--email=<address> is required.');
  const root = path.join(__dirname, '..');
  const envFile = path.join(root, flag('test-db') ? '.env.test' : '.env');
  if (!fs.existsSync(envFile)) throw new Error(`${path.basename(envFile)} not found.`);
  process.env.DATABASE_URL = dotenv.parse(fs.readFileSync(envFile)).DATABASE_URL;
  const url = new URL(process.env.DATABASE_URL);
  const db = url.pathname.slice(1);
  const apply = flag('apply');

  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  try {
    const refuse = decide({ db, host: url.hostname, confirmDb: arg('confirm-db'), approvedForDb: arg('approved-for-db'), apply, nodeEnv: process.env.NODE_ENV, userExists: true, currentRole: null, target });
    if (refuse.action === 'REFUSE') { console.log(`REFUSING: ${refuse.reason}`); process.exit(2); }
    // select only what is needed: the password hash is never read
    const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, email: true } });
    const cur = user ? await prisma.userRole.findUnique({ where: { userId: user.id }, select: { role: true } }) : null;
    const d = decide({ db, host: url.hostname, confirmDb: arg('confirm-db'), approvedForDb: arg('approved-for-db'), apply, nodeEnv: process.env.NODE_ENV, userExists: !!user, currentRole: cur?.role ?? null, target });
    console.log(`database=${db}  email=${email}  found=${!!user}  roleBefore=${cur?.role ?? 'STUDENT (no row)'}  target=${target}  decision=${d.action}${d.reason ? ' (' + d.reason + ')' : ''}  mode=${apply ? 'APPLY' : 'DRY-RUN'}`);
    if (d.action === 'REFUSE') process.exit(2);
    if (d.action === 'NOT_FOUND') process.exit(3);
    if (apply && (d.action === 'CREATE_ROLE' || d.action === 'UPDATE_ROLE')) {
      await prisma.userRole.upsert({ where: { userId: user!.id }, create: { userId: user!.id, role: target }, update: { role: target } });
      const after = await prisma.userRole.findUnique({ where: { userId: user!.id }, select: { role: true } });
      console.log(`roleAfter=${after?.role}`);
      // Audit trail (append-only AuditLog, present once the v2 tables exist): who/what/when, no credentials.
      const hasAudit = ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tablename='AuditLog'`)) as { n: number }[])[0].n === 1;
      if (hasAudit) {
        await prisma.$executeRawUnsafe(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",before,after,reason) VALUES ($1,(now() at time zone 'utc'),'bootstrapDeveloper','SYSTEM','ROLE_ASSIGN','UserRole',$2,$3::jsonb,$4::jsonb,$5)`,
          `role_${user!.id}_${Date.now()}`, user!.id, JSON.stringify({ role: cur?.role ?? null }), JSON.stringify({ role: target, database: db }), 'assigned by scripts/bootstrapDeveloper.ts with the owner\'s explicit approval');
        console.log('audit: ROLE_ASSIGN recorded');
      } else console.log('audit: AuditLog table not present; nothing recorded');
    } else if (!apply && d.action !== 'NO_CHANGE') console.log('Dry run: nothing written. Add --apply to write.');
  } finally {
    await prisma.$disconnect();
  }
}
if (require.main === module) main().catch((e) => { console.error(String(e instanceof Error ? e.message : e).replace(/postgres(ql)?:\/\/[^\s]+/g, '[url]')); process.exit(1); });
