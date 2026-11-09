// READ-ONLY inspection for migration M6 (TOPIC_FINAL testing grants). Usage: node scripts/m6Inspect.cjs <dbname>
// Prints the current TestingOverride CHECK definitions, the grant rows by scope, any row that would violate the NEW constraints, and the migration history.
// SELECT only, inside a READ ONLY transaction. Credentials come from backend/.env and are never printed.
const fs = require('fs'), path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', 'node_modules', '@prisma', 'client'));
const line = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).find((l) => /^DATABASE_URL=/.test(l));
const u = new URL(line.slice(13).replace(/^["']|["']$/g, '').trim()); const target = process.argv[2];
if (!target) { console.error('usage: node scripts/m6Inspect.cjs <dbname>'); process.exit(2); }
u.pathname = '/' + target;
const prisma = new PrismaClient({ datasources: { db: { url: u.toString() } } });
(async () => {
  const out = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const q = (s) => tx.$queryRawUnsafe(s);
    return {
      db: (await q('select current_database() d'))[0].d,
      constraints: await q(`select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid='"TestingOverride"'::regclass and contype='c' order by conname`),
      grantsByScope: await q(`select "scopeType", status, count(*)::int n from "TestingOverride" group by 1,2 order by 1,2`),
      wouldViolateNew: (await q(`select count(*)::int n from "TestingOverride" where not (
          ("scopeType"='TOPIC_ASSESSMENT' AND "topicId" IS NOT NULL AND difficulty IN ('EASY','MEDIUM','HARD'))
       OR ("scopeType"='COURSE_EXAM' AND "topicId" IS NULL AND difficulty IS NULL)
       OR ("scopeType"='TOPIC_FINAL' AND "topicId" IS NOT NULL AND difficulty IS NULL))`))[0].n,
      topicFinalRows: (await q(`select count(*)::int n from "TestingOverride" where "scopeType"='TOPIC_FINAL'`))[0].n,
      examAttemptsLinkedToGrants: (await q(`select count(*)::int n from "ExamAttempt" where "configSnapshot" ? 'testingOverrideId'`))[0].n,
      migrations: (await q(`select migration_name, finished_at is not null as finished from "_prisma_migrations" order by started_at`)),
    };
  });
  console.log(JSON.stringify(out, null, 1)); await prisma.$disconnect();
})().catch((e) => { console.log('ERR ' + String(e.message).slice(0, 300)); process.exit(1); });
