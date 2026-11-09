/**
 * Validates every Topic Final Test DRAFT file against the coverage plan and writes the completion report.
 *   node content-drafts/final-test/validateDrafts.cjs [--report]
 * Checks per topic: >= 15 problem solving (exactly 9 x 5 marks + 6 x 10 marks) and >= 5 short theory (2 marks); every planned subtopic covered and no
 * unplanned subtopic; rubric criteria sum exactly to the marks and each criterion has text and positive marks; non-empty stem / model answer
 * (and worked solution for problem solving); minutes in range; no duplicate stems across the whole bank; every numeric check equal to its
 * independent computation. The DSA > Arrays pilot (DSA_Arrays.draft.json) is included in the counts.
 * --report writes docs/topic-exam/QUESTION_BANK_DRAFT_COMPLETION.md and drafts/ALL_DRAFTS.json (the import package; status DRAFT / UNVERIFIED).
 */
const fs = require('fs'), path = require('path');
const here = __dirname, root = path.join(here, '..', '..', '..');
const plan = JSON.parse(fs.readFileSync(path.join(here, 'plan.json'), 'utf8')).topics;
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const errors = []; const warn = [];
const all = [];
// pilot
const pilot = JSON.parse(fs.readFileSync(path.join(here, 'DSA_Arrays.draft.json'), 'utf8'));
all.push({ course: 'DSA', topic: 'Arrays', questions: pilot.questions.map((q) => ({ ...q, rubric: q.rubric.map((c) => [c.text, c.marks]), checks: null, pilot: true })) });
const dir = path.join(here, 'drafts');
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^[A-Z]+(_\d+)?\.cjs$/.test(x)).sort() : []) {
  const course = f.replace(/(_\d+)?\.cjs$/, '');
  for (const t of require(path.join(dir, f))) all.push({ course, topic: t.topic, questions: t.questions });
}
const eq = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)) : JSON.stringify(a) === JSON.stringify(b));
const stems = new Map();
for (const t of all) {
  const p = plan.find((x) => x.course === t.course && x.topic === t.topic);
  const where = t.course + ' > ' + t.topic;
  if (!p) { errors.push(where + ': topic is not in the coverage plan'); continue; }
  const ps = t.questions.filter((q) => q.questionType === 'PROBLEM_SOLVING'), sa = t.questions.filter((q) => q.questionType === 'SHORT_ANSWER');
  if (ps.length < 15) errors.push(`${where}: ${ps.length} problem-solving (need 15)`);
  if (ps.filter((q) => q.marks === 5).length !== 9 || ps.filter((q) => q.marks === 10).length !== 6) errors.push(`${where}: need 9 x 5-mark and 6 x 10-mark problem solving (have ${ps.filter((q) => q.marks === 5).length} / ${ps.filter((q) => q.marks === 10).length})`);
  if (sa.length < 5) errors.push(`${where}: ${sa.length} short theory (need 5)`);
  const planned = new Map(p.subtopics.map((s) => [norm(s.name), s.name]));
  const used = new Set(t.questions.map((q) => norm(q.subtopic)));
  for (const [k, name] of planned) if (!used.has(k)) errors.push(`${where}: planned subtopic "${name}" has no question`);
  for (const k of used) if (!planned.has(k)) errors.push(`${where}: subtopic "${k}" is not in the plan`);
  t.questions.forEach((q, i) => {
    const id = `${where} #${i + 1}`;
    const sum = q.rubric.reduce((n, c) => n + c[1], 0);
    if (Math.abs(sum - q.marks) > 1e-9) errors.push(`${id}: rubric sums to ${sum}, marks ${q.marks}`);
    if (q.rubric.some((c) => !c[0] || String(c[0]).trim().length < 6 || !(c[1] > 0))) errors.push(`${id}: a rubric criterion is empty or has no marks`);
    if (!q.stem || q.stem.trim().length < 40) errors.push(`${id}: stem too short`);
    if (!q.modelAnswer || q.modelAnswer.trim().length < 20) errors.push(`${id}: model answer missing`);
    if (q.questionType === 'PROBLEM_SOLVING' && (!q.workedSolution || q.workedSolution.trim().length < 15)) errors.push(`${id}: worked solution missing`);
    if (!(q.expectedMinutes >= 2 && q.expectedMinutes <= 25)) errors.push(`${id}: minutes ${q.expectedMinutes}`);
    if (q.questionType === 'PROBLEM_SOLVING' && q.marks === 10 && q.expectedMinutes < 12) errors.push(`${id}: a 10-mark item needs >= 12 minutes (complex)`);
    if (q.questionType === 'PROBLEM_SOLVING' && q.marks === 5 && (q.expectedMinutes < 5 || q.expectedMinutes >= 12)) errors.push(`${id}: a 5-mark item needs 5-11 minutes (moderate)`);
    const k = norm(q.stem); if (stems.has(k)) errors.push(`${id}: duplicate stem of ${stems.get(k)}`); else stems.set(k, id);
    if (q.checks) for (const [name, pair] of Object.entries(q.checks)) if (!Array.isArray(pair) || pair.length !== 2 || !eq(pair[0], pair[1])) errors.push(`${id}: numeric check "${name}" failed: stated ${JSON.stringify(pair && pair[0])} vs computed ${JSON.stringify(pair && pair[1])}`);
  });
}
const done = new Set(all.map((t) => t.course + '|' + t.topic));
const missing = plan.filter((p) => !done.has(p.course + '|' + p.topic)).map((p) => p.course + ' > ' + p.topic);
const total = all.reduce((n, t) => n + t.questions.length, 0), checks = all.reduce((n, t) => n + t.questions.reduce((m, q) => m + (q.checks ? Object.keys(q.checks).length : 0), 0), 0);
console.log(JSON.stringify({ topicsDrafted: all.length, topicsPlanned: plan.length, missingTopics: missing.length, questions: total, numericChecks: checks, errors: errors.length }));
errors.slice(0, 60).forEach((e) => console.log('ERROR: ' + e));
if (process.argv.includes('--report')) {
  const L = ['# Topic Final Test question bank - DRAFT completion report', '', `Generated by \`content-drafts/final-test/validateDrafts.cjs --report\` on ${new Date().toISOString().slice(0, 10)}.`, '',
    '**Status of every question below: DRAFT / UNVERIFIED / NOT PUBLISHED.** None is in any database. They become usable only after a Developer imports them as drafts (approval needed), a DIFFERENT Developer verifies each one with the checklist, marks it in the outline and publishes it explicitly.', '',
    `Totals: **${all.length} of ${plan.length} topics drafted, ${total} questions** (${all.reduce((n, t) => n + t.questions.filter((q) => q.questionType === 'PROBLEM_SOLVING').length, 0)} problem solving, ${all.reduce((n, t) => n + t.questions.filter((q) => q.questionType === 'SHORT_ANSWER').length, 0)} short theory), ${checks} numeric answers independently recomputed by the validator, validation errors: ${errors.length}.`, ''];
  if (missing.length) L.push('Topics not yet drafted: ' + missing.join('; '), '');
  L.push('## By course', '', '| Course | Topics | Problem solving (5 / 10 marks) | Short theory | Medium | Hard | Numeric checks |', '|---|---|---|---|---|---|---|');
  for (const c of [...new Set(all.map((t) => t.course))].sort()) {
    const qs = all.filter((t) => t.course === c).flatMap((t) => t.questions);
    const ps = qs.filter((q) => q.questionType === 'PROBLEM_SOLVING');
    L.push(`| ${c} | ${all.filter((t) => t.course === c).length} | ${ps.length} (${ps.filter((q) => q.marks === 5).length} / ${ps.filter((q) => q.marks === 10).length}) | ${qs.length - ps.length} | ${qs.filter((q) => q.difficulty === 'MEDIUM').length} | ${qs.filter((q) => q.difficulty === 'HARD').length} | ${qs.reduce((m, q) => m + (q.checks ? Object.keys(q.checks).length : 0), 0)} |`);
  }
  L.push('', '## By topic and subtopic', '');
  for (const t of all.sort((a, b) => (a.course + a.topic).localeCompare(b.course + b.topic))) {
    L.push(`### ${t.course} > ${t.topic}${t.questions[0] && t.questions[0].pilot ? ' (pilot)' : ''}`, '', '| Subtopic | Problem solving 5-mark | Problem solving 10-mark | Short theory |', '|---|---|---|---|');
    for (const s of [...new Set(t.questions.map((q) => q.subtopic))]) { const q = t.questions.filter((x) => x.subtopic === s); L.push(`| ${s} | ${q.filter((x) => x.questionType === 'PROBLEM_SOLVING' && x.marks === 5).length} | ${q.filter((x) => x.questionType === 'PROBLEM_SOLVING' && x.marks === 10).length} | ${q.filter((x) => x.questionType === 'SHORT_ANSWER').length} |`); }
    L.push('');
  }
  const amb = path.join(here, 'SYLLABUS_NOTES.md'); if (fs.existsSync(amb)) L.push('## Syllabus gaps and ambiguities', '', fs.readFileSync(amb, 'utf8'));
  fs.writeFileSync(path.join(root, 'docs', 'topic-exam', 'QUESTION_BANK_DRAFT_COMPLETION.md'), L.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'ALL_DRAFTS.json'), JSON.stringify({ status: 'DRAFT - UNVERIFIED - NOT PUBLISHED. Import only with approval, as drafts.', generated: new Date().toISOString().slice(0, 10),
    topics: all.map((t) => ({ course: t.course, topic: t.topic, questions: t.questions.map((q) => ({ questionType: q.questionType, subtopic: q.subtopic, difficulty: q.difficulty, marks: q.marks, expectedMinutes: q.expectedMinutes, stem: q.stem, modelAnswer: q.modelAnswer, workedSolution: q.workedSolution, rubric: q.rubric.map((c, i) => ({ id: 'c' + (i + 1), text: c[0], marks: c[1] })) })) })) }, null, 1));
  console.log('report written');
}
process.exit(errors.length ? 1 : 0);
