/**
 * Builds the UNVERIFIED worked-solution DRAFT files and a summary. Content only: no database, no network, nothing under src/ is touched.
 * Run from backend/:  node content-drafts/build.cjs
 * Inputs : src/data/courses/<c>/assessment.json (read-only) + content-drafts/<c>/src_*.json (hand-authored drafts, matched by index + question prefix)
 * Outputs: content-drafts/<c>/workedSolutions.draft.json  and  content-drafts/DRAFT_SUMMARY.json
 * These drafts are NOT loaded by the application. Promotion into src/data (and any later publication) is a separate, reviewed step.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'src', 'data', 'courses');
const STATUS = 'UNVERIFIED. DRAFT drafted by the AI assistant; NOT reviewed or approved by an instructor. Not loaded by the application; not VERIFIED; not PUBLISHED.';

function splitMarks(concepts, total) {
  let items = concepts.slice();
  if (items.length > total) { items = items.slice(0, total - 1).concat([items.slice(total - 1).join('; ')]); }
  const n = items.length, base = Math.floor(total / n), rem = total % n;
  return items.map((c, idx) => ({ criterion: c, marks: base + (idx < rem ? 1 : 0) }));
}

const summary = { generatedBy: 'content-drafts/build.cjs', status: 'ALL DRAFTS ARE UNVERIFIED (none VERIFIED, none PUBLISHED, none imported)', courses: {} };
let problems = 0;
for (const c of ['os', 'ca', 'dbms']) {
  const a = JSON.parse(fs.readFileSync(path.join(root, c, 'assessment.json'), 'utf8'));
  const list = Array.isArray(a) ? a : Object.values(a).flat();
  const ps = list.filter((q) => q.questionType === 'PROBLEM_SOLVING');
  const dir = path.join(__dirname, c);
  const srcFiles = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^src_.*\.json$/.test(f)).sort() : [];
  const byIdx = new Map();
  for (const f of srcFiles) for (const e of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) {
    if (byIdx.has(e.i)) { console.log(`DUPLICATE index ${e.i} in ${c}/${f}`); problems++; }
    byIdx.set(e.i, e);
  }
  const out = {}; const byTopic = {}; const issues = [];
  ps.forEach((q, i) => {
    const t = (byTopic[q.topic] = byTopic[q.topic] || { questions: 0, drafted: 0 });
    t.questions++;
    const e = byIdx.get(i);
    if (!e) return;
    if (!q.question.startsWith(e.k)) { issues.push(`index ${i}: question prefix mismatch`); return; }
    if (!Array.isArray(e.steps) || e.steps.length < 3 || e.steps.some((s) => typeof s !== 'string' || s.trim().length < 15)) { issues.push(`index ${i}: needs >=3 real steps`); return; }
    if (!e.explanation || e.explanation.length < 30 || !e.example || e.example.length < 10) { issues.push(`index ${i}: missing explanation/example`); return; }
    const criteria = splitMarks(q.expectedConcepts || [], q.maxScore || 5);
    const sum = criteria.reduce((s, x) => s + x.marks, 0);
    if (sum !== (q.maxScore || 5)) { issues.push(`index ${i}: marks ${sum} != ${q.maxScore}`); return; }
    t.drafted++;
    const entry = { status: 'UNVERIFIED', subtopic: q.subtopic, topic: q.topic, difficulty: q.difficulty, maxScore: q.maxScore, explanation: e.explanation, steps: e.steps, example: e.example };
    if (e.answer) entry.answer = e.answer;
    entry.markingCriteria = criteria;
    entry.markingNote = 'Marks are awarded per criterion for a correct and explained point; partial credit within a criterion is at the marker\'s discretion. Criteria come from the question\'s existing expectedConcepts.';
    if (e.reviewerNote) entry.reviewerNote = e.reviewerNote;
    out[q.question] = entry;
  });
  if (issues.length) { problems += issues.length; console.log(`${c}: ${issues.length} issue(s)\n  ` + issues.join('\n  ')); }
  const extra = [...byIdx.keys()].filter((i) => i < 0 || i >= ps.length);
  if (extra.length) { problems++; console.log(`${c}: draft indexes outside the question list: ${extra.join(',')}`); }
  const drafted = Object.keys(out).length;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'workedSolutions.draft.json'), JSON.stringify({ _status: STATUS, solutions: out }, null, 2) + '\n');
  summary.courses[c.toUpperCase()] = {
    problemSolvingQuestions: ps.length, drafted, remaining: ps.length - drafted,
    completion: ps.length ? Math.round((drafted / ps.length) * 100) + '%' : 'n/a',
    state: drafted === ps.length ? 'DRAFT COMPLETE (UNVERIFIED, awaiting review)' : drafted ? 'DRAFT IN PROGRESS' : 'NOT STARTED',
    byTopic, numericAnswersGiven: Object.values(out).filter((x) => x.answer).length,
  };
}
summary.totalProblemSolving = Object.values(summary.courses).reduce((s, x) => s + x.problemSolvingQuestions, 0);
summary.totalDrafted = Object.values(summary.courses).reduce((s, x) => s + x.drafted, 0);
fs.writeFileSync(path.join(__dirname, 'DRAFT_SUMMARY.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.courses).map(([k, v]) => [k, `${v.drafted}/${v.problemSolvingQuestions} ${v.state}`])), null, 1));
console.log(`total drafted ${summary.totalDrafted}/${summary.totalProblemSolving}; issues ${problems}`);
process.exit(problems ? 1 : 0);
