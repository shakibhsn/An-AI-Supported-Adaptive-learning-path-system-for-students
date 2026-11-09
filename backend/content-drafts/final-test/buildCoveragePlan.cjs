/**
 * Builds the topic-by-topic Final Test question COVERAGE PLAN (no database access; nothing is imported, verified or published).
 *   node content-drafts/final-test/buildCoveragePlan.cjs
 * Input : topic-sources.json (per live topic: syllabus outline evidence, outline-stated subtopics, practice-question subtopics; produced read-only by
 *         scripts/coveragePlanData.cjs).
 * Output: plan.json (machine-readable slots) and docs/topic-exam/FINAL_TEST_QUESTION_COVERAGE_PLAN.md.
 * Per topic: >= 15 PROBLEM_SOLVING (9 moderate x 5 marks, 6 complex x 10 marks) + >= 5 SHORT_ANSWER (2 marks); every subtopic (practice + outline) covered.
 */
const fs = require('fs'), path = require('path');
const here = __dirname, root = path.join(here, '..', '..', '..');
const src = JSON.parse(fs.readFileSync(path.join(here, 'topic-sources.json'), 'utf8'));
const norm = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

// Problem-solving kinds per course (counts sum to 15). "math" = numerical / formal derivation with a checkable final value.
const KINDS = {
  CA: [['Numerical calculation (math)', 7, true], ['Circuit / datapath / pipeline trace', 4, false], ['Design and justification', 4, false]],
  OS: [['Algorithm simulation with numeric metrics (math)', 7, true], ['Code / pseudocode tracing', 4, false], ['Design and analysis', 4, false]],
  DBMS: [['Formal derivation (closure, keys, normal forms, algebra, index/hash calculations) (math)', 6, true], ['Query writing (SQL / relational algebra, written - not executed)', 5, false], ['Design and analysis', 4, false]],
  DSA: [['Complexity and address / recurrence calculation (math)', 4, true], ['Algorithm tracing', 5, false], ['Algorithm design in pseudocode (written - not executed)', 6, false]],
  OOP: [['Code tracing / output analysis (shown, not executed)', 6, false], ['Class design in code (written - not executed)', 5, false], ['Debugging and analysis', 4, false]],
  SPL: [['Code tracing / output and memory diagrams (shown, not executed)', 6, false], ['Debugging and analysis', 4, false], ['Function writing in C (written - not executed)', 3, false], ['Numeric reasoning: sizes, ranges, addresses (math)', 2, true]],
};
// Where the quantitative (math) items must come from, per topic. Topics without an entry use the course's general kinds.
const MATH = {
  'CA|Cache Memory': 'hit ratio, AMAT, miss penalty, direct-mapped / set-associative address split (tag, index, offset), number of tag bits',
  'CA|Computer Organization Fundamentals': 'CPU time = IC x CPI x clock period, comparing two processors, MIPS',
  'CA|CPU Organization': 'datapath cycle time from component delays, control signal values for given instructions',
  'CA|Digital Logic and Boolean Concepts': 'Boolean simplification, K-map minimisation (3-4 variables), truth tables, gate counts',
  'CA|I/O Organization': 'polling vs interrupt vs DMA CPU-time fractions, transfer rates, interrupt overhead',
  'CA|Instruction Set Architecture': 'MIPS instruction encoding (R/I/J fields to binary/hex), branch target addresses, procedure stack usage',
  'CA|Memory Hierarchy': 'effective access time across levels, cost per bit, locality-based miss estimates',
  'CA|Number Systems and Data Representation': 'base conversion, two\'s complement arithmetic and overflow, IEEE 754 single-precision encode/decode',
  'CA|Performance and Parallelism': 'Amdahl\'s law speedup, CPI weighting, power and frequency scaling',
  'CA|Pipelining': 'pipeline speedup, cycles for n instructions, stall counts with/without forwarding, branch penalty CPI',
  'OS|CPU Scheduling': 'Gantt charts and average waiting / turnaround / response time for FCFS, SJF, SRTF, priority, RR (given quantum)',
  'OS|Deadlocks': 'Banker\'s algorithm safety sequence and request granting, resource-allocation graph detection',
  'OS|File Systems': 'maximum file size with direct / single / double indirect blocks, block counts for contiguous / linked / indexed allocation',
  'OS|Memory Management': 'logical-to-physical translation with page tables and segments, internal fragmentation, page-table size',
  'OS|Virtual Memory': 'page faults for FIFO / LRU / OPT on a reference string, effective access time with a fault rate, TLB EAT',
  'OS|Synchronization': 'semaphore value traces and possible outputs of interleavings',
  'OS|Processes': 'number of processes created by fork() sequences, context-switch overhead fractions',
  'OS|Threads': 'speedup of multithreaded work (Amdahl), many-to-one vs one-to-one blocking analysis',
  'DBMS|Functional Dependencies': 'attribute closure, candidate keys, minimal cover',
  'DBMS|Normalization': 'highest normal form, lossless-join and dependency-preserving decomposition to 3NF / BCNF',
  'DBMS|Relational Algebra': 'evaluating expressions on small relations, result cardinality, equivalent rewrites',
  'DBMS|Indexing': 'B+ tree order from block / key / pointer sizes, height for N records, block accesses; static and extendible hashing',
  'DBMS|Concurrency Control': 'conflict-serializability via precedence graphs, 2PL schedules, timestamp-ordering outcomes',
  'DBMS|Transactions': 'schedule classification (recoverable, cascadeless, strict), log-based recovery outcomes',
  'DSA|Arrays': 'address calculation for 1-D and 2-D arrays (row- and column-major, any lower bounds), prefix sums, operation counts',
  'DSA|Recursion': 'recurrence relations, number of calls, stack depth',
  'DSA|Hashing': 'probe sequences (linear, quadratic, double hashing), load factor, expected probes',
  'DSA|Trees': 'height bounds, node counts of full / complete trees, traversal reconstruction',
  'DSA|Graphs': 'edge counts and degree sums, BFS/DFS orders, topological orders, shortest-path tables',
  'DSA|Queues': 'circular-queue index arithmetic (front, rear, size mod capacity)',
  'DSA|Stacks': 'infix to postfix conversion and postfix evaluation, Tower of Hanoi move count 2^n - 1',
  'DSA|Linked Lists': 'pointer-update counts and complexity of singly / doubly / circular operations',
  'SPL|Data Types': 'value ranges of signed / unsigned types, overflow and conversion results',
  'SPL|Pointers': 'pointer arithmetic results in bytes and elements',
  'SPL|Arrays & Pointers': 'address arithmetic for 1-D / 2-D arrays and decayed pointers',
  'SPL|Structures': 'structure size with padding / alignment',
};
const plan = [];
for (const t of src) {
  const key = t.course + '|' + t.topic;
  const outline = (t.syllabus && t.syllabus.needsSubtopics) || [];
  const unconfirmed = ((t.syllabus && t.syllabus.pendingVerification) || []).join(' ');
  const subs = []; const seen = new Set();
  for (const s of [...t.practiceSubtopics, ...outline]) { const k = norm(s); if (!seen.has(k)) { seen.add(k); subs.push({ name: s, source: outline.includes(s) ? 'outline (no questions yet)' : 'existing practice subtopic', outlineUnconfirmed: unconfirmed.includes('"' + s + '"') }); } }
  // slots: 15 PS (9 x 5 marks moderate, 6 x 10 marks complex) + 5 SA; round-robin over subtopics, outline-only subtopics first in the complex rotation
  const left = KINDS[t.course].map(([k, n, m]) => ({ kind: k, math: m, n })); const kinds = [];
  while (kinds.length < 15) for (const g of left) if (g.n > 0 && kinds.length < 15) { kinds.push({ kind: g.kind, math: g.math }); g.n--; }   // interleaved so each subtopic gets a mix of kinds
  const ps = []; const order = [...subs.filter((s) => s.source.startsWith('outline')), ...subs.filter((s) => !s.source.startsWith('outline'))];
  for (let i = 0; i < 15; i++) {
    const complex = i % 5 === 1 || i % 5 === 3 ? ps.filter((x) => x.marks === 10).length < 6 : false;
    const sub = order[i % order.length];
    ps.push({ n: i + 1, type: 'PROBLEM_SOLVING', subtopic: sub.name, kind: kinds[i].kind, math: kinds[i].math, marks: complex ? 10 : 5, estimatedMinutes: complex ? 18 : 9, complexity: complex ? 'COMPLEX' : 'MODERATE', difficulty: complex ? 'HARD' : 'MEDIUM' });
  }
  // make the counts exact: 6 complex
  for (const x of ps) if (ps.filter((y) => y.marks === 10).length < 6 && x.marks === 5) { x.marks = 10; x.estimatedMinutes = 18; x.complexity = 'COMPLEX'; x.difficulty = 'HARD'; }
  const sa = []; for (let i = 0; i < 5; i++) sa.push({ n: i + 1, type: 'SHORT_ANSWER', subtopic: subs[i % subs.length].name, marks: 2, estimatedMinutes: 3, complexity: 'STANDARD', difficulty: 'MEDIUM' });
  const perSub = subs.map((s) => ({ ...s, problemSolving: ps.filter((x) => x.subtopic === s.name).length, theory: sa.filter((x) => x.subtopic === s.name).length }));
  plan.push({ course: t.course, topic: t.topic, unit: t.syllabus && t.syllabus.unit, outlineEvidence: (t.syllabus && t.syllabus.evidence) || [], mathFocus: MATH[key] || null, subtopics: perSub, problemSolving: ps, theory: sa,
    totals: { problemSolving: ps.length, theory: sa.length, mathItems: ps.filter((x) => x.math).length, marks: ps.reduce((n, x) => n + x.marks, 0) + sa.reduce((n, x) => n + x.marks, 0), minutes: ps.reduce((n, x) => n + x.estimatedMinutes, 0) + sa.reduce((n, x) => n + x.estimatedMinutes, 0) } });
}
// sanity
for (const p of plan) {
  if (p.problemSolving.length < 15 || p.theory.length < 5) throw new Error('quota not met: ' + p.topic);
  if (p.problemSolving.filter((x) => x.marks === 10).length !== 6) throw new Error('complex count: ' + p.topic);
  if (p.subtopics.some((s) => s.problemSolving + s.theory === 0)) throw new Error('uncovered subtopic: ' + p.topic);
}
fs.writeFileSync(path.join(here, 'plan.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), status: 'PLAN ONLY - no question is created, imported, verified or published by this file', topics: plan }, null, 1));

// ---------------- markdown
const L = [];
L.push('# Topic Final Test - question coverage plan (all 57 topics)', '');
L.push('**Status: PLAN ONLY.** Nothing here is created, imported, verified or published. Every question written from this plan is entered through the Developer Question Bank as an **UNVERIFIED DRAFT**, verified by a *different* reviewer with the checklist, marked in the outline, and published only by an explicit click. `FINAL_TEST_SOURCE=bank`; no fallback to the 2,113 practice questions.', '');
L.push('## Per-topic quota (every topic)', '');
L.push('| Item | Count | Marks each | Estimated minutes each | Complexity (derived from minutes) | Difficulty |', '|---|---|---|---|---|---|');
L.push('| Problem solving - moderate | 9 | 5 | 9 (8-10) | Moderate | Medium |', '| Problem solving - complex | 6 | 10 | 18 (15-20) | Complex | Hard |', '| Short theory | 5 | 2 | 3 (3-4) | Standard | Medium |');
L.push('', 'Total per topic: 20 questions, 120 marks, about 216 estimated minutes of question material (a Final Test serves a subset; with the default 5 problem-solving + 5 theory the test is about 60-80 minutes).', '');
L.push('**Complexity** is derived from each question\'s estimated minutes (no database column): under 5 min = Standard, 5-12 = Moderate, 12+ = Complex, configurable with `FINAL_TEST_COMPLEXITY_MINUTES`. Estimated minutes stay editable per question (a new version once published).', '');
L.push('## Question kinds per course (15 problem-solving slots)', '');
for (const [c, ks] of Object.entries(KINDS)) L.push('- **' + c + '**: ' + ks.map(([k, n]) => n + ' x ' + k).join('; '));
L.push('', 'Code appears only as text to read (code tracing, output analysis, debugging, algorithm design, pseudocode, writing a function on paper). **No code is executed**; code execution stays disabled. Put code between lines of three backticks (```) so it shows as a code block.', '');
L.push('## Writing standard (applies to every question)', '');
L.push('- University level, moderately challenging to complex; no recall-only problem-solving items; no two questions testing the same fact with different numbers (the reviewer checks "no duplicate").');
L.push('- Each question has: statement, subtopic, type, difficulty, marks, estimated minutes, a **model answer**, a **worked solution** (every number checked - for math items the final value and the intermediate values), and a **marking rubric** whose criteria add up exactly to the marks.');
L.push('- Rubrics give partial credit by criterion (method / setup, correct intermediate working, final answer, justification). Never "exact wording only"; accept equivalent correct methods and notations.');
L.push('- 5-mark items: 3-4 criteria (for example method 2, working 2, answer 1). 10-mark items: 5-6 criteria. 2-mark theory: 2 criteria of 1 mark.');
L.push('- Subtopics marked *outline (no questions yet)* come from the course outline and currently have no practice questions; they are placed first in the complex rotation so they are covered. Subtopics marked *outline-unconfirmed* exist in the practice bank but the outline does not name them - the reviewer decides IN or OUT of outline before publishing.', '');
L.push('## Topic-by-topic plan', '');
for (const c of ['CA', 'DBMS', 'DSA', 'OOP', 'OS', 'SPL']) {
  L.push('### ' + c, '');
  for (const p of plan.filter((x) => x.course === c)) {
    L.push('#### ' + p.topic + (p.unit ? ' (' + p.unit + ')' : ''), '');
    if (p.outlineEvidence.length) L.push('Outline: ' + p.outlineEvidence.join(' / '), '');
    if (p.mathFocus) L.push('Quantitative focus: ' + p.mathFocus + '.', '');
    L.push('| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |', '|---|---|---|---|');
    for (const s of p.subtopics) {
      const ps = p.problemSolving.filter((x) => x.subtopic === s.name);
      L.push('| ' + s.name + (s.outlineUnconfirmed ? ' *(outline-unconfirmed)*' : '') + ' | ' + s.source + ' | ' + ps.length + ' (' + ps.filter((x) => x.marks === 5).length + ' / ' + ps.filter((x) => x.marks === 10).length + ') | ' + s.theory + ' |');
    }
    L.push('', 'Slots: ' + p.problemSolving.map((x) => '#' + x.n + ' ' + x.subtopic + ' - ' + x.kind.replace(/ \(.*\)$/, '') + ' - ' + x.marks + 'm/' + x.estimatedMinutes + 'min').join('; ') + '.', '');
  }
}
L.push('## Review and publication workflow (existing Developer workflow, unchanged)', '');
L.push('1. Author enters the question in Developer console > Question bank > New question (UNVERIFIED DRAFT).', '2. A different Developer opens Verify..., confirms every checklist item (stem correct, in outline, solution correct, rubric sums to marks, difficulty appropriate, no duplicate, time reasonable, no answer leak) or requests changes.', '3. Outline... marks it IN outline with the syllabus reference (week).', '4. Publish - explicit click per question. Editing a published question creates a new draft version; the published one stays until the new one is verified and published.', '5. Re-run `node scripts/auditQuestionBank.cjs studyguard docs/topic-exam/QUESTION_BANK_AUDIT.md` to see which topics reach the ready state.');
L.push('', '## Pilot draft', '', 'A complete pilot set for **DSA > Arrays** (15 problem-solving + 5 theory, with model answers, worked solutions and rubrics; all numbers checked by `validateArraysDraft.cjs`) is in `backend/content-drafts/final-test/DSA_Arrays.draft.json`. It is a file only: UNVERIFIED, not imported, not published.');
fs.writeFileSync(path.join(root, 'docs', 'topic-exam', 'FINAL_TEST_QUESTION_COVERAGE_PLAN.md'), L.join('\n') + '\n');
console.log(JSON.stringify({ topics: plan.length, problemSolving: plan.reduce((n, p) => n + p.problemSolving.length, 0), theory: plan.reduce((n, p) => n + p.theory.length, 0), mathItems: plan.reduce((n, p) => n + p.totals.mathItems, 0), subtopicsCovered: plan.reduce((n, p) => n + p.subtopics.length, 0), outlineOnlySubtopics: plan.reduce((n, p) => n + p.subtopics.filter((s) => s.source.startsWith('outline')).length, 0) }));
