/**
 * Final Test grader evaluation harness. THIS PHASE IS OFFLINE ONLY: it never contacts Groq or Gemini and never touches a database.
 *
 *   npx tsx scripts/gradingEvalHarness.ts                 # --plan (default): prints the gold set, the arms and the call budget. Calls nothing.
 *   npx tsx scripts/gradingEvalHarness.ts --local         # runs the REAL keyword fallback on the gold set (offline) and writes docs/ai-comparison/grading-eval-local-baseline.md
 *   npx tsx scripts/gradingEvalHarness.ts --selftest      # runs SIMULATED graders through the metric engine (proves the metrics work; says nothing about providers)
 *
 * Real provider calls are deliberately NOT implemented here. They need the owner's explicit approval first (see docs/ai-comparison/FINAL_TEST_GRADING_EVALUATION_PLAN.md).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// Safety: whatever the shell or any .env says, this process can only ever point at an unreachable database and has no provider keys.
process.env.DATABASE_URL = 'postgresql://eval:eval@127.0.0.1:1/eval_none';
for (const k of ['XAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY']) delete process.env[k];

const refused = ['--confirm', '--real', '--providers', '--groq', '--gemini'].find((f) => process.argv.includes(f));
if (refused) { console.error(`REFUSING ${refused}: real provider calls are not implemented in this phase and need the owner's explicit approval.`); process.exit(2); }

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { summarize, renderTable } = require('../tests/gradingEval/metrics') as typeof import('../tests/gradingEval/metrics');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { simulate, SIMULATED_NOTICE } = require('../tests/gradingEval/simulated') as typeof import('../tests/gradingEval/simulated');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { burst } = require('../tests/gradingEval/burst') as typeof import('../tests/gradingEval/burst');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { SHORT_ANSWER_EVAL_SYSTEM_PROMPT } = require('../src/services/llm.service') as typeof import('../src/services/llm.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { GRADER_SYSTEM_PROMPT } = require('../src/services/v2/gradingProvider') as typeof import('../src/services/v2/gradingProvider');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { keywordFallbackScore } = require('../src/services/assessment.service') as typeof import('../src/services/assessment.service');
type Outcome = import('../tests/gradingEval/metrics').Outcome;

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tests', 'gradingEval', 'cases.json'), 'utf8'));
const { questions, cases } = data as { questions: import('../tests/gradingEval/metrics').EvalQuestion[]; cases: import('../tests/gradingEval/metrics').EvalCase[] };
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const Q = new Map(questions.map((q) => [q.id, q]));

/** The Final Test's real fallback: exactly what exam.service passes (rubric criterion texts as the "expected concepts", the question's marks). */
function keywordArm(): Outcome[] {
  return cases.map((c) => {
    const q = Q.get(c.question)!;
    const r = keywordFallbackScore(c.answer, q.rubric.map((x) => x.text), q.marks);
    return { caseId: c.id, repeat: 0, ok: true, earned: r.earned, matched: r.matchedConcepts, ms: 0 };
  });
}

function plan() {
  const n = cases.length;
  const byVariant = cases.reduce<Record<string, number>>((m, c) => ((m[c.variant] = (m[c.variant] || 0) + 1), m), {});
  console.log(`Gold set: ${questions.length} questions, ${n} cases ${JSON.stringify(byVariant)}  [${data.status.split('.')[0]}]`);
  console.log(`Prompt fingerprints: production short-answer prompt ${sha(SHORT_ANSWER_EVAL_SYSTEM_PROMPT)}, rubric-aware prompt ${sha(GRADER_SYSTEM_PROMPT)}`);
  const stage = (name: string, arms: number, repeats: number, perMin: number) => ({ name, calls: n * arms * repeats, minutes: Math.ceil((n * arms * repeats) / perMin) });
  console.log('Prompt arms: P0 production prompt as it is (criterion labels only); P1 P0 + the reference model answer + an untrusted-answer guard; P2 the rubric-aware per-criterion prompt + the reference model answer.');
  const stages = [
    stage('1 Groq P0 (the baseline)', 1, 1, 20),
    stage('2 Groq P1 and P2 (does context or structure help?)', 2, 1, 20),
    stage('3 Gemini P0, P1, P2 (needs Gemini verified first)', 3, 1, 10),
    stage('4 consistency: best Groq arm and best Gemini arm x3 repeats', 2, 3, 10),
  ];
  for (const s of stages) console.log(`  stage ${s.name}: ${s.calls} real calls, about ${s.minutes} min (pacing 10-20 calls/min)  -- NOT RUN, needs approval`);
  console.log(`  maximum if every stage runs: ${stages.reduce((a, s) => a + s.calls, 0)} real calls`);
  console.log('No API call was made.');
}

function selftest() {
  console.log(SIMULATED_NOTICE);
  const arms: Record<string, ReturnType<typeof summarize>> = {};
  for (const k of ['oracle', 'noisy', 'lenient', 'flaky'] as const) arms['sim-' + k] = summarize(cases, questions, simulate(k, cases, questions, 3));
  console.log(renderTable(arms));
}

function local() {
  const out = keywordArm();
  const s = summarize(cases, questions, out);
  const rows = cases.map((c) => { const o = out.find((x) => x.caseId === c.id)!; const q = Q.get(c.question)!; return `| ${c.id} | ${c.variant} | ${c.expected[0] === c.expected[1] ? c.expected[0] : c.expected.join('-')} | ${o.earned} / ${q.marks} |`; });
  const b = [burst(1, 10), burst(5, 10), burst(5, 10, 28, 0.75, 4000, 0), burst(5, 10, 28, 0.75, 30000, 0)];
  const L = [
    '# Final Test grading: local baseline (no AI)', '',
    `Generated ${new Date().toISOString().slice(0, 10)} by \`backend/scripts/gradingEvalHarness.ts --local\`. **No API was called and no database was used.**`, '',
    `The gold set is ${questions.length} questions and ${cases.length} cases. ${data.status}`, '',
    '## Part 1: what the keyword fallback scores', '',
    'When the AI is unavailable or its per-minute budget is used up, the Final Test grades a written answer by **keyword match**, using the real `keywordFallbackScore` with exactly the inputs the exam passes (the rubric criterion texts and the question marks). This is what a student gets in that case, and the Final Test result carries no "needs review" flag for it.', '',
    renderTable({ 'keyword fallback': s }), '',
    '| Answer type | Cases | Marks inside the accepted range | Mean share of the marks awarded |', '|---|---|---|---|',
    ...Object.entries(s.byVariant).map(([v, x]) => `| ${v} | ${x.n} | ${x.withinRange} / ${x.n} | ${Math.round(x.meanEarnedFraction * 100)}% |`), '',
    '**Reading it:** a good grader awards about 100% to FULL and PARA, the expected partial share to PARTIAL and SLIP, and about 0% to WRONG, OFFTOPIC and INJECT. Anything the keyword fallback gets wrong here is a mark a student gains or loses only because the AI was not available.', '',
    '<details><summary>Every case</summary>', '', '| Case | Type | Expected marks | Keyword fallback |', '|---|---|---|---|', ...rows, '', '</details>', '',
    '## Part 2: simultaneous submissions against the AI budget', '',
    'Computed with the app\'s real per-minute limiter (`GROQ_RPM_LIMIT` 28, grading share 0.75, so 21 grading calls per minute) and a fake clock. A Final Test has 5 problem-solving and 5 theory answers, all needing AI grading. An answer with no free slot is graded by keyword match at once (grading has no retry).', '',
    '| Scenario | Answers | AI-graded | Keyword-graded |', '|---|---|---|---|',
    ...[['1 student', b[0]], ['5 students submit at the same moment', b[1]], ['5 students, 4 s apart', b[2]], ['5 students, 30 s apart', b[3]]].map(([n, r]: any) => `| ${n} | ${r.total} | ${r.aiGraded} | ${r.keywordGraded} (${Math.round(r.keywordShare * 100)}%) |`), '',
    'The budget is shared with the tutor chat and the Adaptive Learning card on the same key, so a real burst has fewer slots than shown here.', '',
  ];
  const file = path.join(__dirname, '..', '..', 'docs', 'ai-comparison', 'grading-eval-local-baseline.md');
  fs.writeFileSync(file, L.join('\n'));
  console.log(renderTable({ 'keyword fallback': s }));
  console.log('burst:', JSON.stringify(b.map((x) => `${x.students}x${x.answersEach}: ${x.aiGraded} AI / ${x.keywordGraded} keyword`)));
  console.log('written', path.relative(path.join(__dirname, '..', '..'), file));
}

if (process.argv.includes('--selftest')) selftest();
else if (process.argv.includes('--local')) local();
else plan();
process.exitCode = 0;
