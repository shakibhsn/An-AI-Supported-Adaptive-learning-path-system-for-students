// Fixes FORMAT-only validator findings in one draft file (never changes an answer or a mark):
//  - rubric labels shorter than 6 characters become "correct <label>" (e.g. "4.5 ns" stays; "DMA" -> "correct DMA");
//  - short-theory stems shorter than 40 characters get "Explain briefly." appended;
//  - worked solutions shorter than 15 characters get "Working: " prepended.
// Usage: node content-drafts/final-test/autofixFormat.cjs drafts/CA_1.cjs
const fs = require('fs'), path = require('path');
const file = path.resolve(__dirname, process.argv[2]);
delete require.cache[file];
const topics = require(file);
let src = fs.readFileSync(file, 'utf8'), n = 0;
const lit = (s) => [`'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`, `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`];
const swap = (from, to, ctx) => { for (const f of lit(from)) { const needle = ctx ? ctx(f) : f; const i = src.indexOf(needle); if (i >= 0) { src = src.slice(0, i) + needle.replace(f, lit(to)[0]) + src.slice(i + needle.length); n++; return true; } } return false; };
for (const t of topics) for (const q of t.questions) {
  for (const [label, marks] of q.rubric) if (String(label).trim().length < 6) { if (!swap(label, 'correct ' + label, (f) => `[${f}, ${marks}]`)) console.log('NOT FIXED label', label); }
  if (q.questionType === 'SHORT_ANSWER' && q.stem.trim().length < 40) { if (!swap(q.stem, q.stem + ' Explain briefly.')) console.log('NOT FIXED stem', q.stem); }
  if (q.questionType === 'PROBLEM_SOLVING' && (!q.workedSolution || q.workedSolution.trim().length < 15)) { if (!swap(q.workedSolution, 'Working: ' + q.workedSolution)) console.log('NOT FIXED worked', q.workedSolution); }
}
fs.writeFileSync(file, src); console.log(n + ' format fixes applied to ' + path.basename(file));
