// READ-ONLY question-bank audit (SELECT only, inside READ ONLY transactions). Usage: node scripts/auditQuestionBank.cjs <dbname> [out.md]
// Credentials come from backend/.env and are never printed. Reports, per course and topic: practice questions by type, the Developer question bank
// (total / verified / published / eligible for the Topic Final Test), coding problems, missing types and insufficient coverage.
const fs = require('fs'), path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', 'node_modules', '@prisma', 'client'));
const env = Object.fromEntries(fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).filter((l) => /^DATABASE_URL=/.test(l)).map((l) => [l.slice(0, 12), l.slice(13).replace(/^["']|["']$/g, '')]));
const u = new URL(env.DATABASE_URL); u.pathname = '/' + (process.argv[2] || 'studyguard');
const prisma = new PrismaClient({ datasources: { db: { url: u.toString() } } });
const q = (s) => prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return tx.$queryRawUnsafe(s); });
const MIN_PS = 5, MIN_SA = 5;      // the default Final Test distribution (problem solving 5, short answer / theory 5); coding 0 (no sandbox)
(async () => {
  const db = (await q('select current_database() d'))[0].d;
  const topics = await q(`select c.code, c.name as course, t.id, t.name as topic from "Topic" t join "Course" c on c.id=t."courseId" order by c.code, t.name`);
  const practice = await q(`select "topicId", "questionType", difficulty, count(*)::int n from "PracticeQuestion" where "isFollowUp"=false group by 1,2,3`);
  let bank = [], coding = [], bankOk = true;
  try {
    bank = await q(`select q."topicId", q."questionType", q.lifecycle, v."verificationStatus" vs, v."publicationStatus" ps, v."outlineStatus" os, (q."currentPublishedVersionId"=v.id) cur, count(*)::int n
      from "ExamQuestion" q join "ExamQuestionVersion" v on v."questionId"=q.id group by 1,2,3,4,5,6,7`);
  } catch (e) { bankOk = false; }
  try { coding = await q(`select "topicId", count(*)::int n from "CodingProblem" group by 1`); } catch (e) { /* table absent */ }
  const out = [`# Question bank audit - ${db} (read-only, ${new Date().toISOString().slice(0, 10)})`, '',
    'Final Test eligibility rule: an ACTIVE question of the topic whose CURRENT version is VERIFIED + PUBLISHED + IN_OUTLINE, of type PROBLEM_SOLVING or SHORT_ANSWER. Nothing else is ever served.',
    `Default Final Test distribution needs at least ${MIN_PS} problem-solving and ${MIN_SA} theory questions. Coding questions need a secure sandbox that does not exist yet, so none are eligible.`, '',
    '| Course | Topic | Practice (all levels) | by type | Bank total | Draft/unverified | Verified | Published | **Eligible PS** | **Eligible theory** | Coding problems | Status |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  const totals = { topics: 0, practice: 0, bank: 0, verified: 0, published: 0, ps: 0, sa: 0, ready: 0 };
  for (const t of topics) {
    const pr = practice.filter((r) => r.topicId === t.id), prN = pr.reduce((n, r) => n + r.n, 0);
    const byType = {}; pr.forEach((r) => { byType[r.questionType] = (byType[r.questionType] || 0) + r.n; });
    const b = bank.filter((r) => r.topicId === t.id), sum = (f) => b.filter(f).reduce((n, r) => n + r.n, 0);
    const total = sum(() => true), verified = sum((r) => r.vs === 'VERIFIED'), published = sum((r) => r.ps === 'PUBLISHED');
    const unver = sum((r) => r.vs !== 'VERIFIED');
    const el = (type) => sum((r) => r.questionType === type && r.lifecycle === 'ACTIVE' && r.vs === 'VERIFIED' && r.ps === 'PUBLISHED' && r.os === 'IN_OUTLINE' && r.cur);
    const ps = el('PROBLEM_SOLVING'), sa = el('SHORT_ANSWER'), cod = (coding.find((r) => r.topicId === t.id) || { n: 0 }).n;
    const missing = []; if (ps < MIN_PS) missing.push(`needs ${MIN_PS - ps} more problem-solving`); if (sa < MIN_SA) missing.push(`needs ${MIN_SA - sa} more theory`);
    const status = missing.length ? (ps + sa === 0 ? 'EMPTY - Final Test cannot be served' : 'INSUFFICIENT: ' + missing.join(', ')) : 'ready';
    totals.topics++; totals.practice += prN; totals.bank += total; totals.verified += verified; totals.published += published; totals.ps += ps; totals.sa += sa; if (!missing.length) totals.ready++;
    out.push(`| ${t.code} | ${t.topic} | ${prN} | ${Object.entries(byType).map(([k, v]) => k + ' ' + v).join(', ') || '-'} | ${total} | ${unver} | ${verified} | ${published} | ${ps} | ${sa} | ${cod} | ${status} |`);
  }
  out.push('', `**Totals:** ${totals.topics} topics; ${totals.practice} practice questions; ${totals.bank} bank question versions (${totals.verified} verified, ${totals.published} published); eligible Final Test questions: ${totals.ps} problem-solving + ${totals.sa} theory; topics ready for a Final Test: ${totals.ready} of ${totals.topics}.`);
  if (!bankOk) out.push('', '_The question-bank tables are not present in this database._');
  const text = out.join('\n'); if (process.argv[3]) fs.writeFileSync(process.argv[3], text + '\n'); console.log(text);
  await prisma.$disconnect();
})().catch((e) => { console.log('ERR ' + String(e.message).slice(0, 300)); process.exit(1); });
