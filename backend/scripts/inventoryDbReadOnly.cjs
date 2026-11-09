// READ-ONLY inventory of a database (SELECT only). Usage: node scripts/_ro_inventory.cjs <dbname>   (credentials taken from backend/.env, never printed)
const fs = require('fs'), path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', 'node_modules', '@prisma', 'client'));
const env = Object.fromEntries(fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).filter((l) => /^DATABASE_URL=/.test(l)).map((l) => [l.slice(0, 12), l.slice(13).replace(/^["']|["']$/g, '')]));
const u = new URL(env.DATABASE_URL); u.pathname = '/' + process.argv[2];
const prisma = new PrismaClient({ datasources: { db: { url: u.toString() } } });
const NEW = ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog', 'CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent', 'TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'];
const lit = NEW.map((t) => `'${t}'`).join(',');
(async () => {
  const q = (s) => prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return tx.$queryRawUnsafe(s); });
  const o = { db: (await q('select current_database() d'))[0].d };
  o.tables = (await q(`select count(*)::int n from pg_tables where schemaname='public'`))[0].n;
  o.newTables = (await q(`select count(*)::int n from pg_tables where schemaname='public' and tablename in (${lit})`))[0].n;
  o.newColumns = (await q(`select count(*)::int n from information_schema.columns where table_schema='public' and table_name in (${lit})`))[0].n;
  o.newPK = (await q(`select count(*)::int n from pg_constraint where connamespace='public'::regnamespace and contype='p' and replace(conrelid::regclass::text,'"','') in (${lit})`))[0].n;
  o.newFK = (await q(`select count(*)::int n from pg_constraint c where connamespace='public'::regnamespace and contype='f' and replace(conrelid::regclass::text,'"','') in (${lit})`))[0].n;
  o.newCHECK = (await q(`select count(*)::int n from pg_constraint c where connamespace='public'::regnamespace and contype='c' and replace(conrelid::regclass::text,'"','') in (${lit})`))[0].n;
  o.newIndexesNonPK = (await q(`select count(*)::int n from pg_indexes where schemaname='public' and tablename in (${lit}) and indexname not like '%_pkey'`))[0].n;
  o.triggers = (await q(`select count(*)::int n from pg_trigger where not tgisinternal`))[0].n;
  o.functions = (await q(`select count(*)::int n from pg_proc where pronamespace='public'::regnamespace`))[0].n;
  o.newTableRows = (await q(`select coalesce(sum((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || quote_ident(tablename), false, true, '')))[1]::text::int),0)::int n from pg_tables where schemaname='public' and tablename in (${lit})`))[0].n;
  o.history = (await q(`select migration_name from _prisma_migrations order by started_at`)).map((r) => r.migration_name);
  o.users = (await q(`select count(*)::int n from "User"`))[0].n; o.userRoles = (await q(`select count(*)::int n from "UserRole"`))[0].n;
  console.log(JSON.stringify(o, null, 1)); await prisma.$disconnect();
})().catch((e) => { console.log('ERR ' + e.message.slice(0, 300)); process.exit(1); });
