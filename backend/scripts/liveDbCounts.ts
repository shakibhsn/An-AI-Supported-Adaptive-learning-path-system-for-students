/**
 * READ-ONLY snapshot of the live (dev) database: row count per table, the latest applied migrations, and whether the session-revocation table exists.
 * Used before and after a migration to prove no row was lost. Prints no credentials; writes nothing; refuses the scratch test database.
 *   npx tsx scripts/liveDbCounts.ts
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

(async () => {
  const p = new PrismaClient();
  try {
    const db = ((await p.$queryRawUnsafe('SELECT current_database() d')) as { d: string }[])[0].d;
    if (db === 'minova_test') throw new Error('REFUSING: this is the scratch test database, not the live one');
    const tables = (await p.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1`)) as { tablename: string }[];
    const counts: Record<string, number> = {};
    for (const t of tables) counts[t.tablename] = Number(((await p.$queryRawUnsafe(`SELECT count(*)::int c FROM "${t.tablename}"`)) as { c: number }[])[0].c);
    const mig = (await p.$queryRawUnsafe(`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 2`)) as { migration_name: string }[];
    console.log(JSON.stringify({ database: db, tables: tables.length, users: counts.User, attempts: counts.AssessmentAttempt, masteries: counts.TopicMastery, hasUserTokenVersion: 'UserTokenVersion' in counts, latestMigrations: mig.map((m) => m.migration_name), counts }));
  } finally { await p.$disconnect(); }
})().catch((e) => { console.error(String(e instanceof Error ? e.message : e).split('\n')[0]); process.exit(1); });
