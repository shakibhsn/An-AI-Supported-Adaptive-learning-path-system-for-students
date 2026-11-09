// READ-ONLY review aid for the Final Test DRAFTS (never verifies or publishes anything). Flags items a human reviewer should look at first:
//  - near-duplicate stems within a course (word-trigram Jaccard >= 0.45), also across topics;
//  - possibly ambiguous stems (no explicit ask, vague wording, missing data in calculation questions);
//  - estimated time outliers vs marks; very short model answers for 10-mark items;
//  - questions whose subtopic is "outline-unconfirmed" (listed in SYLLABUS_NOTES.md section B) -> the reviewer decides IN/OUT of outline.
// Usage: node content-drafts/final-test/reviewScan.cjs  (writes docs/topic-exam/QUESTION_BANK_REVIEW_FLAGS.md)
const fs = require('fs'), path = require('path');
const here = __dirname, root = path.join(here, '..', '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'drafts', 'ALL_DRAFTS.json'), 'utf8'));
const norm = (s) => s.toLowerCase().replace(/```[\s\S]*?```/g, ' code ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const grams = (s) => { const w = norm(s).split(' '); const g = new Set(); for (let i = 0; i + 2 < w.length; i++) g.add(w.slice(i, i + 3).join(' ')); return g; };
const jac = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };
const notes = fs.existsSync(path.join(here, 'SYLLABUS_NOTES.md')) ? fs.readFileSync(path.join(here, 'SYLLABUS_NOTES.md'), 'utf8') : '';
const secB = (notes.split('### B.')[1] || '').split('### C.')[0];

const all = [];
for (const t of pkg.topics) t.questions.forEach((q, i) => all.push({ course: t.course, topic: t.topic, n: i + 1, q, g: grams(q.stem) }));
const dup = [];
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
  const a = all[i], b = all[j]; if (a.course !== b.course) continue;
  const s = jac(a.g, b.g); if (s >= 0.45) dup.push({ s, a, b });
}
const VAGUE = /\b(etc\.?|and so on|some|various|discuss in detail|write a note on)\b/i;
const ASKS = /\?|\b(explain|show|give|write|compute|calculate|find|determine|trace|draw|state|define|compare|derive|prove|list|identify|decide|design|map|convert|describe|estimate|classify|what|why|how|which|is|does|can|evaluate|predict|rewrite|implement|translate|simplify|construct|apply|name|distinguish|fill|insert|count|choose|sketch|analyse|analyze|verify|justify|outline|propose|suggest|correct|fix|complete|perform|express|modify|use|decompose|minimi[sz]e|normali[sz]e|assume|consider|reorder)\b/i;
const amb = [], time = [], thin = [], unconfirmed = [];
for (const x of all) {
  const { q } = x;
  if (!ASKS.test(q.stem) || VAGUE.test(q.stem)) amb.push(x);
  const perMark = q.expectedMinutes / q.marks;
  if (perMark < 1 || perMark > 2.4) time.push(x);
  if (q.questionType === 'PROBLEM_SOLVING' && q.marks >= 10 && (q.modelAnswer || '').length < 220) thin.push(x);
  if (q.subtopic && secB.includes(q.subtopic)) unconfirmed.push(x);
}
const ref = (x) => `${x.course} > ${x.topic} #${x.n} (${x.q.subtopic}, ${x.q.marks}m)`;
const L = ['# Question bank: human-review flags (DRAFTS)', '', `Generated ${new Date().toISOString().slice(0, 10)} by \`backend/content-drafts/final-test/reviewScan.cjs\`. Read-only: this flags items for a human reviewer. It verifies and publishes nothing.`, '',
  `Scanned ${all.length} draft questions in ${pkg.topics.length} topics.`, '',
  '| Flag | Count | What the reviewer should do |', '|---|---|---|',
  `| Near-duplicate stems (same course, trigram similarity >= 0.45) | ${dup.length} | Keep one, or make sure they test different things |`,
  `| Possibly ambiguous wording (no explicit task word or vague phrase) | ${amb.length} | Make the task explicit |`,
  `| Estimated time outside 1.0-2.4 min per mark | ${time.length} | Confirm the time |`,
  `| 10-mark problem with a short model answer (< 220 chars) | ${thin.length} | Expand the answer or the rubric |`,
  `| Subtopic not confirmed by the course outline | ${unconfirmed.length} | Decide IN or OUT of outline before publishing |`, '',
  '## Near-duplicates', '', ...(dup.length ? dup.sort((a, b) => b.s - a.s).map((d) => `- ${d.s.toFixed(2)}: ${ref(d.a)} vs ${ref(d.b)}`) : ['None found.']), '',
  '## Possibly ambiguous', '', ...(amb.length ? amb.map((x) => `- ${ref(x)}: "${x.q.stem.replace(/\s+/g, ' ').slice(0, 110)}..."`) : ['None found.']), '',
  '## Time outliers', '', ...(time.length ? time.map((x) => `- ${ref(x)}: ${x.q.expectedMinutes} min for ${x.q.marks} marks`) : ['None found.']), '',
  '## Short model answers on 10-mark problems', '', ...(thin.length ? thin.map((x) => `- ${ref(x)}`) : ['None found.']), '',
  '## Outline-unconfirmed subtopics (count by course)', '', ...Object.entries(unconfirmed.reduce((m, x) => ((m[x.course] = (m[x.course] || 0) + 1), m), {})).map(([c, n]) => `- ${c}: ${n} questions`), ''];
fs.writeFileSync(path.join(root, 'docs', 'topic-exam', 'QUESTION_BANK_REVIEW_FLAGS.md'), L.join('\n'));
console.log(JSON.stringify({ scanned: all.length, nearDuplicates: dup.length, ambiguous: amb.length, timeOutliers: time.length, thinAnswers: thin.length, outlineUnconfirmed: unconfirmed.length }));
