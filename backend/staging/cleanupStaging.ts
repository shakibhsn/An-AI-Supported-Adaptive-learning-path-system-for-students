/**
 * Cleans up staging: stops the process, EMPTIES the test database (minova_test only, with the same guard the suites use) and removes the local run files
 * (pid, log, credentials, environment report, staging JWT secret). The production application and its database are not involved.
 * Run: cd backend && npx tsx staging/stopStaging.ts && npx tsx staging/cleanupStaging.ts
 */
import fs from 'fs';
import { RUN, guardedPrisma } from './common';

async function main() {
  if (fs.existsSync(`${RUN}/server.pid`)) { console.error('Staging is still running: run staging/stopStaging.ts first.'); process.exit(1); }
  const prisma = await guardedPrisma();
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await prisma.$disconnect();
  fs.rmSync(RUN, { recursive: true, force: true });
  console.log('Staging cleaned: minova_test emptied, local run files removed.');
}
main().catch((e) => { console.error(e); process.exit(1); });
