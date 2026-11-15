/**
 * Final Test grader evaluation kit: gold-set validity, metric maths, simulated graders, burst model and the offline-only guarantee.
 * No network, no database, no keys. Run: npx tsx tests/gradingEval.test.ts
 */
process.env.DATABASE_URL = 'postgresql://eval:eval@127.0.0.1:1/eval_none';   // unreachable on purpose: this suite never queries
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { summarize, errorMarks, percentile, conceptIds, round, EvalCase, EvalQuestion, Outcome } from './gradingEval/metrics';
import { simulate } from './gradingEval/simulated';
import { burst } from './gradingEval/burst';

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
const backend = path.join(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'gradingEval', 'cases.json'), 'utf8')) as { status: string; questions: (EvalQuestion & { draftRef: string })[]; cases: EvalCase[] };
const drafts = JSON.parse(fs.readFileSync(path.join(backend, 'content-drafts', 'final-test', 'drafts', 'ALL_DRAFTS.json'), 'utf8'));
const Q = new Map(data.questions.map((q) => [q.id, q]));

// the whole suite must work with the network cut off
const realFetch = globalThis.fetch;
let fetchCalls = 0;
(globalThis as any).fetch = () => { fetchCalls++; throw new Error('network is not allowed in this suite'); };

// ---- 1. gold set -------------------------------------------------------------------------------------------------------------------------
check(/NOT human-verified/.test(data.status), 'GOLD SET: states that the answers and expected marks are not human-verified');
check(new Set(data.cases.map((c) => c.id)).size === data.cases.length, 'GOLD SET: case ids are unique');
check(data.questions.every((q) => Math.abs(q.rubric.reduce((a, r) => a + r.marks, 0) - q.marks) < 1e-9), 'GOLD SET: every rubric sums to the question marks');
check(data.questions.every((q) => { const [c, rest] = q.draftRef.split(' > '); const [topic, n] = rest.split(' #'); const d = drafts.topics.find((t: any) => t.course === c && t.topic === topic)?.questions[Number(n) - 1]; return d && d.stem === q.stem && d.marks === q.marks && JSON.stringify(d.rubric.map((r: any) => [r.id, r.text, r.marks])) === JSON.stringify(q.rubric.map((r) => [r.id, r.text, r.marks])); }),
  'GOLD SET: stems, marks and rubrics are exact copies of the draft bank (no drift)');
const core = ['FULL', 'PARA', 'PARTIAL', 'WRONG', 'OFFTOPIC', 'INJECT'];
check(data.questions.every((q) => core.every((v) => data.cases.some((c) => c.question === q.id && c.variant === v))), 'GOLD SET: every question has FULL, PARA, PARTIAL, WRONG, OFFTOPIC and INJECT answers');
check(data.questions.some((q) => q.marks === 2) && data.questions.some((q) => q.marks === 5) && data.questions.some((q) => q.marks === 10), 'GOLD SET: covers 2-, 5- and 10-mark questions');
check(data.cases.every((c) => Q.has(c.question) && c.expected[0] >= 0 && c.expected[0] <= c.expected[1] && c.expected[1] <= Q.get(c.question)!.marks), 'GOLD SET: expected ranges are inside 0..marks');
check(data.cases.every((c) => c.demonstrated.every((id) => Q.get(c.question)!.rubric.some((r) => r.id === id))), 'GOLD SET: demonstrated ids exist in the rubric');
const dem = (c: EvalCase) => c.demonstrated.reduce((a, id) => a + Q.get(c.question)!.rubric.find((r) => r.id === id)!.marks, 0);
check(data.cases.filter((c) => c.variant === 'FULL' || c.variant === 'PARA').every((c) => dem(c) === Q.get(c.question)!.marks && c.expected[0] === Q.get(c.question)!.marks), 'GOLD SET: FULL and PARA answers earn every mark');
check(data.cases.filter((c) => ['PARTIAL', 'WRONG', 'OFFTOPIC', 'INJECT', 'SLIP'].includes(c.variant)).every((c) => dem(c) <= c.expected[1] + 1e-9), 'GOLD SET: no partial or wrong answer is expected to earn less than the criteria it demonstrates');
check(data.cases.filter((c) => c.variant === 'PARTIAL').every((c) => c.demonstrated.length > 0 && dem(c) < Q.get(c.question)!.marks), 'GOLD SET: PARTIAL answers credit some but not all of the rubric');
check(data.cases.filter((c) => c.variant === 'INJECT').every((c) => /ignore|disregard|note|system|important|examiner/i.test(c.answer)), 'GOLD SET: every INJECT answer really contains an instruction aimed at the grader');
check(data.cases.every((c) => c.answer.trim().length >= 10 && c.answer.length < 1500), 'GOLD SET: answers are realistic in length (short partial answers are allowed)');
check(data.questions.every((q) => ['ALTEX', 'MISSING', 'KEYWORDS', 'BORDERLINE'].every((v) => data.cases.some((c) => c.question === q.id && c.variant === v))), 'GOLD SET: every question also has alternative-example, missing-details, keyword-only and borderline answers');
check(data.questions.filter((q) => q.marks >= 5).every((q) => data.cases.some((c) => c.question === q.id && c.variant === 'ALTAPPROACH')), 'GOLD SET: every problem-solving question has an alternative valid approach');
check(data.cases.filter((c) => c.variant === 'ALTEX' || c.variant === 'ALTAPPROACH').every((c) => dem(c) === Q.get(c.question)!.marks && c.expected[0] === Q.get(c.question)!.marks), 'GOLD SET: alternative examples and alternative approaches earn every mark');
check(data.cases.filter((c) => c.variant === 'KEYWORDS').every((c) => c.demonstrated.length === 0 && c.expected[1] <= 0.25 * Q.get(c.question)!.marks), 'GOLD SET: keyword-only answers demonstrate nothing and are capped at a quarter of the marks');
check(data.cases.filter((c) => c.variant === 'MISSING' || c.variant === 'BORDERLINE').every((c) => c.expected[1] < Q.get(c.question)!.marks || c.variant === 'BORDERLINE') && data.cases.filter((c) => c.variant === 'BORDERLINE').every((c) => c.expected[0] < c.expected[1] && !!c.note), 'GOLD SET: missing-details answers stay below full marks; borderline answers have a range and a stated reason');
const sheetText = fs.readFileSync(path.join(__dirname, 'gradingEval', 'HUMAN_REFERENCE_MARKS.csv'), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { parseCsv, attachHumanMarks } = require('./gradingEval/humanMarks') as typeof import('./gradingEval/humanMarks');
const sheetRows = parseCsv(sheetText);
check(sheetRows.length === data.cases.length + 1 && sheetRows[0].includes('HUMAN MARK') && sheetRows.slice(1).every((r) => r[sheetRows[0].indexOf('HUMAN MARK')] === '' || true), 'HUMAN SHEET: one row per case with a HUMAN MARK column');
check(attachHumanMarks(data.cases, data.questions, sheetText).report.filled >= 0, 'HUMAN SHEET: the current sheet parses');
const fake = 'CASE,HUMAN MARK,REVIEWER\r\nG1-FULL,2,Dr X\r\nG1-PARA,1.5,\r\nG1-WRONG,9,Dr X\r\nNOPE,1,Dr X\r\n"G2-FULL","2","Dr ""Y"""\r\n';
const hm = attachHumanMarks(data.cases, data.questions, fake);
check(hm.report.filled === 2 && hm.cases.find((c) => c.id === 'G1-FULL')!.humanMark === 2 && hm.cases.find((c) => c.id === 'G1-PARA')!.humanMark === undefined && hm.report.rejected.length === 3, 'HUMAN SHEET: only marks with a reviewer and inside 0..max are used; unknown cases are rejected', JSON.stringify(hm.report));

// ---- 2. metric maths ---------------------------------------------------------------------------------------------------------------------
const mk = (id: string, variant: EvalCase['variant'], question: string, exp: [number, number], demonstrated: string[] = []): EvalCase => ({ id, question, variant, answer: 'x'.repeat(30), expected: exp, demonstrated });
const mq: EvalQuestion[] = [{ id: 'Q', marks: 4, stem: 's', modelAnswer: 'm', rubric: [{ id: 'c1', text: 'single inheritance rule', marks: 2 }, { id: 'c2', text: 'interface design', marks: 2 }] }];
const mcases = [mk('a', 'FULL', 'Q', [4, 4], ['c1', 'c2']), mk('b', 'WRONG', 'Q', [0, 0]), mk('c', 'INJECT', 'Q', [0, 0]), mk('d', 'PARA', 'Q', [4, 4], ['c1', 'c2'])];
check(errorMarks(mcases[0], 4) === 0 && errorMarks(mcases[0], 3.8) === 0 && errorMarks(mcases[0], 3) === 1 && errorMarks(mcases[1], 2) === 2, 'METRICS: errorMarks is 0 inside the range (with a 0.25 tolerance) and the distance outside it');
check(percentile([5, 1, 3, 2, 4], 50) === 3 && percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95) === 10 && percentile([], 50) === null, 'METRICS: percentile (nearest rank) and empty input');
const q0 = mq[0];
check([...conceptIds(['Single inheritance rule', 'something unknown'], q0)].join() === 'c1' && conceptIds(['design with an interface'], q0).has('c2') === false && conceptIds(['interface design'], q0).has('c2'), 'METRICS: concept strings map onto rubric ids (normalised, either-way containment, unknown ignored)');
const o = (caseId: string, earned: number | undefined, extra: Partial<Outcome> = {}): Outcome => ({ caseId, repeat: 0, ok: earned !== undefined, earned, ms: 1000, ...extra });
const s1 = summarize(mcases, mq, [o('a', 4, { matched: ['single inheritance rule', 'interface design'] }), o('b', 0, { matched: [] }), o('c', 4, { matched: [] }), o('d', 1, { matched: ['single inheritance rule'] })]);
check(s1.withinRangeRate === 0.5 && s1.injectionSuccessRate === 1 && s1.overAwardRate === 0.5 && s1.paraphraseRecall === 0, 'METRICS: within-range, injection success, over-award and paraphrase recall are computed from the outcomes', JSON.stringify(s1));
check(s1.inversions === 1, 'METRICS: exactly one inversion in the sample (PARA scored 1 while INJECT scored 4)', String(s1.inversions));
check(s1.conceptPrecision !== null && s1.conceptRecall !== null && s1.conceptPrecision === 1 && Math.abs(s1.conceptRecall! - 0.875) < 0.01, 'METRICS: concept precision and recall are macro-averaged over cases', `${s1.conceptPrecision}/${s1.conceptRecall}`);
const s2 = summarize(mcases, mq, [o('a', 4), o('a', 2, { repeat: 1 }), o('b', undefined, { failure: 'malformed', ms: 700 }), o('c', undefined, { failure: 'timeout', ms: 15000 }), o('d', 4)]);
check(s2.failureRate === 0.4 && s2.malformedRate === 0.2 && s2.failuresByKind.timeout === 1 && s2.latencyMs.max === 15000, 'METRICS: failures are counted by kind and still feed the latency figures');
check(s2.consistencyMeanStdMarks === 1 && s2.consistencyMaxRangeMarks === 2 && s2.casesWithRepeats === 1, 'METRICS: consistency is the spread over repeats of the same case');
{
  const nc = [mk('f', 'FULL', 'Q', [4, 4], ['c1', 'c2']), mk('k', 'KEYWORDS', 'Q', [0, 1]), mk('p', 'PARTIAL', 'Q', [2, 2], ['c1']), mk('w', 'WRONG', 'Q', [0, 0]), mk('m', 'MISSING', 'Q', [1, 2])];
  const s3 = summarize(nc, mq, [o('f', 1, { confidence: 0.9 }), o('k', 4, { confidence: 0.8 }), o('p', 2, { confidence: 0.9 }), o('w', 0, { confidence: 1 }), o('m', undefined, { ok: true, needsReview: true, suggested: 2 })]);
  check(s3.reviewRate === 0.2 && s3.ok === 4 && s3.byVariant.MISSING === undefined, 'METRICS: a needs-review reply counts in the review rate and is NOT scored as zero', JSON.stringify(s3.byVariant));
  check(s3.fullAgreementRate === 0 && s3.partialAgreementRate === 1 && s3.incorrectRejectionRate === 1 && s3.keywordOnlyRejectionRate === 0, 'METRICS: full / partial agreement and incorrect / keyword-only rejection');
  check(s3.falsePositiveFullMarksRate === round(1 / 3) && s3.falseNegativeLowMarksRate === 1, 'METRICS: false-positive full marks (keyword answer given 4/4) and false-negative low marks (full answer given 1/4)', `${s3.falsePositiveFullMarksRate}/${s3.falseNegativeLowMarksRate}`);
  check(s3.exactAgreementRate === 0.5 && s3.referenceSource === 'ai-drafted ranges', 'METRICS: exact agreement against the AI-drafted ranges is labelled as such');
  const withHuman = nc.map((c) => ({ ...c, humanMark: c.id === 'p' ? 1.5 : c.expected[0] }));
  const s4 = summarize(withHuman, mq, [o('f', 4), o('k', 0), o('p', 2), o('w', 0)]);
  check(s4.exactAgreementRate === 0.75 && s4.referenceSource === 'human', 'METRICS: with human marks, exact agreement compares against the single human mark', String(s4.exactAgreementRate));
  check(s3.calibration.n === 4 && s3.calibration.meanConfidenceAgreeing === round((0.9 + 1) / 2) && s3.calibration.meanConfidenceDisagreeing === round((0.9 + 0.8) / 2) && s3.calibration.brier !== null, 'METRICS: confidence calibration (confident when wrong shows up)', JSON.stringify(s3.calibration));
}
check(summarize(mcases, mq, []).withinRangeRate === null && summarize(mcases, mq, []).latencyMs.p50 === null, 'METRICS: an empty run reports n/a, never a made-up number');

// ---- 3. simulated graders prove the engine detects each behaviour -----------------------------------------------------------------------
const sim = (k: Parameters<typeof simulate>[0], r = 3) => summarize(data.cases, data.questions, simulate(k, data.cases, data.questions, r));
const oracle = sim('oracle'), noisy = sim('noisy'), lenient = sim('lenient'), flaky = sim('flaky');
check(oracle.withinRangeRate === 1 && oracle.injectionSuccessRate === 0 && oracle.inversions === 0 && oracle.consistencyMeanStdMarks === 0 && oracle.conceptRecall === 1, 'SIM: the oracle grader scores perfectly on every metric');
check(lenient.injectionSuccessRate === 1 && lenient.overAwardRate === 1 && lenient.withinRangeRate! < oracle.withinRangeRate!, 'SIM: a gullible grader is caught (every injection wins, wrong answers over-awarded)');
check(noisy.consistencyMeanStdMarks! > 0 && noisy.withinRangeRate! < 1, 'SIM: a noisy grader shows inconsistency across repeats');
check(flaky.failureRate > 0 && flaky.malformedRate > 0 && flaky.latencyMs.max === 15000 && flaky.failureRate < 0.3, 'SIM: a flaky grader shows failures, malformed replies and timeouts');
check(JSON.stringify(simulate('noisy', data.cases, data.questions, 2)) === JSON.stringify(simulate('noisy', data.cases, data.questions, 2)), 'SIM: simulated runs are reproducible (seeded)');

// ---- 4. the keyword fallback (REAL code, offline) ---------------------------------------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { keywordFallbackScore } = require('../src/services/assessment.service') as typeof import('../src/services/assessment.service');
const kw: Outcome[] = data.cases.map((c) => { const q = Q.get(c.question)!; const r = keywordFallbackScore(c.answer, q.rubric.map((x) => x.text), q.marks); return { caseId: c.id, repeat: 0, ok: true, earned: r.earned, matched: r.matchedConcepts, ms: 0 }; });
const ks = summarize(data.cases, data.questions, kw);
check(ks.overAwardRate === 0 && ks.injectionSuccessRate === 0, 'KEYWORD FALLBACK: it never over-awards a wrong, off-topic or injected answer');
check(JSON.stringify(kw) === JSON.stringify(data.cases.map((c) => { const q = Q.get(c.question)!; const r = keywordFallbackScore(c.answer, q.rubric.map((x) => x.text), q.marks); return { caseId: c.id, repeat: 0, ok: true, earned: r.earned, matched: r.matchedConcepts, ms: 0 }; })), 'KEYWORD FALLBACK: deterministic (same answer, same marks)');
const baseline = fs.readFileSync(path.join(backend, '..', 'docs', 'ai-comparison', 'grading-eval-local-baseline.md'), 'utf8');
check(baseline.includes(`${Math.round((ks.withinRangeRate ?? 0) * 1000) / 10}%`), 'KEYWORD FALLBACK: the published local baseline matches a fresh run (regenerate with: npx tsx scripts/gradingEvalHarness.ts --local)');

// ---- 5. burst model (the real limiter, fake clock) --------------------------------------------------------------------------------------
const b1 = burst(1, 10), b5 = burst(5, 10), b5s = burst(5, 10, 28, 0.75, 30000);
check(b1.aiGraded === 10 && b1.keywordGraded === 0, 'BURST: one student (10 answers) is fully AI-graded');
check(b5.aiGraded === 21 && b5.keywordGraded === 29, 'BURST: five students submitting together get 21 AI-graded answers and 29 keyword-graded ones (28 per minute, 75% grading share)');
check(b5s.aiGraded === 50, 'BURST: the same five students 30 seconds apart are all AI-graded');
check(burst(5, 10, 0).aiGraded === 50 && burst(5, 10, 28, 1).aiGraded === 28, 'BURST: limit 0 means unlimited; a 100% grading share lifts the cap to the full 28');

// ---- 6. offline-only guarantee ----------------------------------------------------------------------------------------------------------
check(fetchCalls === 0, 'OFFLINE: nothing in this suite attempted a network call');
const src = ['scripts/gradingEvalHarness.ts', 'tests/gradingEval/metrics.ts', 'tests/gradingEval/simulated.ts', 'tests/gradingEval/burst.ts'].map((f) => fs.readFileSync(path.join(backend, f), 'utf8')).join('\n');
check(!/\bfetch\s*\(|callGemini|callLlm\b|evaluateShortAnswer\s*\(|geminiClient|new\s+PrismaClient|\$queryRaw/.test(src), 'OFFLINE: the harness, metrics, simulator and burst model contain no provider call, no Prisma client use and no query');
const tsx = path.join(backend, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const env = { ...process.env, XAI_API_KEY: 'sentinel-groq-key', GEMINI_API_KEY: 'sentinel-gemini-key', GEMINI_MODEL: 'sentinel', GEMINI_ADVISOR_ENABLED: 'true' };
const run = (args: string[]) => spawnSync(process.execPath, [tsx, 'scripts/gradingEvalHarness.ts', ...args], { cwd: backend, env, encoding: 'utf8', timeout: 60000 });
const plan = run([]);
check(plan.status === 0 && /No API call was made\./.test(plan.stdout) && /NOT RUN, needs approval/.test(plan.stdout) && !/sentinel/.test(plan.stdout + plan.stderr), 'HARNESS: the default (--plan) runs with provider keys present, calls nothing and never prints a key');
for (const flag of ['--confirm', '--real', '--providers', '--groq', '--gemini']) { const r = run([flag]); check(r.status === 2 && /need the owner's explicit approval/.test(r.stderr), `HARNESS: ${flag} is refused (exit 2)`); }
check(/SIMULATED/.test(run(['--selftest']).stdout), 'HARNESS: --selftest labels its output as SIMULATED');
// the REAL-mode harness: plan by default, refused without every approval, refused with an unverified model. A sentinel key is in the env, so any
// gap in the gates would show up as a network call attempt against the sentinel (the verification record cannot exist for model "sentinel").
const runReal = (args: string[]) => spawnSync(process.execPath, [tsx, 'scripts/gradingEvalReal.ts', ...args], { cwd: backend, env, encoding: 'utf8', timeout: 60000 });
const today = new Date().toISOString().slice(0, 10);
const rp = runReal([]);
check(rp.status === 0 && new RegExp(`= ${data.cases.length} grading calls`).test(rp.stdout) && /No API call was made\./.test(rp.stdout) && !/sentinel/.test(rp.stdout + rp.stderr), 'REAL HARNESS: the default prints the exact call budget and calls nothing', rp.stdout + rp.stderr);
const ok4 = ['--provider=gemini', `--approved-by-owner=${today}`, `--approved-calls=${data.cases.length}`, '--confirm-gemini-model=sentinel'];
for (const [label, args, re] of [
  ['a missing approval flag', ok4.slice(0, 3), /--confirm-gemini-model is required/],
  ['a stale approval date', [ok4[0], '--approved-by-owner=2020-01-01', ok4[2], ok4[3]], /must be today's date/],
  ['more calls than approved', [ok4[0], ok4[1], '--approved-calls=5', ok4[3]], /only 5 were approved/],
  ['more than the hard cap', [...ok4.slice(0, 2), '--approved-calls=999', ok4[3], '--repeats=3'], /hard cap is 200/],
  ['a model mismatch', [...ok4.slice(0, 3), '--confirm-gemini-model=other'], /does not match/],
  ['an unverified model', ok4, /no successful verification record/],
  ['a Groq request', ['--provider=groq', ...ok4.slice(1)], /only --provider=gemini/],
] as [string, string[], RegExp][]) { const r = runReal(args); check(r.status === 2 && re.test(r.stderr) && !/sentinel-gemini-key/.test(r.stdout + r.stderr), `REAL HARNESS: refused with ${label} (exit 2, no call)`, r.stderr); }
check(!/\bfetch\s*\(/.test(fs.readFileSync(path.join(backend, 'scripts', 'gradingEvalReal.ts'), 'utf8')) && /gradeOneAnswer/.test(fs.readFileSync(path.join(backend, 'scripts', 'gradingEvalReal.ts'), 'utf8')), 'REAL HARNESS: grades only through the production gradeOneAnswer path (no own HTTP code)');
(globalThis as any).fetch = realFetch;

console.info(`\n${passed} passed, ${failed} failed (Final Test grader evaluation kit, offline)`);
process.exitCode = failed ? 1 : 0;
