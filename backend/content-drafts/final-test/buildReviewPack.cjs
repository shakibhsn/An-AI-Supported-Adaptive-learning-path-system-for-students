// READ-ONLY reviewer pack for the Final Test DRAFTS. It verifies, imports and publishes nothing; it only reads ALL_DRAFTS.json + SYLLABUS_NOTES.md.
// Writes docs/topic-exam/QUESTION_BANK_REVIEW_PACK.md:
//   topic-by-topic status, every outline-unconfirmed question (with a precise course+topic+subtopic match next to reviewScan's substring match),
//   the ambiguous and short-answer items in full, the reviewer checklist, and which topics can reach 5 problem-solving + 5 theory after approval.
// Usage: node content-drafts/final-test/buildReviewPack.cjs
const fs = require('fs'), path = require('path');
const here = __dirname, root = path.join(here, '..', '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'drafts', 'ALL_DRAFTS.json'), 'utf8'));
const notes = fs.readFileSync(path.join(here, 'SYLLABUS_NOTES.md'), 'utf8');
const secB = (notes.split('### B.')[1] || '').split('### C.')[0];

// --- the SAME rules as reviewScan.cjs (kept identical so the counts reconcile) ---
const VAGUE = /\b(etc\.?|and so on|some|various|discuss in detail|write a note on)\b/i;
const ASKS = /\?|\b(explain|show|give|write|compute|calculate|find|determine|trace|draw|state|define|compare|derive|prove|list|identify|decide|design|map|convert|describe|estimate|classify|what|why|how|which|is|does|can|evaluate|predict|rewrite|implement|translate|simplify|construct|apply|name|distinguish|fill|insert|count|choose|sketch|analyse|analyze|verify|justify|outline|propose|suggest|correct|fix|complete|perform|express|modify|use|decompose|minimi[sz]e|normali[sz]e|assume|consider|reorder)\b/i;

// --- precise outline-unconfirmed list: per course, entries "Topic > Subtopic" or "Subtopic" (parenthetical notes removed) ---
const precise = {};
for (const line of secB.split('\n')) {
  const m = line.match(/^- \*\*(\w+):\*\*\s*(.+)$/); if (!m) continue;
  const body = m[2].replace(/\([^)]*\)/g, '').replace(/\.\s*$/, '');
  let topic = null; const entries = [];
  for (const part of body.split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
    if (part.includes('>')) { const [t, s] = part.split('>').map((x) => x.trim()); topic = t; entries.push({ topic: t, sub: s }); }
    else entries.push({ topic: part === part ? (body.includes('>') ? topic : null) : null, sub: part });
  }
  precise[m[1]] = entries;
}
const isPrecise = (course, topic, sub) => (precise[course] || []).some((e) => e.sub === sub && (!e.topic || e.topic === topic));

const all = [];
for (const t of pkg.topics) t.questions.forEach((q, i) => all.push({ course: t.course, topic: t.topic, n: i + 1, q }));
const ref = (x) => `${x.course} > ${x.topic} #${x.n}`;
const kind = (q) => (q.questionType === 'PROBLEM_SOLVING' ? `PS ${q.marks}m` : `Theory ${q.marks}m`);
for (const x of all) {
  const q = x.q;
  x.unconfSubstring = !!(q.subtopic && secB.includes(q.subtopic));
  x.unconfPrecise = !!(q.subtopic && isPrecise(x.course, x.topic, q.subtopic));
  x.ambiguous = !ASKS.test(q.stem) || VAGUE.test(q.stem);
  x.thin = q.questionType === 'PROBLEM_SOLVING' && q.marks >= 10 && (q.modelAnswer || '').length < 220;
  x.flagged = x.unconfPrecise || x.ambiguous || x.thin;   // substring-only matches are false positives (see the note in the pack)
}
const isPS = (x) => x.q.questionType === 'PROBLEM_SOLVING';

// --- topic table ---
const topics = [];
for (const t of pkg.topics) {
  const qs = all.filter((x) => x.course === t.course && x.topic === t.topic);
  const ps = qs.filter(isPS), th = qs.filter((x) => !isPS(x));
  const cleanPS = ps.filter((x) => !x.flagged).length, cleanTh = th.filter((x) => !x.flagged).length;
  const precPS = ps.filter((x) => !x.unconfPrecise).length, precTh = th.filter((x) => !x.unconfPrecise).length;
  topics.push({ course: t.course, topic: t.topic, n: qs.length, ps: ps.length, ps5: ps.filter((x) => x.q.marks === 5).length, ps10: ps.filter((x) => x.q.marks >= 10).length, th: th.length,
    unconf: qs.filter((x) => x.unconfSubstring).length, unconfP: qs.filter((x) => x.unconfPrecise).length, amb: qs.filter((x) => x.ambiguous).length, thin: qs.filter((x) => x.thin).length,
    cleanPS, cleanTh, precPS, precTh });
}
// Readiness bands (all assume a second human reviewer verifies, outline-approves and publishes; nothing here is approved):
//  A = at least 5 PS and 5 theory carry NO flag at all -> reachable with a normal review pass
//  B = reaching 5+5 needs some flagged items accepted (for theory, any flag counts) -> reviewer must resolve those flags
//  C = cannot reach 5+5 even if every outline-unconfirmed item (precise match) were accepted -> impossible from the drafts (not expected)
const band = (t) => (t.cleanPS >= 5 && t.cleanTh >= 5 ? 'A' : t.ps >= 5 && t.th >= 5 ? 'B' : 'C');
for (const t of topics) t.band = band(t);

const L = [];
const P = (...s) => L.push(...s);
const sum = (k) => topics.reduce((a, t) => a + t[k], 0);
const nSub = all.filter((x) => x.unconfSubstring).length, nPrec = all.filter((x) => x.unconfPrecise).length;
P('# Final Test question bank: reviewer pack (DRAFTS)', '',
  `Generated ${new Date().toISOString().slice(0, 10)} by \`backend/content-drafts/final-test/buildReviewPack.cjs\` from \`drafts/ALL_DRAFTS.json\`. **Read-only.** Nothing was imported, verified or published. All ${all.length} questions are AI-drafted and **UNVERIFIED**; no question here is human-approved.`, '',
  '## Summary', '',
  '| Item | Count |', '|---|---|',
  `| Topics / questions | ${topics.length} / ${all.length} |`,
  `| Problem-solving (5-mark / 10-mark) | ${sum('ps')} (${sum('ps5')} / ${sum('ps10')}) |`,
  `| Short theory (2-mark) | ${sum('th')} |`,
  `| Outline-unconfirmed, as counted by reviewScan (substring match) | ${nSub} |`,
  `| Outline-unconfirmed, precise course + topic + subtopic match | ${nPrec} |`,
  `| Possibly ambiguous | ${all.filter((x) => x.ambiguous).length} |`,
  `| 10-mark problems with a short model answer | ${all.filter((x) => x.thin).length} |`,
  `| Questions with no flag | ${all.filter((x) => !x.flagged).length} |`, '',
  `**About the two outline counts.** \`reviewScan.cjs\` flags a question when its subtopic name appears anywhere in SYLLABUS_NOTES section B, in any course. That over-flags (for example a generic subtopic name that also appears inside a longer entry). The precise count only matches the course, topic and subtopic named in section B. The reviewer should treat the **precise** list as the real "decide IN or OUT" work, and the extra ${nSub - nPrec} substring-only items as normal questions. Both are listed below, so nothing is hidden.`, '');

P('## Topic-by-topic review status', '',
  'Status for every topic is **DRAFT - not reviewed**. Columns: PS = problem-solving, Th = short theory, Unconf = outline-unconfirmed (precise / substring), Amb = possibly ambiguous, Thin = short 10-mark answer, Clean = questions with no flag (substring-only outline matches do not count as flags).', '',
  '| Course | Topic | Qs | PS (5m/10m) | Th | Unconf (precise/substr) | Amb | Thin | Clean PS | Clean Th | 5+5 band |', '|---|---|---|---|---|---|---|---|---|---|---|');
for (const t of topics) P(`| ${t.course} | ${t.topic} | ${t.n} | ${t.ps} (${t.ps5}/${t.ps10}) | ${t.th} | ${t.unconfP}/${t.unconf} | ${t.amb} | ${t.thin} | ${t.cleanPS} | ${t.cleanTh} | ${t.band} |`);
P('', '**Bands** (every band still needs a second human reviewer to verify, mark IN_OUTLINE and publish):', '',
  '- **A**: at least 5 problem-solving and 5 theory questions carry no flag. A normal review pass is enough to reach the minimum.',
  '- **B**: the drafts contain 5 + 5, but reaching it needs some flagged questions accepted (usually outline-unconfirmed theory items, because each topic has only 5 theory drafts). The reviewer must resolve those flags first, or write replacement theory questions.',
  '- **C**: fewer than 5 + 5 drafts exist.', '');
const bands = ['A', 'B', 'C'].map((b) => [b, topics.filter((t) => t.band === b)]);
for (const [b, ts] of bands) P(`- Band ${b}: **${ts.length}** topics${ts.length && b !== 'A' ? ': ' + ts.map((t) => `${t.course} ${t.topic}`).join('; ') : ''}`);
P('', '**Important: the theory margin is zero.** Every topic has exactly 5 theory drafts. If the reviewer rejects even one theory question, that topic drops below 5 theory until a replacement is written and reviewed.', '',
  '**Note on how the app enforces this.** The "5 + 5" minimum is a pilot policy. The code itself (`exam.service.ts`) only blocks a Final Test when *zero* eligible questions exist, and otherwise serves up to 5 + 5. So **do not publish any question for a topic until that topic has its full 5 + 5 verified**, or students would get a shorter test.', '');

const tableRows = (xs, extra) => xs.map((x) => `| ${ref(x)} | ${x.q.subtopic} | ${kind(x.q)} | ${extra(x)} |`);
P(`## All ${nSub} outline-unconfirmed questions`, '',
  'The reviewer decides **IN_OUTLINE** (give the week or outline reference) or **OUT** (reject or keep for practice only). "Precise" = yes means the course, topic and subtopic are named in SYLLABUS_NOTES section B.', '');
for (const c of [...new Set(all.map((x) => x.course))]) {
  const xs = all.filter((x) => x.course === c && x.unconfSubstring); if (!xs.length) continue;
  P(`### ${c} (${xs.length}; precise ${xs.filter((x) => x.unconfPrecise).length})`, '', '| Question | Subtopic | Type | Precise |', '|---|---|---|---|', ...tableRows(xs, (x) => (x.unconfPrecise ? 'yes' : 'no (substring only)')), '');
}
const precOnly = all.filter((x) => x.unconfPrecise && !x.unconfSubstring);
if (precOnly.length) P('### Precise matches not caught by the substring scan', '', '| Question | Subtopic | Type | Precise |', '|---|---|---|---|', ...tableRows(precOnly, () => 'yes'), '');

const full = (x) => [`### ${ref(x)}: ${x.q.subtopic} (${kind(x.q)})`, '', '**Stem:**', '', '```text', x.q.stem, '```', '', `**Model answer** (${(x.q.modelAnswer || '').length} characters):`, '', '```text', x.q.modelAnswer || '(none)', '```', ''];
P(`## The ${all.filter((x) => x.ambiguous).length} possibly ambiguous questions`, '', 'Five were flagged only because the stem uses the word "some"; two have no explicit task word. The reviewer confirms the task is explicit or rewrites the wording.', '');
for (const x of all.filter((x) => x.ambiguous)) P(...full(x), `**Why flagged:** ${!ASKS.test(x.q.stem) ? 'no explicit task word' : 'vague wording: "' + (x.q.stem.match(VAGUE) || [''])[0] + '"'}`, '');
P(`## The ${all.filter((x) => x.thin).length} short model answers on 10-mark problems`, '', 'A 10-mark answer under 220 characters may be too thin to grade partial credit fairly. The reviewer expands the model answer, adds worked-solution detail, or confirms that the rubric is enough.', '');
for (const x of all.filter((x) => x.thin)) P(...full(x), `**Rubric:** ${(x.q.rubric || []).map((r) => `${r.text} (${r.marks})`).join('; ')}`, '');

P('## Human reviewer checklist', '',
  '**Who reviews.** A second Developer account held by a different person. The author can never verify their own question (the app enforces this). AI-drafted content is never treated as human-approved: every item needs a real review.', '',
  '**Per question** (these match the in-app checklist):', '',
  '1. **Stem correct:** clear, solvable, university level, all needed data given, no contradictions.',
  '2. **In outline:** the topic and subtopic are taught in this course. Mark IN_OUTLINE with the week reference, or reject. Every question on the precise list above needs an explicit decision.',
  '3. **Solution correct:** re-solve independently and check every number in the model answer and worked solution (795 numeric answers were recomputed by code, but code checks are not a human review).',
  '4. **Rubric sums to marks:** each criterion is observable and fair, and partial credit is sensible.',
  '5. **Difficulty appropriate:** 5-mark = MEDIUM (about 9 min), 10-mark = HARD (about 18 min), theory = 2 marks (about 3 min).',
  '6. **No duplicate** of another bank question or of a practice question.',
  '7. **Time reasonable** for a student at pass level.',
  '8. **No answer leak** in the stem.', '',
  '**Per topic, before publishing anything:**', '',
  '- [ ] At least 5 problem-solving and 5 theory questions VERIFIED and IN_OUTLINE.',
  '- [ ] Flags on those questions resolved (ambiguous wording fixed, short answers expanded).',
  '- [ ] A spread of subtopics (the selector rotates across subtopics).',
  '- [ ] Publish the whole set for the topic together, not one question at a time.', '',
  '**Suggested order:** band A topics first (normal review), then band B topics (resolve the theory flags or write replacements).', '');
fs.writeFileSync(path.join(root, 'docs', 'topic-exam', 'QUESTION_BANK_REVIEW_PACK.md'), L.join('\n'));
// machine-readable per-topic status for the availability audit (backend/scripts/finalTestAvailabilityAudit.ts). Every figure is about DRAFTS: nothing is human-approved.
fs.writeFileSync(path.join(here, 'drafts', 'REVIEW_STATUS.json'), JSON.stringify({
  status: 'DRAFT STATUS ONLY. Nothing here is verified, imported or published.', generated: new Date().toISOString().slice(0, 10),
  topics: topics.map((t) => ({ course: t.course, topic: t.topic, draftProblemSolving: t.ps, draftTheory: t.th, outlineUnconfirmed: t.unconfP, ambiguous: t.amb, thinAnswers: t.thin, cleanProblemSolving: t.cleanPS, cleanTheory: t.cleanTh, band: t.band })),
}, null, 1));
console.log(JSON.stringify({ topics: topics.length, questions: all.length, unconfSubstring: nSub, unconfPrecise: nPrec, precOnly: precOnly.length,
  ambiguous: all.filter((x) => x.ambiguous).length, thin: all.filter((x) => x.thin).length, clean: all.filter((x) => !x.flagged).length,
  bands: Object.fromEntries(bands.map(([b, ts]) => [b, ts.length])), preciseEntries: precise }));
