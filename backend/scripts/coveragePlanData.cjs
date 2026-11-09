// READ-ONLY: collects, per live topic, the syllabus subtopics (backend/src/data/courses/<code>/syllabus.json) and the subtopics already used by the
// practice questions, and writes them to a JSON file for the coverage plan. SELECT only (READ ONLY transaction). Usage: node scripts/coveragePlanData.cjs <db> <out.json>
const fs = require('fs'), path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', 'node_modules', '@prisma', 'client'));
const line = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).find((l) => /^DATABASE_URL=/.test(l));
const u = new URL(line.slice(13).replace(/^["']|["']$/g, '').trim()); u.pathname = '/' + (process.argv[2] || 'studyguard');
const prisma = new PrismaClient({ datasources: { db: { url: u.toString() } } });
const norm = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
(async () => {
  const rows = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return {
      topics: await tx.$queryRawUnsafe(`select c.code, t.id, t.name from "Topic" t join "Course" c on c.id=t."courseId" order by c.code, t.name`),
      subs: await tx.$queryRawUnsafe(`select "topicId", subtopic, count(*)::int n from "PracticeQuestion" where subtopic is not null and "isFollowUp"=false group by 1,2 order by 1, n desc`),
    };
  });
  const out = rows.topics.map((t) => {
    let syl = null;
    try {
      const s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'courses', t.code.toLowerCase(), 'syllabus.json'), 'utf8'));
      const cand = (s.topics || []).find((x) => norm(x.name) === norm(t.name)) || (s.topics || []).find((x) => norm(x.name).includes(norm(t.name)) || norm(t.name).includes(norm(x.name)));
      if (cand) syl = { name: cand.name, unit: cand.unit || null, subtopics: cand.subtopicsFromOutline || cand.subtopics || [], needsSubtopics: cand.needsSubtopics || [], pendingVerification: cand.pendingVerification || [], weeks: cand.weeks || [], evidence: cand.evidence || [] };
    } catch { /* no syllabus file */ }
    return { course: t.code, topic: t.name, syllabus: syl, practiceSubtopics: rows.subs.filter((x) => x.topicId === t.id).map((x) => x.subtopic) };
  });
  fs.writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ topics: out.length, withSyllabusMatch: out.filter((x) => x.syllabus).length, withoutSyllabusMatch: out.filter((x) => !x.syllabus).map((x) => x.course + ': ' + x.topic) }, null, 1));
  await prisma.$disconnect();
})().catch((e) => { console.log('ERR ' + String(e.message).slice(0, 300)); process.exit(1); });
