/**
 * Builds the course-exam question-bank IMPORT PACKAGE (files only). READ-ONLY on the database (SELECT of Course/Topic/PracticeQuestion ids);
 * writes backend/content-drafts/bank-import-package/<COURSE>.json and docs/topic-exam/BANK_IMPORT_PACKAGE_COVERAGE.md.
 * Imports NOTHING. Every item is a DRAFT: the loader (scripts/importBankPackage.ts) can only create UNVERIFIED / DRAFT / outline UNKNOWN questions.
 * Run from backend/: npx tsx scripts/buildBankImportPackage.ts
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/prisma';
import { validateRubric } from '../src/services/v2/rubric';
import { DEFAULT_RULES } from '../src/services/v2/courseExamConfig';
import { mulberry32, selectQuestions, PoolItem } from '../src/services/v2/courseExamSelection';

const root = path.join(__dirname, '..', 'src', 'data', 'courses');
const outDir = path.join(__dirname, '..', 'content-drafts', 'bank-import-package');
const MIN_UNIT = 0.5;
function rubricFrom(concepts: string[], marks: number) {
  let items = (concepts || []).filter((c) => String(c).trim().length >= 5);
  const maxCrit = Math.floor(marks / MIN_UNIT);
  if (items.length > maxCrit) items = items.slice(0, maxCrit - 1).concat([items.slice(maxCrit - 1).join('; ')]);
  if (!items.length) return null;
  const units = marks / MIN_UNIT, base = Math.floor(units / items.length), extra = units % items.length;
  return items.map((c, i) => ({ id: 'c' + (i + 1), text: String(c), marks: (base + (i < extra ? 1 : 0)) * MIN_UNIT }));
}
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const db = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  const courses = (await prisma.$queryRawUnsafe(`SELECT id, code FROM "Course"`)) as { id: string; code: string }[];
  const topics = (await prisma.$queryRawUnsafe(`SELECT id, "courseId", name FROM "Topic"`)) as { id: string; courseId: string; name: string }[];
  const pq = (await prisma.$queryRawUnsafe(`SELECT id, "courseId", "topicId", question FROM "PracticeQuestion" WHERE "questionType" IN ('PROBLEM_SOLVING','SHORT_ANSWER')`)) as { id: string; courseId: string; topicId: string; question: string }[];
  let md = `# Course-exam question bank - import package coverage (files only; NOTHING imported)\nGenerated from \`${db}\` by a read-only query (ids only) and the course \`assessment.json\` files. Every item is a **draft**: it can only be loaded as UNVERIFIED / DRAFT / outline UNKNOWN, with no model solution attached. Coverage below assumes the questions were later VERIFIED and PUBLISHED (what the exam selector would see); it does not make them so.\n\nRules simulated: default exam (24 problem-solving x 5 + 16 short theory x 2), pool depth 2, all topics of the course, 200 random selections.\n\n| Course | Problem solving | Short theory | Topics | Matched legacy ids | Problems | Needed (2x depth) PS/SA | Shortages over 200 selections | Per-topic PS supply (min-max) |\n|---|---|---|---|---|---|---|---|---|\n`;
  const summary: string[] = [];
  for (const code of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) {
    const course = courses.find((c) => c.code.toLowerCase() === code); if (!course) { md += `| ${code.toUpperCase()} | course not found | | | | | | | |\n`; continue; }
    const a = JSON.parse(fs.readFileSync(path.join(root, code, 'assessment.json'), 'utf8'));
    const list = (Array.isArray(a) ? a : Object.values(a).flat() as any[]).filter((q: any) => q.questionType === 'PROBLEM_SOLVING' || q.questionType === 'SHORT_ANSWER');
    const tps = topics.filter((t) => t.courseId === course.id);
    const items: any[] = [], problems: string[] = []; const seen = new Set<string>(); let matched = 0;
    for (const q of list) {
      const marks = q.questionType === 'PROBLEM_SOLVING' ? 5 : 2;
      const topic = tps.find((t) => t.name === q.topic);
      if (!topic) { problems.push(`topic not found: ${q.topic}`); continue; }
      const rubric = rubricFrom(q.expectedConcepts, marks);
      if (!rubric || validateRubric(rubric, marks).length) { problems.push(`bad rubric: ${q.question.slice(0, 50)}`); continue; }
      const h = norm(q.question); if (seen.has(h)) { problems.push(`duplicate: ${q.question.slice(0, 50)}`); continue; } seen.add(h);
      const legacy = pq.find((p) => p.courseId === course.id && p.topicId === topic.id && norm(p.question) === h);
      if (legacy) matched++;
      items.push({ courseId: course.id, courseCode: course.code, topicId: topic.id, topicName: topic.name, subtopic: q.subtopic ?? null, questionType: q.questionType, difficulty: q.difficulty || 'MEDIUM', marks, expectedMinutes: marks === 5 ? 3.5 : 1.5, stem: q.question, rubric, expectedConcepts: q.expectedConcepts || [], legacyPracticeQuestionId: legacy ? legacy.id : null });
    }
    fs.writeFileSync(path.join(outDir, course.code + '.json'), JSON.stringify({ status: 'UNVERIFIED_DRAFTS', course: course.code, count: items.length, items }, null, 1));
    // coverage simulation
    const pool: PoolItem[] = items.map((it, i) => ({ versionId: 'v' + i, questionId: 'q' + i, topicId: it.topicId, questionType: it.questionType, marks: it.marks, stemHash: 'h' + i, expectedMinutes: it.expectedMinutes }));
    const tids = tps.map((t) => t.id); let short = 0;
    for (let s = 1; s <= 200; s++) if (selectQuestions(pool, DEFAULT_RULES, tids, new Set(), mulberry32(s)).shortages.length) short++;
    const ps = items.filter((i) => i.questionType === 'PROBLEM_SOLVING'), sa = items.filter((i) => i.questionType === 'SHORT_ANSWER');
    const per = tps.map((t) => ps.filter((i) => i.topicId === t.id).length); const perSa = tps.map((t) => sa.filter((i) => i.topicId === t.id).length);
    md += `| ${course.code} | ${ps.length} | ${sa.length} | ${tps.length} | ${matched}/${items.length} | ${problems.length} | 48 / 32 | ${short}/200 | PS ${Math.min(...per)}-${Math.max(...per)}, SA ${Math.min(...perSa)}-${Math.max(...perSa)} |\n`;
    if (problems.length) md += `\n<!-- ${course.code} problems: ${problems.slice(0, 5).join(' | ')} -->\n`;
    summary.push(`${course.code}: ${items.length} items, matched ${matched}, problems ${problems.length}, shortage runs ${short}/200`);
  }
  md += `\nFiles: \`backend/content-drafts/bank-import-package/<COURSE>.json\` (UNVERIFIED drafts, ids only, no secrets). Loader: \`scripts/importBankPackage.ts\` (dry run by default; needs separate approval, the v2 tables, and an existing Developer account as author).\n`;
  fs.writeFileSync(path.join(__dirname, '..', '..', 'docs', 'topic-exam', 'BANK_IMPORT_PACKAGE_COVERAGE.md'), md);
  console.log(summary.join('\n')); await prisma.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
