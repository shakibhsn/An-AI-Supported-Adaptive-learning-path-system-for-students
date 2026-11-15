/**
 * READ-ONLY Final Test availability audit. Every query runs inside a READ ONLY transaction, so nothing can be written. Prints counts only (no student data).
 *
 *   npx tsx scripts/finalTestAvailabilityAudit.ts                 # the database in backend/.env (studyguard); writes docs/topic-exam/FINAL_TEST_AVAILABILITY_REPORT.md
 *   npx tsx scripts/finalTestAvailabilityAudit.ts --env=.env.test # minova_test
 *
 * For every course and topic it reports what a student can ACTUALLY get in the Student Portal (the same predicate the Final Test engine uses:
 * ACTIVE question, current published version, VERIFIED, PUBLISHED, IN_OUTLINE, written type), what exists in other states, and, from the draft files on disk,
 * what has been written but not imported. Drafts on disk are NOT in the database and are never counted as available.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
const envArg = process.argv.find((a) => a.startsWith('--env='))?.slice(6) || '.env';
dotenv.config({ path: path.join(__dirname, '..', envArg), override: true });
import { PrismaClient } from '@prisma/client';

interface TopicRow { course: string; topic: string; topicId: string; pubTheory: number; pubPS: number; dbDraft: number; dbUnverified: number; dbRejected: number; dbOutsideOutline: number; dbOther: number }
interface DraftStatus { course: string; topic: string; draftProblemSolving: number; draftTheory: number; outlineUnconfirmed: number; ambiguous: number; thinAnswers: number; band: string }

(async () => {
  const prisma = new PrismaClient();
  const rows: TopicRow[] = []; let db = ''; let migrations = ''; let tablesPresent = true; const sourceSetting = process.env.FINAL_TEST_SOURCE ?? '(unset: default "bank")';
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    db = ((await tx.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
    const m = (await tx.$queryRawUnsafe(`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY started_at DESC LIMIT 1`)) as any[];
    migrations = m[0]?.migration_name ?? '(none)';
    tablesPresent = ((await tx.$queryRawUnsafe(`SELECT to_regclass('public."ExamQuestionVersion"') IS NOT NULL AS ok`)) as any[])[0].ok;
    const topics = (await tx.$queryRawUnsafe(`SELECT c.code course, t.id "topicId", t.name topic FROM "Topic" t JOIN "Course" c ON c.id=t."courseId" ORDER BY c.code, t.name`)) as { course: string; topicId: string; topic: string }[];
    const byTopic = new Map<string, TopicRow>(topics.map((t) => [t.topicId, { ...t, pubTheory: 0, pubPS: 0, dbDraft: 0, dbUnverified: 0, dbRejected: 0, dbOutsideOutline: 0, dbOther: 0 }]));
    if (tablesPresent) {
      // what a student can get: exactly the engine's predicate
      const eligible = (await tx.$queryRawUnsafe(`SELECT q."topicId", q."questionType" t, count(*)::int n FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id=q."currentPublishedVersionId"
        WHERE q.lifecycle='ACTIVE' AND v."verificationStatus"='VERIFIED' AND v."publicationStatus"='PUBLISHED' AND v."outlineStatus"='IN_OUTLINE' AND q."questionType" IN ('PROBLEM_SOLVING','SHORT_ANSWER') GROUP BY 1,2`)) as any[];
      for (const e of eligible) { const r = byTopic.get(e.topicId); if (r) { if (e.t === 'SHORT_ANSWER') r.pubTheory = e.n; else r.pubPS = e.n; } }
      // everything else, by the state of each question's latest version
      const other = (await tx.$queryRawUnsafe(`SELECT q."topicId", v."verificationStatus" vs, v."publicationStatus" ps, v."outlineStatus" os, q.lifecycle lc, count(*)::int n
        FROM "ExamQuestion" q JOIN LATERAL (SELECT * FROM "ExamQuestionVersion" x WHERE x."questionId"=q.id ORDER BY x."versionNo" DESC LIMIT 1) v ON true
        WHERE q."questionType" IN ('PROBLEM_SOLVING','SHORT_ANSWER') GROUP BY 1,2,3,4,5`)) as any[];
      for (const o of other) {
        const r = byTopic.get(o.topicId); if (!r) continue;
        const live = o.lc === 'ACTIVE' && o.vs === 'VERIFIED' && o.ps === 'PUBLISHED' && o.os === 'IN_OUTLINE';
        if (live) continue;                                                       // already counted as available
        if (o.vs === 'REJECTED') r.dbRejected += o.n;
        else if (o.os === 'OUT_OF_OUTLINE' || o.os === 'UNKNOWN') r.dbOutsideOutline += o.n;
        if (o.vs === 'UNVERIFIED') r.dbUnverified += o.n;
        if (o.ps !== 'PUBLISHED') r.dbDraft += o.n;
        if (o.vs === 'VERIFIED' && o.ps === 'PUBLISHED' && o.lc !== 'ACTIVE') r.dbOther += o.n;
      }
    }
    rows.push(...byTopic.values());
  });
  await prisma.$disconnect();

  const draftFile = path.join(__dirname, '..', 'content-drafts', 'final-test', 'drafts', 'REVIEW_STATUS.json');
  const drafts: DraftStatus[] = fs.existsSync(draftFile) ? JSON.parse(fs.readFileSync(draftFile, 'utf8')).topics : [];
  const D = new Map(drafts.map((d) => [`${d.course}|${d.topic}`, d]));
  const NEED = 5;
  const status = (r: TopicRow) => (r.pubTheory >= NEED && r.pubPS >= NEED ? 'READY (5+5)' : r.pubTheory + r.pubPS > 0 ? 'PARTIAL: do not publish a partial set' : 'NOT AVAILABLE');

  const totals = { topics: rows.length, ready: rows.filter((r) => r.pubTheory >= NEED && r.pubPS >= NEED).length, anyPublished: rows.filter((r) => r.pubTheory + r.pubPS > 0).length, pubTheory: rows.reduce((a, r) => a + r.pubTheory, 0), pubPS: rows.reduce((a, r) => a + r.pubPS, 0) };
  const L: string[] = [];
  L.push('# Final Test availability report', '',
    `Generated ${new Date().toISOString().slice(0, 10)} by \`backend/scripts/finalTestAvailabilityAudit.ts\`. **Read-only** (a READ ONLY transaction): nothing was imported, verified, published or changed.`, '',
    `Database: \`${db}\`. Latest migration: \`${migrations}\`. \`FINAL_TEST_SOURCE\`: ${sourceSetting}. Question-bank tables present: ${tablesPresent ? 'yes' : '**no**'}.`, '',
    '## Summary', '',
    '| What | Count |', '|---|---|',
    `| Topics | ${totals.topics} |`,
    `| **Topics a student can take the Final Test for today (5 theory + 5 problem-solving published and eligible)** | **${totals.ready}** |`,
    `| Topics with any published eligible question | ${totals.anyPublished} |`,
    `| Published eligible theory questions | ${totals.pubTheory} |`,
    `| Published eligible problem-solving questions | ${totals.pubPS} |`,
    `| Draft questions written on disk (not in the database) | ${drafts.reduce((a, d) => a + d.draftTheory + d.draftProblemSolving, 0)} (${drafts.reduce((a, d) => a + d.draftTheory, 0)} theory, ${drafts.reduce((a, d) => a + d.draftProblemSolving, 0)} problem-solving) |`, '',
    '**What "available" means here.** A question is available to students only if it is ACTIVE, the current published version of its question, VERIFIED, PUBLISHED, marked IN_OUTLINE, and a written type. That is exactly the predicate the Final Test engine uses (`FINAL_TEST_SOURCE=bank`, no fallback to the 2,134 practice questions). The Student Portal shows the Final Test with "not enough eligible questions" until a topic has some; the pilot rule is a full **5 theory + 5 problem-solving** set published together.', '',
    totals.anyPublished === 0
      ? '> **Result: no topic has a published Final Test question, so no student can take any Final Test in this database today.** The draft questions exist only as files on disk.' : '',
    '', '## By course and topic', '',
    'DB = rows in this database. Draft files = questions written on disk, **not imported, not verified, AI-drafted**. Flags come from the draft review scan: outline-unconfirmed (the subtopic is not confirmed by the course outline), ambiguous (wording), thin (short 10-mark model answer).', '',
    '| Course | Topic | Published theory | Published problem-solving | DB draft / unpublished | DB unverified | DB rejected | DB outside or unknown outline | Draft files: theory / problem-solving | Draft flags: outline / ambiguous / thin | Student Portal | Blocker |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const d = D.get(`${r.course}|${r.topic}`);
    const blocker = r.pubTheory >= NEED && r.pubPS >= NEED ? '-' : d ? (d.band === 'A' ? 'Import as DRAFT, human review, publish' : d.band === 'B' ? 'As band A, plus resolve flagged theory questions' : 'Not enough drafts') : 'No drafts on disk';
    L.push(`| ${r.course} | ${r.topic} | ${r.pubTheory} | ${r.pubPS} | ${r.dbDraft} | ${r.dbUnverified} | ${r.dbRejected} | ${r.dbOutsideOutline} | ${d ? `${d.draftTheory} / ${d.draftProblemSolving}` : '0 / 0'} | ${d ? `${d.outlineUnconfirmed} / ${d.ambiguous} / ${d.thinAnswers}` : '-'} | ${status(r)} | ${blocker} |`);
  }
  const courses = [...new Set(rows.map((r) => r.course))];
  L.push('', '## By course', '', '| Course | Topics | Ready for students | Published theory | Published problem-solving |', '|---|---|---|---|---|',
    ...courses.map((c) => { const t = rows.filter((r) => r.course === c); return `| ${c} | ${t.length} | ${t.filter((r) => r.pubTheory >= NEED && r.pubPS >= NEED).length} | ${t.reduce((a, r) => a + r.pubTheory, 0)} | ${t.reduce((a, r) => a + r.pubPS, 0)} |`; }), '',
    '## What it takes to publish (nothing below was done)', '',
    '1. **Approval to import** the draft questions into the database as DRAFT (they are not there today).',
    '2. **A human reviewer** who is not the author checks each question (stem, outline, solution, rubric, difficulty), including the outline-unconfirmed ones. See `QUESTION_REVIEW_WORKFLOW.md`.',
    '3. **A way to verify in the app:** a second account, or the audited verifier exception. The author can never verify their own question; neither a second account nor the exception exists or was enabled.',
    '4. **Explicit publication** of each topic\'s complete 5 + 5 set.', '');
  const out = path.join(__dirname, '..', '..', 'docs', 'topic-exam', 'FINAL_TEST_AVAILABILITY_REPORT.md');
  if (!process.argv.includes('--no-write') && envArg === '.env') fs.writeFileSync(out, L.join('\n'));
  // --json-out <file>: the per-topic database counts for other READ-ONLY tools (content-drafts/final-test/buildInventory.cjs)
  const jsonOut = process.argv.includes('--json-out') ? process.argv[process.argv.indexOf('--json-out') + 1] : null;
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ database: db, generated: new Date().toISOString(), latestMigration: migrations, topics: rows.map(({ topicId: _id, ...r }) => r) }, null, 1));
  console.log(JSON.stringify({ database: db, latestMigration: migrations, bankTables: tablesPresent, ...totals, drafts: drafts.length }));
  if (!process.argv.includes('--no-write') && envArg === '.env') console.log('written', path.relative(path.join(__dirname, '..', '..'), out));
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
