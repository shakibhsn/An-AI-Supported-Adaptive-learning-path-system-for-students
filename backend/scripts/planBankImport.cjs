/**
 * DRY RUN ONLY. Shows what importing the existing question bank (assessment.json, Problem-Solving and Short-Answer questions) into
 * ExamQuestion/ExamQuestionVersion would produce. Reads files, writes one report, connects to NO database and imports NOTHING.
 * Every imported version would start UNVERIFIED / DRAFT / outline UNKNOWN. Run from backend/: node scripts/planBankImport.cjs
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..', 'src', 'data', 'courses');
const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
const MIN_UNIT = 0.5;
function rubricFrom(concepts, marks) {
  let items = (concepts || []).filter((c) => String(c).trim().length >= 5);
  const maxCrit = Math.floor(marks / MIN_UNIT);
  if (items.length > maxCrit) items = items.slice(0, maxCrit - 1).concat([items.slice(maxCrit - 1).join('; ')]);
  if (!items.length) return null;
  const units = marks / MIN_UNIT, base = Math.floor(units / items.length), extra = units % items.length;
  return items.map((c, i) => ({ id: 'c' + (i + 1), text: String(c), marks: (base + (i < extra ? 1 : 0)) * MIN_UNIT }));
}
const out = { generated: new Date().toISOString().slice(0, 10), courses: {}, totals: { questions: 0, ok: 0, problems: 0 } };
const problems = [];
for (const c of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) {
  const a = JSON.parse(fs.readFileSync(path.join(root, c, 'assessment.json'), 'utf8'));
  const syl = JSON.parse(fs.readFileSync(path.join(root, c, 'syllabus.json'), 'utf8'));
  const topicNames = new Set((syl.topics || []).map((t) => t.name));
  const list = (Array.isArray(a) ? a : Object.values(a).flat()).filter((q) => q.questionType === 'PROBLEM_SOLVING' || q.questionType === 'SHORT_ANSWER');
  const seen = new Map(); const r = { PROBLEM_SOLVING: 0, SHORT_ANSWER: 0, rubricOk: 0, noConcepts: 0, duplicates: 0, topicNotInSyllabus: 0, marksUnexpected: 0, merged: 0, withWorkedSolution: 0 };
  let sol = {}; try { sol = JSON.parse(fs.readFileSync(path.join(root, c, 'workedSolutions.json'), 'utf8')).solutions || {}; } catch {}
  for (const q of list) {
    r[q.questionType]++; out.totals.questions++;
    const marks = q.maxScore || (q.questionType === 'PROBLEM_SOLVING' ? 5 : 2);
    if (marks !== (q.questionType === 'PROBLEM_SOLVING' ? 5 : 2)) { r.marksUnexpected++; problems.push(`${c}: ${q.questionType} with ${marks} marks: "${q.question.slice(0, 60)}"`); }
    const rub = rubricFrom(q.expectedConcepts, marks);
    if (!rub) { r.noConcepts++; problems.push(`${c}: no usable expectedConcepts: "${q.question.slice(0, 60)}"`); continue; }
    if ((q.expectedConcepts || []).length > rub.length) r.merged++;
    if (Math.abs(rub.reduce((s, x) => s + x.marks, 0) - marks) > 1e-9) { problems.push(`${c}: rubric does not sum: "${q.question.slice(0, 60)}"`); continue; }
    const h = crypto.createHash('sha256').update(norm(q.question)).digest('hex');
    if (seen.has(h)) { r.duplicates++; problems.push(`${c}: duplicate text of "${seen.get(h).slice(0, 60)}"`); continue; }
    seen.set(h, q.question);
    if (!topicNames.has(q.topic)) r.topicNotInSyllabus++;
    if (sol[q.question]) r.withWorkedSolution++;
    r.rubricOk++; out.totals.ok++;
  }
  out.courses[c.toUpperCase()] = r;
}
out.totals.problems = problems.length;
let md = `# Bank import DRY RUN (nothing imported; no database touched)\nGenerated ${out.generated} by \`scripts/planBankImport.cjs\`. It shows what loading the existing Problem-Solving and Short-Answer bank into \`ExamQuestion\`/\`ExamQuestionVersion\` would create. Every imported version would be **UNVERIFIED, DRAFT, outline UNKNOWN**: importing grants no trust. MCQ and coding questions are not part of Course Exam v1.\n\nRubric rule: one criterion per existing \`expectedConcepts\` entry; the question's marks are split in 0.5-mark units (extra units to the first criteria); if there are more concepts than 0.5-mark units, the trailing concepts are merged into the last criterion. Criterion text is the instructor-visible concept; no keywords are invented (the model plus human review judges meaning; keyword scoring is only a provisional fallback until instructors add keywords).\n\n| Course | Problem-solving | Short-answer | Rubric OK | No usable concepts | Duplicates | Unexpected marks | Concept lists merged | Topic not in syllabus.json | With draft solution |\n|---|---|---|---|---|---|---|---|---|---|\n` + Object.entries(out.courses).map(([k, r]) => `| ${k} | ${r.PROBLEM_SOLVING} | ${r.SHORT_ANSWER} | ${r.rubricOk} | ${r.noConcepts} | ${r.duplicates} | ${r.marksUnexpected} | ${r.merged} | ${r.topicNotInSyllabus} | ${r.withWorkedSolution} |`).join('\n') + `\n\nTotals: ${out.totals.questions} questions, ${out.totals.ok} would import cleanly, ${out.totals.problems} problems.\n\n## Problems found\n${problems.length ? problems.slice(0, 80).map((p) => '- ' + p).join('\n') : 'None.'}\n\n## What a real import would also need (not done)\n- A \`Topic.id\` per question (the bank stores topic *names*; mapping by name within the course, 100% match required, otherwise stop).\n- \`legacyPracticeQuestionId\` from \`PracticeQuestion\` rows for traceability (the live database ids; needs a read of the real database).\n- Your approval to import; migrations M4a applied first. The \`workedSolution\` drafts stay outside \`src/\` and are NOT attached by this plan.\n`;
fs.writeFileSync(path.join(__dirname, '..', '..', 'docs', 'topic-exam', 'BANK_IMPORT_DRYRUN.md'), md);
console.log(JSON.stringify(out.totals), '\n' + Object.entries(out.courses).map(([k, r]) => `${k}: ok ${r.rubricOk}/${r.PROBLEM_SOLVING + r.SHORT_ANSWER}, dup ${r.duplicates}, noConcepts ${r.noConcepts}, merged ${r.merged}, notInSyllabus ${r.topicNotInSyllabus}`).join('\n'));
