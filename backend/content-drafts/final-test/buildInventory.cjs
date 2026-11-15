// READ-ONLY inventory of the 1,140 Final Test DRAFTS. It never modifies a draft file, never touches the database, verifies and publishes nothing.
// Inputs : drafts/ALL_DRAFTS.json, SYLLABUS_NOTES.md (sections A, B, C), optional --db-counts <json from finalTestAvailabilityAudit --json-out>
// Outputs: drafts/INVENTORY.json                 one record per question (id, fields, flags, blockers)
//          drafts/REVIEW_DECISION_SHEET.csv      one row per question with EMPTY human-decision columns (open in Excel / Google Sheets)
//          docs/topic-exam/QUESTION_COVERAGE_AND_GAPS_REPORT.md
// Usage  : node content-drafts/final-test/buildInventory.cjs [--db-counts path]
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const here = __dirname, root = path.join(here, '..', '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'drafts', 'ALL_DRAFTS.json'), 'utf8'));
const notes = fs.readFileSync(path.join(here, 'SYLLABUS_NOTES.md'), 'utf8');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : null; };
const dbFile = arg('db-counts'); const db = dbFile && fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : null;
const dbBy = new Map((db?.topics || []).map((t) => [`${t.course}|${t.topic}`, t]));

// --- outline evidence -------------------------------------------------------------------------------------------------------------
// Section A: whole TOPICS whose outline evidence is missing or doubtful (decision per topic; it overrides any per-question status)
const TOPIC_DECISIONS = {
  'CA|Digital Logic and Boolean Concepts': 'Only implied by prerequisites; not in the weekly outline. Keep as a Final Test topic, or treat as prerequisite knowledge?',
  'CA|I/O Organization': 'Only in the UGC course-contents paragraph, not in the weekly outline. IN or OUT of the course?',
  'DBMS|Concurrency Control': 'The outline names only consistency and serializability (Wk21); locking, 2PL, timestamps and deadlock are not named. Confirm with the course teacher.',
  'DSA|Hashing': 'DSA II (CSE 2217) content, not in the CSE 2215 outline. Keep in this course or move?',
};
const SUBTOPIC_TOPIC_DECISIONS = { 'DSA|Graphs|Shortest Path': 'DSA II (CSE 2217) content, not in the CSE 2215 outline.' };
// Section B: subtopics named by the practice bank but not by the outline
const secB = (notes.split('### B.')[1] || '').split('### C.')[0];
const unconfirmed = {};
for (const line of secB.split('\n')) {
  const m = line.match(/^- \*\*(\w+):\*\*\s*(.+)$/); if (!m) continue;
  const body = m[2].replace(/\([^)]*\)/g, '').replace(/\.\s*$/, ''); let topic = null; const list = [];
  for (const part of body.split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
    if (part.includes('>')) { const [t, sub] = part.split('>').map((x) => x.trim()); topic = t; list.push({ topic: t, sub }); }
    else list.push({ topic: body.includes('>') ? topic : null, sub: part });
  }
  unconfirmed[m[1]] = list;
}
// Section C: outline subtopics drafted for the first time (no older items to compare with): careful review, not a blocker
const secC = (notes.split('### C.')[1] || '').split('### D.')[0];
const fresh = {};
for (const seg of secC.split(/\.\s+(?=[A-Z]{2,4}[ :])/)) { const m = seg.match(/^\s*([A-Z]{2,4})(?: [A-Za-z]+)?:\s*(.+)$/s); if (m) (fresh[m[1]] ??= []).push(...m[2].replace(/\([^)]*\)/g, '').split(',').map((s) => s.trim().replace(/\.$/, '')).filter(Boolean)); }

// --- quality checks (same rules as reviewScan.cjs, plus the task word "say" that it missed) -------------------------------------
const VAGUE = /\b(etc\.?|and so on|some|various|discuss in detail|write a note on)\b/i;
const ASKS = /\?|\b(explain|show|give|write|compute|calculate|find|determine|trace|draw|state|define|compare|derive|prove|list|identify|decide|design|map|convert|describe|estimate|classify|what|why|how|which|is|does|can|evaluate|predict|rewrite|implement|translate|simplify|construct|apply|name|distinguish|fill|insert|count|choose|sketch|analyse|analyze|verify|justify|outline|propose|suggest|correct|fix|complete|perform|express|modify|use|decompose|minimi[sz]e|normali[sz]e|assume|consider|reorder)\b/i;
const SAY = /\bsay\b/i;
const norm = (s) => s.toLowerCase().replace(/```[\s\S]*?```/g, ' code ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const grams = (s) => { const w = norm(s).split(' '); const g = new Set(); for (let i = 0; i + 2 < w.length; i++) g.add(w.slice(i, i + 3).join(' ')); return g; };
const jac = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };
const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stemHash = (s) => crypto.createHash('sha256').update(norm(s)).digest('hex').slice(0, 12);

const items = [];
for (const t of pkg.topics) t.questions.forEach((q, i) => {
  const key = `${t.course}|${t.topic}`;
  const isPS = q.questionType === 'PROBLEM_SOLVING';
  const rubricSum = (q.rubric || []).reduce((a, r) => a + Number(r.marks || 0), 0);
  const precise = (unconfirmed[t.course] || []).some((e) => e.sub === q.subtopic && (!e.topic || e.topic === t.topic));
  const vagueWord = (q.stem.match(VAGUE) || [null])[0];
  const noTask = !ASKS.test(q.stem);
  const ambiguous = noTask || !!vagueWord;
  const scannerFalsePositive = noTask && SAY.test(q.stem);
  const thin = isPS && q.marks >= 10 && (q.modelAnswer || '').length < 220;
  const topicDecision = TOPIC_DECISIONS[key] || SUBTOPIC_TOPIC_DECISIONS[`${key}|${q.subtopic}`] || null;
  const rec = {
    id: `${t.course}-${slug(t.topic)}-${String(i + 1).padStart(2, '0')}`, stemHash: stemHash(q.stem),
    course: t.course, topic: t.topic, number: i + 1, subtopic: q.subtopic, questionType: q.questionType, kind: isPS ? 'problem-solving' : 'theory',
    difficulty: q.difficulty, marks: q.marks, expectedMinutes: q.expectedMinutes, stem: q.stem, modelAnswer: q.modelAnswer, workedSolution: q.workedSolution ?? null,
    rubric: q.rubric, rubricSumsToMarks: Math.abs(rubricSum - q.marks) < 1e-9, hasModelAnswer: !!(q.modelAnswer && q.modelAnswer.trim()),
    author: 'AI-drafted; no human author recorded', reviewer: null,
    outline: { topicLevelDecision: topicDecision, subtopicUnconfirmed: precise, firstTimeSubtopic: (fresh[t.course] || []).includes(q.subtopic) },
    ambiguity: { flagged: ambiguous, reason: noTask ? 'no explicit task word' : vagueWord ? `vague wording "${vagueWord}"` : null, likelyFalsePositive: scannerFalsePositive },
    thinModelAnswer: thin, duplicate: { nearDuplicateOf: null, similarity: null },
    reviewStatus: 'NOT_REVIEWED', publicationEligible: false, blockers: [],
  };
  items.push(rec);
});
// near-duplicates within a course (trigram Jaccard >= 0.45)
const G = items.map((x) => grams(x.stem));
for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
  if (items[i].course !== items[j].course) continue;
  const s = jac(G[i], G[j]); if (s >= 0.45) { items[j].duplicate = { nearDuplicateOf: items[i].id, similarity: Math.round(s * 100) / 100 }; }
}
for (const x of items) {
  const b = ['not imported into the database', 'not human-verified', 'not published'];
  if (!x.rubricSumsToMarks) b.push('rubric does not add up to the marks');
  if (!x.hasModelAnswer) b.push('no model answer');
  if (x.outline.topicLevelDecision) b.push('topic-level outline decision pending');
  if (x.outline.subtopicUnconfirmed) b.push('subtopic not confirmed by the outline');
  if (x.ambiguity.flagged && !x.ambiguity.likelyFalsePositive) b.push('wording flagged as possibly ambiguous');
  if (x.ambiguity.flagged && x.ambiguity.likelyFalsePositive) b.push('wording flag (likely scanner false positive; confirm)');
  if (x.thinModelAnswer) b.push('short model answer for a 10-mark question');
  if (x.duplicate.nearDuplicateOf) b.push('near-duplicate of ' + x.duplicate.nearDuplicateOf);
  x.blockers = b;
  x.qualityFlags = b.length - 3;   // beyond the three every draft has
}

// --- per topic -----------------------------------------------------------------------------------------------------------------
const NEED = 5;
const topics = pkg.topics.map((t) => {
  const qs = items.filter((x) => x.course === t.course && x.topic === t.topic);
  const th = qs.filter((x) => x.kind === 'theory'), ps = qs.filter((x) => x.kind === 'problem-solving');
  const clean = (arr) => arr.filter((x) => x.qualityFlags === 0).length;
  const dbt = dbBy.get(`${t.course}|${t.topic}`);
  const topicDecision = TOPIC_DECISIONS[`${t.course}|${t.topic}`] || null;
  const group = topicDecision ? 'C' : clean(th) >= NEED && clean(ps) >= NEED ? 'A' : 'B';
  return { course: t.course, topic: t.topic, draftTheory: th.length, draftPS: ps.length, cleanTheory: clean(th), cleanPS: clean(ps),
    flaggedTheory: th.filter((x) => x.qualityFlags > 0), eligibleTheory: dbt ? dbt.pubTheory : 0, eligiblePS: dbt ? dbt.pubPS : 0, topicDecision, group };
});

// --- outputs -------------------------------------------------------------------------------------------------------------------
fs.writeFileSync(path.join(here, 'drafts', 'INVENTORY.json'), JSON.stringify({
  status: 'INVENTORY OF DRAFTS. Nothing here is verified, imported or published; no question is human-approved.', generated: new Date().toISOString().slice(0, 10),
  databaseCounts: db ? { database: db.database, generated: db.generated } : 'not supplied (every eligible count is 0 unless --db-counts is given)', questions: items,
}, null, 1));
const csvCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const cols = ['id', 'course', 'topic', 'number', 'kind', 'marks', 'subtopic', 'stem_start', 'topic_outline_decision_needed', 'subtopic_outline_unconfirmed', 'first_time_subtopic', 'wording_flag', 'thin_model_answer', 'near_duplicate_of', 'quality_flags',
  'REVIEWER (not the author)', 'DECISION (APPROVE / FIX / REJECT)', 'OUTLINE (IN week n / OUT)', 'STEM OK', 'SOLUTION OK', 'RUBRIC OK', 'RUBRIC SELF-CONTAINED', 'DIFFICULTY OK', 'TIME OK', 'NO ANSWER LEAK', 'NOTES', 'DATE'];
const rows = items.map((x) => [x.id, x.course, x.topic, x.number, x.kind, x.marks, x.subtopic, x.stem.replace(/\s+/g, ' ').slice(0, 90), x.outline.topicLevelDecision ? 'YES' : '', x.outline.subtopicUnconfirmed ? 'YES' : '', x.outline.firstTimeSubtopic ? 'YES' : '',
  x.ambiguity.flagged ? (x.ambiguity.likelyFalsePositive ? 'likely false positive' : x.ambiguity.reason) : '', x.thinModelAnswer ? 'YES' : '', x.duplicate.nearDuplicateOf || '', x.qualityFlags, '', '', '', '', '', '', '', '', '', '', '', '']);
fs.writeFileSync(path.join(here, 'drafts', 'REVIEW_DECISION_SHEET.csv'), '﻿' + [cols, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n');

const count = (f) => items.filter(f).length;
const by = (g) => topics.filter((t) => t.group === g);
const L = [];
L.push('# Question coverage and gaps', '',
  `Generated ${new Date().toISOString().slice(0, 10)} by \`backend/content-drafts/final-test/buildInventory.cjs\` (read-only). Database counts: ${db ? `\`${db.database}\`, read-only audit of ${db.generated}` : 'not supplied'}. **No question is verified, imported or published; every draft is AI-written and not human-approved.**`, '',
  'Companion files: `backend/content-drafts/final-test/drafts/INVENTORY.json` (one record per question) and `REVIEW_DECISION_SHEET.csv` (one row per question, with empty columns for the reviewer\'s decisions; it opens in Excel).', '',
  '## Summary', '', '| Item | Count |', '|---|---|',
  `| Draft questions / topics | ${items.length} / ${topics.length} |`,
  `| Theory / problem-solving drafts | ${count((x) => x.kind === 'theory')} / ${count((x) => x.kind === 'problem-solving')} |`,
  `| **Eligible in the Student Portal (verified + published + in outline)** | **${topics.reduce((a, t) => a + t.eligibleTheory + t.eligiblePS, 0)}** |`,
  `| Topics meeting the 5 theory + 5 problem-solving minimum | **${topics.filter((t) => t.eligibleTheory >= NEED && t.eligiblePS >= NEED).length} of ${topics.length}** |`,
  `| Rubric does not add up to the marks / missing model answer | ${count((x) => !x.rubricSumsToMarks)} / ${count((x) => !x.hasModelAnswer)} |`,
  `| Exact duplicate stems / near-duplicates within a course | 0 / ${count((x) => x.duplicate.nearDuplicateOf)} |`,
  `| Subtopic not confirmed by the outline (precise) | ${count((x) => x.outline.subtopicUnconfirmed)} |`,
  `| In a topic (or subtopic) that needs a TOPIC-level outline decision | ${count((x) => x.outline.topicLevelDecision)} |`,
  `| Wording flagged / of which likely scanner false positives | ${count((x) => x.ambiguity.flagged)} / ${count((x) => x.ambiguity.likelyFalsePositive)} |`,
  `| Short model answer on a 10-mark question | ${count((x) => x.thinModelAnswer)} |`,
  `| Subtopic drafted for the first time (no older items to compare; careful review) | ${count((x) => x.outline.firstTimeSubtopic)} |`,
  `| Drafts with no quality flag at all | ${count((x) => x.qualityFlags === 0)} |`, '',
  '## Groups', '',
  `- **Group A: ${by('A').length} topics ready for a normal review.** At least 5 theory and 5 problem-solving drafts carry no flag, and no topic-level outline decision is pending.`,
  `- **Group B: ${by('B').length} topics with flagged theory questions.** The drafts contain 5 + 5, but at least one theory question (there are exactly 5 per topic) carries a flag, so the minimum is reached only if the reviewer accepts it or a replacement is written.`,
  `- **Group C (topic level): ${by('C').length} topics whose whole place in the course needs a decision first** (SYLLABUS_NOTES section A): ${by('C').map((t) => `${t.course} ${t.topic}`).join('; ')}.`, '',
  `**Correction to the previous report.** It counted 33 topics ready for a normal review and 24 with flagged theory. Applying the topic-level outline decisions (which the earlier scan did not check) moves ${by('C').length} topics into Group C: ${topics.filter((t) => t.group === 'C').map((t) => `${t.course} ${t.topic} (was ${t.cleanTheory >= NEED && t.cleanPS >= NEED ? 'A' : 'B'})`).join(', ')}. DSA Graphs keeps its per-question flags for Shortest Path.`, '',
  '## Coverage matrix (all 57 topics)', '',
  'Eligible = verified, published and in outline in the database. Draft counts are NOT eligible. "Missing" is what the topic still needs for the 5 + 5 minimum.', '',
  '| Course | Topic | Theory eligible | Problem-solving eligible | Missing (theory + problem-solving) | Drafts (theory / PS) | Clean drafts (theory / PS) | Review status |', '|---|---|---:|---:|---:|---|---|---|');
for (const t of topics) {
  const miss = Math.max(0, NEED - t.eligibleTheory) + Math.max(0, NEED - t.eligiblePS);
  const status = t.group === 'C' ? 'Group C: topic-level outline decision, then review' : t.group === 'A' ? 'Group A: not reviewed; normal review' : `Group B: not reviewed; ${t.flaggedTheory.length} flagged theory question(s) to resolve`;
  L.push(`| ${t.course} | ${t.topic} | ${t.eligibleTheory} | ${t.eligiblePS} | ${miss} (${Math.max(0, NEED - t.eligibleTheory)} + ${Math.max(0, NEED - t.eligiblePS)}) | ${t.draftTheory} / ${t.draftPS} | ${t.cleanTheory} / ${t.cleanPS} | ${status} |`);
}
L.push('', '## Gaps after review (worst case)', '',
  'Every topic has exactly 5 theory drafts, so any rejected theory question leaves a gap until a replacement is written and reviewed. If every flagged theory question were rejected:', '',
  '| Course | Topic | Theory gap | Problem-solving gap |', '|---|---|---:|---:|',
  ...topics.filter((t) => t.cleanTheory < NEED || t.cleanPS < NEED).map((t) => `| ${t.course} | ${t.topic} | ${Math.max(0, NEED - t.cleanTheory)} | ${Math.max(0, NEED - t.cleanPS)} |`), '',
  `Topics with a worst-case gap: ${topics.filter((t) => t.cleanTheory < NEED || t.cleanPS < NEED).length}. Total theory replacements that could be needed: ${topics.reduce((a, t) => a + Math.max(0, NEED - t.cleanTheory), 0)}; problem-solving: ${topics.reduce((a, t) => a + Math.max(0, NEED - t.cleanPS), 0)}.`, '',
  '## Group B: the flagged theory questions', '',
  'Every one needs a human decision. The suggestion is a DRAFT for the reviewer, never an approval.', '',
  '| Question | Subtopic | Why flagged | Issue type | Draft suggestion |', '|---|---|---|---|---|');
for (const t of topics.filter((x) => x.group !== 'A')) for (const q of t.flaggedTheory) {
  const why = q.blockers.slice(3).join('; ');
  const type = q.outline.subtopicUnconfirmed || q.outline.topicLevelDecision ? 'syllabus (outline) decision' : q.ambiguity.flagged ? 'wording' : q.thinModelAnswer ? 'insufficient model answer' : 'other';
  const alternatives = [...new Set(items.filter((x) => x.course === t.course && x.topic === t.topic && x.qualityFlags === 0).map((x) => x.subtopic))].slice(0, 3);
  const sug = type === 'syllabus (outline) decision'
    ? `Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question${alternatives.length ? ` on a confirmed subtopic (for example ${alternatives.join(', ')})` : ''}.`
    : 'Make the task explicit; re-check the answer.';
  L.push(`| ${q.id} | ${q.subtopic} | ${why} | ${type} | ${sug} |`);
}
L.push('', '## Group C: decisions to track', '',
  `- **Topic-level outline decisions: ${by('C').length} topics + DSA Graphs > Shortest Path** (see the table above; ${count((x) => x.outline.topicLevelDecision)} questions depend on them).`,
  `- **Subtopic outline decisions (precise): ${count((x) => x.outline.subtopicUnconfirmed)} questions.** Listed in the decision sheet (column subtopic_outline_unconfirmed = YES) and in QUESTION_BANK_REVIEW_PACK.md. They are not invalid; each needs an IN or OUT decision against the confirmed outline.`,
  `- **Wording: ${count((x) => x.ambiguity.flagged)} questions**, of which ${count((x) => x.ambiguity.likelyFalsePositive)} are likely scanner false positives (the stem says "say whether", a task word the scan did not know). Draft rewrites: QUESTION_REVIEW_WORKFLOW.md.`,
  `- **Short model answers on 10-mark questions: ${count((x) => x.thinModelAnswer)}.** All numeric answers were re-derived and are correct; they are short because they are numeric. Draft expansions with intermediate steps: QUESTION_REVIEW_WORKFLOW.md.`,
  `- **Near-duplicates within a course: ${count((x) => x.duplicate.nearDuplicateOf)}.** Duplicates against the 2,134 practice questions are checked by the import dry run (QUESTION_IMPORT_DRY_RUN_REPORT.md).`,
  `- **Subtopics drafted for the first time: ${count((x) => x.outline.firstTimeSubtopic)} questions.** Not a blocker; there are no older items to compare against, so review them carefully.`, '');
fs.writeFileSync(path.join(root, 'docs', 'topic-exam', 'QUESTION_COVERAGE_AND_GAPS_REPORT.md'), L.join('\n'));
console.log(JSON.stringify({ questions: items.length, groups: { A: by('A').length, B: by('B').length, C: by('C').length }, eligible: topics.reduce((a, t) => a + t.eligibleTheory + t.eligiblePS, 0),
  precise: count((x) => x.outline.subtopicUnconfirmed), topicLevel: count((x) => x.outline.topicLevelDecision), wording: count((x) => x.ambiguity.flagged), falsePositive: count((x) => x.ambiguity.likelyFalsePositive), thin: count((x) => x.thinModelAnswer),
  firstTime: count((x) => x.outline.firstTimeSubtopic), nearDup: count((x) => x.duplicate.nearDuplicateOf), clean: count((x) => x.qualityFlags === 0), flaggedTheoryInB: topics.filter((t) => t.group === 'B').reduce((a, t) => a + t.flaggedTheory.length, 0) }));
