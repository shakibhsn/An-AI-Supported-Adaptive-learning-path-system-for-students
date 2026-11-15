/**
 * Topic FINAL TEST draft import. DRY RUN by default (a READ ONLY transaction: nothing can be written).
 *
 *   npx tsx scripts/importFinalTestDrafts.ts                                   # dry run on backend/.env; writes docs/topic-exam/QUESTION_IMPORT_DRY_RUN_REPORT.md
 *   npx tsx scripts/importFinalTestDrafts.ts --env=.env.test                    # dry run on minova_test (report not written)
 *   npx tsx scripts/importFinalTestDrafts.ts --apply --confirm-db=<db> --approved-for-db=<db> --author-email=<developer email> --topics="CA:Pipelining;DBMS:SQL" [--only-clean]
 *   npx tsx scripts/importFinalTestDrafts.ts --apply ... --all [--only-clean]   # every importable draft (still needs both database flags)
 *
 * --apply needs the owner's explicit approval (--approved-for-db must name the connected database), an EXISTING DEVELOPER / ADMIN account as the author
 * (never created here), and an explicit selection (--topics or --all). Imported questions are UNVERIFIED / DRAFT / outline UNKNOWN with an UNVERIFIED
 * model solution: NOTHING is verified or published, and the author can never verify them. Idempotent: a second run skips what exists.
 * Never used for, and never touches, the practice questions. Prints no credentials.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
const envArg = process.argv.find((a) => a.startsWith('--env='))?.slice(6) || '.env';
dotenv.config({ path: path.join(__dirname, '..', envArg), override: true });
import { PrismaClient } from '@prisma/client';
import { prismaSql } from '../src/services/v2/sql';
import { planDraftImport, applyDraftImport, DraftPackage, InventoryFlags, Plan, PlanRow } from '../src/services/v2/finalTestDraftImport.service';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const flag = (n: string) => process.argv.includes(`--${n}`);
const draftsDir = path.join(__dirname, '..', 'content-drafts', 'final-test', 'drafts');

(async () => {
  const prisma = new PrismaClient();
  const pkg = JSON.parse(fs.readFileSync(path.join(draftsDir, 'ALL_DRAFTS.json'), 'utf8')) as DraftPackage;
  const invFile = path.join(draftsDir, 'INVENTORY.json');
  const inventory: InventoryFlags = {};
  if (fs.existsSync(invFile)) for (const q of JSON.parse(fs.readFileSync(invFile, 'utf8')).questions) inventory[q.id] = { qualityFlags: q.qualityFlags, topicLevelDecision: !!q.outline.topicLevelDecision, subtopicUnconfirmed: !!q.outline.subtopicUnconfirmed };
  const db = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d as string;
  const apply = flag('apply');

  if (!apply) {
    let plan!: Plan;
    await prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); plan = await planDraftImport(prismaSql(tx as any), pkg, inventory); }, { timeout: 120000 });
    console.log(JSON.stringify({ database: db, mode: 'DRY RUN (read only)', ...plan.summary }));
    if (envArg === '.env' && !flag('no-write')) { writeReport(db, plan); console.log('written docs/topic-exam/QUESTION_IMPORT_DRY_RUN_REPORT.md'); }
    await prisma.$disconnect(); return;
  }

  // ---- APPLY (needs the owner's approval) ----
  const stop = (m: string): never => { throw new Error('REFUSING: ' + m); };
  if (arg('confirm-db') !== db) stop(`--confirm-db must equal the connected database "${db}"`);
  if (/prod|live/i.test(db)) stop('production-looking database name');
  if (arg('approved-for-db') !== db) stop(`writing to "${db}" needs --approved-for-db=${db} (the owner's explicit approval)`);
  const sel = arg('topics');
  if (!sel && !flag('all')) stop('choose what to import: --topics="COURSE:Topic;COURSE:Topic" or --all');
  const email = (arg('author-email') || '').trim().toLowerCase();
  const u = ((await prisma.$queryRawUnsafe(`SELECT u.id, r.role FROM "User" u LEFT JOIN "UserRole" r ON r."userId"=u.id WHERE lower(u.email)=$1`, email)) as any[])[0];
  if (!u) stop('no account with that email (an account is never created here)');
  if (u.role !== 'DEVELOPER' && u.role !== 'ADMIN') stop('the author account has no DEVELOPER/ADMIN role');
  const sql = prismaSql(prisma as any);
  const plan = await planDraftImport(sql, pkg, inventory);
  const wanted = sel ? new Set(sel.split(';').map((s) => s.trim()).filter(Boolean)) : null;
  const only = (r: PlanRow) => (!wanted || wanted.has(`${r.course}:${r.topic}`)) && (!flag('only-clean') || (r.qualityFlags === 0 && !r.needsOutlineDecision));
  const rep = await applyDraftImport(sql, { id: u.id, role: u.role }, pkg, plan, { only });
  console.log(JSON.stringify({ database: db, mode: 'APPLY', author: 'existing ' + u.role + ' account', considered: rep.considered, created: rep.created, skipped: rep.skipped, failed: rep.failed }));
  await prisma.$disconnect();
})().catch((e) => { console.error(e.message); process.exitCode = 1; });

function writeReport(db: string, plan: Plan) {
  const s = plan.summary; const rows = plan.rows;
  const topics = [...new Map(rows.map((r) => [`${r.course}|${r.topic}`, { course: r.course, topic: r.topic }])).values()];
  const L: string[] = [];
  L.push('# Final Test question import: dry-run report', '',
    `Generated ${new Date().toISOString().slice(0, 10)} by \`backend/scripts/importFinalTestDrafts.ts\` against \`${db}\`, inside a **READ ONLY transaction**. **Nothing was imported, verified or published.**`, '',
    'It predicts, question by question, what a real import would do. It uses the same validation and the same per-course duplicate fingerprint as the question bank\'s own `createQuestion`, checks the course and topic references against the database, and compares each draft with the practice questions of its topic.', '',
    '## Summary', '', '| Item | Count |', '|---|---|',
    `| Drafts in the package | ${s.total} |`,
    `| **Could be imported as DRAFT** | **${s.IMPORTABLE || 0}** |`,
    `| Rejected: invalid (fails the question bank\'s validation) | ${s.INVALID || 0} |`,
    `| Rejected: missing required fields (incl. a model answer for the grader) | ${s.MISSING_FIELDS || 0} |`,
    `| Rejected: unknown course / unknown topic | ${(s.UNKNOWN_COURSE || 0)} / ${(s.UNKNOWN_TOPIC || 0)} |`,
    `| Duplicates: already in the bank / repeated in the package / identical to a practice question | ${s.DUPLICATE_IN_BANK || 0} / ${s.DUPLICATE_IN_PACKAGE || 0} / ${s.DUPLICATE_OF_PRACTICE || 0} |`,
    `| Close to a practice question (similarity >= 0.6; check for answer leakage) | ${s.similarToPractice || 0} |`,
    `| Outline decision pending (topic or subtopic) | ${s.needsOutlineDecision || 0} |`,
    `| Carry a quality flag (outline, wording, short answer) | ${s.withQualityFlags || 0} |`,
    `| **Require human review after import** | **${s.requireHumanReview || 0}** (every importable draft) |`, '',
    '**How an import would land:** every question UNVERIFIED, DRAFT (not published), outline UNKNOWN, with its model answer stored as an UNVERIFIED solution, audited as `QUESTION_CREATE`, authored by the importing account (which can then never verify it). **Students see none of it** until a different reviewer verifies it, marks it IN_OUTLINE and someone publishes it. Practice questions, assessment questions, historical attempts and course / topic rows are not touched; the import only inserts new question rows.', '',
    '## By topic', '', '| Course | Topic | Importable theory | Importable problem-solving | Not importable | Outline decision pending | Close to practice |', '|---|---|---:|---:|---:|---:|---:|');
  for (const t of topics) {
    const r = rows.filter((x) => x.course === t.course && x.topic === t.topic);
    const imp = r.filter((x) => x.status === 'IMPORTABLE');
    L.push(`| ${t.course} | ${t.topic} | ${imp.filter((x) => x.kind === 'theory').length} | ${imp.filter((x) => x.kind === 'problem-solving').length} | ${r.length - imp.length} | ${r.filter((x) => x.needsOutlineDecision).length} | ${r.filter((x) => x.similarToPractice !== null).length} |`);
  }
  const bad = rows.filter((r) => r.status !== 'IMPORTABLE');
  L.push('', '## Not importable', '', bad.length ? '| Question | Status | Why |\n|---|---|---|\n' + bad.map((r) => `| ${r.id} | ${r.status} | ${r.problems.join('; ')} |`).join('\n') : 'None: every draft passes validation and resolves to an existing course and topic.', '',
    '## Close to a practice question', '', rows.filter((r) => r.similarToPractice !== null).length
      ? '| Question | Similarity | Note |\n|---|---|---|\n' + rows.filter((r) => r.similarToPractice !== null).map((r) => `| ${r.id} | ${r.similarToPractice} | reviewer: make sure it does not reveal a practice answer |`).join('\n') : 'None found.', '',
    '## The controlled import (NOT run; each step needs your approval)', '',
    '1. Take a fresh backup and restore-check (`BACKUP_AND_RECOVERY_READINESS.md`).',
    '2. Import a small, decided set first, for example the clean questions of one Group A topic:', '',
    '```bash', 'cd backend',
    `npx tsx scripts/importFinalTestDrafts.ts --apply --confirm-db=${db} --approved-for-db=${db} --author-email=<the existing Developer's email> --topics="DBMS:Normalization" --only-clean`, '```', '',
    '3. Re-run the dry run: the imported questions now show as `DUPLICATE_IN_BANK` (proving idempotence), and the availability audit still shows 0 eligible (they are drafts).',
    '4. A **different** reviewer verifies, sets the outline (IN with the week) and verifies the solution; then someone publishes the complete 5 + 5 set of the topic.',
    '5. Repeat per topic or group.', '',
    '**Rollback of an import** (nothing is published, so no student sees anything): archive the imported questions in the Developer console (they stay in the history), or restore the backup taken in step 1 into a scratch database and compare. The import never deletes or changes an existing row.', '');
  fs.writeFileSync(path.join(__dirname, '..', '..', 'docs', 'topic-exam', 'QUESTION_IMPORT_DRY_RUN_REPORT.md'), L.join('\n'));
}
