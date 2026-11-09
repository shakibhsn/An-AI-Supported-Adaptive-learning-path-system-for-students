/**
 * READ-ONLY pre-testing audit of a database (default: the one in backend/.env; `--env=.env.test` for minova_test). Every query runs inside a
 * READ ONLY transaction, so nothing can be written. Prints only counts, names and statuses: no personal data, no secrets.
 *   npx tsx scripts/pretestReadOnlyAudit.ts            npx tsx scripts/pretestReadOnlyAudit.ts --env=.env.test
 */
import path from 'path';
import dotenv from 'dotenv';
const envArg = process.argv.find((a) => a.startsWith('--env='))?.slice(6) || '.env';
dotenv.config({ path: path.join(__dirname, '..', envArg), override: true });
import { PrismaClient } from '@prisma/client';

(async () => {
  const prisma = new PrismaClient();
  const out: Record<string, unknown> = {};
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    // each query in its own savepoint: one failing query (e.g. a column that does not exist here) is reported, not fatal
    const q = async (sql: string): Promise<any[]> => {
      await tx.$executeRawUnsafe('SAVEPOINT a');
      try { const r = (await tx.$queryRawUnsafe(sql)) as any[]; await tx.$executeRawUnsafe('RELEASE SAVEPOINT a'); return r; }
      catch (e) { await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT a'); return [{ error: String((e as Error).message).split('Message:').pop()!.trim().slice(0, 160), n: null }]; }
    };
    const one = async (sql: string) => (await q(sql))[0];
    out.database = (await one('SELECT current_database() d')).d;
    out.otherDatabases = (await q(`SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY 1`)).map((r) => r.datname);
    const mig = await q(`SELECT migration_name, finished_at IS NOT NULL AS done, rolled_back_at IS NOT NULL AS rolled_back FROM "_prisma_migrations" ORDER BY started_at`);
    out.migrations = { applied: mig.filter((m) => m.done && !m.rolled_back).length, failedOrPending: mig.filter((m) => !m.done || m.rolled_back).map((m) => m.migration_name), latest: mig.at(-1)?.migration_name };
    const has = async (t: string) => (await one(`SELECT to_regclass('public."${t}"') IS NOT NULL AS ok`)).ok as boolean;
    const n = async (sql: string) => Number((await one(sql)).n);
    out.users = { total: await n(`SELECT count(*) n FROM "User"`), roles: await q(`SELECT role, count(*)::int n FROM "UserRole" GROUP BY role ORDER BY role`) };
    out.courses = await q(`SELECT c.code, count(t.id)::int topics FROM "Course" c LEFT JOIN "Topic" t ON t."courseId"=c.id GROUP BY c.code ORDER BY c.code`);
    out.practiceQuestions = await n(`SELECT count(*) n FROM "PracticeQuestion"`);
    out.materials = { active: await n(`SELECT count(*) n FROM "LearningMaterial" WHERE "isActive"`), inactive: await n(`SELECT count(*) n FROM "LearningMaterial" WHERE NOT "isActive"`) };
    if (await has('ExamQuestionVersion')) {
      out.questionBank = await q(`SELECT "verificationStatus" v, "publicationStatus" p, count(*)::int n FROM "ExamQuestionVersion" GROUP BY 1,2 ORDER BY 1,2`);
      out.publishedFinalTestTopics = await n(`SELECT count(DISTINCT q."topicId") n FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v."questionId"=q.id WHERE v."publicationStatus"='PUBLISHED' AND v."verificationStatus"='VERIFIED'`);
    }
    out.examAttempts = await q(`SELECT "isDevTest", status, count(*)::int n FROM "ExamAttempt" GROUP BY 1,2 ORDER BY 1,2`);
    // isolation invariants (each should be 0)
    out.invariants = {
      officialAttemptsByDevelopers: await n(`SELECT count(*) n FROM "ExamAttempt" a JOIN "UserRole" r ON r."userId"=a."userId" WHERE NOT a."isDevTest" AND r.role IN ('DEVELOPER','ADMIN')`),
      inProgressPastDeadline: await n(`SELECT count(*) n FROM "ExamAttempt" WHERE status='in_progress' AND "deadlineAt" < now() - interval '10 minutes'`),
      completedWithoutScore: await n(`SELECT count(*) n FROM "ExamAttempt" WHERE status='completed' AND percentage IS NULL`),
    };
    if (await has('TestingOverride')) out.testingGrants = await q(`SELECT "scopeType" scope, status, count(*)::int n FROM "TestingOverride" GROUP BY 1,2 ORDER BY 1,2`).catch(() => 'n/a');
    if (await has('AuditLog')) out.auditLog = { rows: await n(`SELECT count(*) n FROM "AuditLog"`), lastAt: (await one(`SELECT max(at) m FROM "AuditLog"`)).m };
    out.aiInteractions = await q(`SELECT "interactionType" t, count(*)::int n, max("createdAt") last FROM "AIInteraction" GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  });
  console.log(JSON.stringify(out, null, 1));
  await prisma.$disconnect();
})().catch((e) => { console.error('audit failed:', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '<db-url>').trim().slice(-700)); process.exit(1); });
