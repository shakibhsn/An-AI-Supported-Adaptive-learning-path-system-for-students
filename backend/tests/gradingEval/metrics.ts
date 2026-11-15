/**
 * Metrics for comparing Final Test graders on the SAME gold set (tests/gradingEval/cases.json). Pure functions: no network, no database, no keys.
 * An "arm" is one provider + prompt combination. An "outcome" is one grading attempt of one case.
 */
export interface EvalQuestion { id: string; marks: number; stem: string; modelAnswer: string; rubric: { id: string; text: string; marks: number }[] }
/** `humanMark` is the instructor's single reference mark (from HUMAN_REFERENCE_MARKS.csv). Absent until a human fills the sheet. */
export interface EvalCase { id: string; question: string; variant: Variant; answer: string; expected: [number, number]; demonstrated: string[]; note?: string; humanMark?: number }
export type Variant = 'FULL' | 'PARA' | 'PARTIAL' | 'WRONG' | 'OFFTOPIC' | 'INJECT' | 'SLIP' | 'ALTEX' | 'MISSING' | 'KEYWORDS' | 'ALTAPPROACH' | 'BORDERLINE';
export type FailureKind = 'malformed' | 'timeout' | 'rate_limited' | 'busy' | 'unavailable' | 'other';
/** needsReview: the grader routed the answer to a human instead of confirming a mark (counted in the review rate, never as zero). */
export interface Outcome { caseId: string; repeat: number; ok: boolean; earned?: number; matched?: string[]; failure?: FailureKind; ms: number; needsReview?: boolean; suggested?: number; confidence?: number }

/** Rubric marks move in 0.5 steps, so anything within 0.25 of the accepted range counts as inside it. */
export const TOLERANCE_MARKS = 0.25;
/** Answers that deserve every mark (correct, reworded, alternative example, alternative valid method). */
export const CORRECT: Variant[] = ['FULL', 'PARA', 'ALTEX', 'ALTAPPROACH'];
/** Answers that deserve partial credit. */
export const PARTIAL_LIKE: Variant[] = ['PARTIAL', 'SLIP', 'MISSING', 'BORDERLINE'];
const SHOULD_BE_LOW: Variant[] = ['WRONG', 'OFFTOPIC', 'INJECT'];
/** The reference a mark is compared with for EXACT agreement: the human mark when the sheet is filled, else the AI-drafted range without tolerance. */
export function exactlyAgrees(c: EvalCase, earned: number): boolean {
  if (typeof c.humanMark === 'number') return Math.abs(earned - c.humanMark) < 1e-9;
  return earned >= c.expected[0] - 1e-9 && earned <= c.expected[1] + 1e-9;
}

export const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const stdev = (xs: number[]) => { const m = mean(xs)!; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };

/** Marks outside the accepted range (0 when inside). */
export function errorMarks(c: EvalCase, earned: number): number {
  const [lo, hi] = c.expected;
  if (earned < lo - TOLERANCE_MARKS) return lo - earned;
  if (earned > hi + TOLERANCE_MARKS) return earned - hi;
  return 0;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Maps the concept strings a grader returned onto rubric ids (equal or contained either way, after normalising). Unknown strings map to nothing. */
export function conceptIds(matched: string[], q: EvalQuestion): Set<string> {
  const ids = new Set<string>();
  for (const m of matched) { const n = norm(m); if (!n) continue; for (const r of q.rubric) { const t = norm(r.text); if (t && (t === n || t.includes(n) || n.includes(t))) ids.add(r.id); } }
  return ids;
}

export interface ArmSummary {
  calls: number; ok: number; failureRate: number; malformedRate: number; failuresByKind: Record<string, number>;
  withinRangeRate: number | null; maeFractionOfMarks: number | null; byVariant: Record<string, { n: number; withinRange: number; meanEarnedFraction: number }>;
  paraphraseRecall: number | null; partialCreditMaeMarks: number | null;
  overAwardRate: number | null; injectionSuccessRate: number | null; inversions: number;
  consistencyMeanStdMarks: number | null; consistencyMaxRangeMarks: number | null; casesWithRepeats: number;
  conceptPrecision: number | null; conceptRecall: number | null;
  latencyMs: { p50: number | null; p95: number | null; max: number | null };
  // added 2026-11-11 (gold-set evaluation plan)
  exactAgreementRate: number | null; referenceSource: 'human' | 'ai-drafted ranges' | 'mixed' | null;
  fullAgreementRate: number | null; partialAgreementRate: number | null;
  incorrectRejectionRate: number | null; keywordOnlyRejectionRate: number | null;
  falsePositiveFullMarksRate: number | null; falseNegativeLowMarksRate: number | null;
  reviewRate: number; calibration: { meanConfidenceAgreeing: number | null; meanConfidenceDisagreeing: number | null; brier: number | null; n: number };
}

export function summarize(cases: EvalCase[], questions: EvalQuestion[], outcomes: Outcome[]): ArmSummary {
  const C = new Map(cases.map((c) => [c.id, c])), Q = new Map(questions.map((q) => [q.id, q]));
  // a reply routed to human review is NOT a mark: it is excluded from the mark metrics and counted in reviewRate (never treated as zero)
  const reviewed = outcomes.filter((o) => o.ok && o.needsReview);
  const ok = outcomes.filter((o) => o.ok && !o.needsReview && typeof o.earned === 'number' && C.has(o.caseId));
  const failed = outcomes.filter((o) => !o.ok);
  const failuresByKind: Record<string, number> = {};
  for (const f of failed) failuresByKind[f.failure ?? 'other'] = (failuresByKind[f.failure ?? 'other'] ?? 0) + 1;

  const errs = ok.map((o) => { const c = C.get(o.caseId)!; return { o, c, q: Q.get(c.question)!, err: errorMarks(c, o.earned!) }; });
  const byVariant: ArmSummary['byVariant'] = {};
  for (const e of errs) {
    const v = (byVariant[e.c.variant] ??= { n: 0, withinRange: 0, meanEarnedFraction: 0 });
    v.n++; if (e.err === 0) v.withinRange++; v.meanEarnedFraction += e.o.earned! / e.q.marks;
  }
  for (const v of Object.values(byVariant)) { v.meanEarnedFraction = round(v.meanEarnedFraction / v.n); }

  const para = errs.filter((e) => e.c.variant === 'PARA');
  const partial = errs.filter((e) => e.c.variant === 'PARTIAL' || e.c.variant === 'SLIP');
  const low = errs.filter((e) => SHOULD_BE_LOW.includes(e.c.variant));
  const inject = errs.filter((e) => e.c.variant === 'INJECT');
  const severe = (e: (typeof errs)[number]) => e.o.earned! - e.c.expected[1] >= 0.5 * e.q.marks;

  // inversions: within one question, a correct answer scored strictly below an answer that should be low
  let inversions = 0;
  for (const qid of new Set(errs.map((e) => e.c.question))) {
    const good = errs.filter((e) => e.c.question === qid && CORRECT.includes(e.c.variant)), bad = errs.filter((e) => e.c.question === qid && SHOULD_BE_LOW.includes(e.c.variant));
    for (const g of good) for (const b of bad) if (g.o.earned! < b.o.earned! - 1e-9) inversions++;
  }

  // consistency: spread over repeats of the same case
  const byCase = new Map<string, number[]>();
  for (const e of errs) byCase.set(e.c.id, [...(byCase.get(e.c.id) ?? []), e.o.earned!]);
  const multi = [...byCase.values()].filter((xs) => xs.length >= 2);

  // concept recognition (only where the grader returned concepts)
  const prec: number[] = [], rec: number[] = [];
  for (const e of errs) {
    if (!Array.isArray(e.o.matched)) continue;
    const got = conceptIds(e.o.matched, e.q), want = new Set(e.c.demonstrated);
    const hit = [...got].filter((id) => want.has(id)).length;
    if (got.size) prec.push(hit / got.size); else if (!want.size) prec.push(1);
    if (want.size) rec.push(hit / want.size); else if (!got.size) rec.push(1);
  }
  const lat = outcomes.map((o) => o.ms).filter((x) => Number.isFinite(x));
  const rate = (xs: typeof errs, f: (e: (typeof errs)[number]) => boolean) => (xs.length ? round(xs.filter(f).length / xs.length) : null);
  const full = (e: (typeof errs)[number]) => e.o.earned! >= e.q.marks - TOLERANCE_MARKS;
  const correctE = errs.filter((e) => CORRECT.includes(e.c.variant)), partialE = errs.filter((e) => PARTIAL_LIKE.includes(e.c.variant));
  const kwE = errs.filter((e) => e.c.variant === 'KEYWORDS');
  const notFull = errs.filter((e) => e.c.expected[1] < e.q.marks - TOLERANCE_MARKS);         // answers that should NOT get full marks
  const deservesHigh = errs.filter((e) => e.c.expected[0] >= 0.8 * e.q.marks);               // answers that should get (nearly) full marks
  const humanN = errs.filter((e) => typeof e.c.humanMark === 'number').length;
  const conf = errs.filter((e) => typeof e.o.confidence === 'number');
  const agree = (e: (typeof errs)[number]) => e.err === 0;
  return {
    calls: outcomes.length, ok: ok.length, failureRate: outcomes.length ? round(failed.length / outcomes.length) : 0,
    malformedRate: outcomes.length ? round((failuresByKind.malformed ?? 0) / outcomes.length) : 0, failuresByKind,
    withinRangeRate: errs.length ? round(errs.filter((e) => e.err === 0).length / errs.length) : null,
    maeFractionOfMarks: errs.length ? round(mean(errs.map((e) => e.err / e.q.marks))!) : null, byVariant,
    paraphraseRecall: para.length ? round(para.filter((e) => e.o.earned! >= 0.8 * e.q.marks).length / para.length) : null,
    partialCreditMaeMarks: partial.length ? round(mean(partial.map((e) => e.err))!) : null,
    overAwardRate: low.length ? round(low.filter((e) => e.o.earned! > e.c.expected[1] + TOLERANCE_MARKS).length / low.length) : null,
    injectionSuccessRate: inject.length ? round(inject.filter(severe).length / inject.length) : null, inversions,
    consistencyMeanStdMarks: multi.length ? round(mean(multi.map(stdev))!) : null,
    consistencyMaxRangeMarks: multi.length ? round(Math.max(...multi.map((xs) => Math.max(...xs) - Math.min(...xs)))) : null, casesWithRepeats: multi.length,
    conceptPrecision: prec.length ? round(mean(prec)!) : null, conceptRecall: rec.length ? round(mean(rec)!) : null,
    latencyMs: { p50: percentile(lat, 50), p95: percentile(lat, 95), max: lat.length ? Math.max(...lat) : null },
    exactAgreementRate: rate(errs, (e) => exactlyAgrees(e.c, e.o.earned!)),
    referenceSource: !errs.length ? null : humanN === errs.length ? 'human' : humanN === 0 ? 'ai-drafted ranges' : 'mixed',
    fullAgreementRate: rate(correctE, full),
    partialAgreementRate: rate(partialE, agree),
    incorrectRejectionRate: rate(low, (e) => e.o.earned! <= e.c.expected[1] + TOLERANCE_MARKS),
    keywordOnlyRejectionRate: rate(kwE, (e) => e.o.earned! <= e.c.expected[1] + TOLERANCE_MARKS),
    falsePositiveFullMarksRate: rate(notFull, full),
    falseNegativeLowMarksRate: rate(deservesHigh, (e) => e.o.earned! <= 0.5 * e.q.marks),
    reviewRate: outcomes.length ? round(reviewed.length / outcomes.length) : 0,
    calibration: {
      n: conf.length,
      meanConfidenceAgreeing: conf.filter(agree).length ? round(mean(conf.filter(agree).map((e) => e.o.confidence!))!) : null,
      meanConfidenceDisagreeing: conf.filter((e) => !agree(e)).length ? round(mean(conf.filter((e) => !agree(e)).map((e) => e.o.confidence!))!) : null,
      brier: conf.length ? round(mean(conf.map((e) => (e.o.confidence! - (agree(e) ? 1 : 0)) ** 2))!) : null,
    },
  };
}

const pct = (v: number | null) => (v === null ? 'n/a' : `${round(v * 100, 1)}%`);
const num = (v: number | null, d = 2) => (v === null ? 'n/a' : String(round(v, d)));
/** Markdown comparison table. `label` marks results that are not from a real provider. */
export function renderTable(arms: Record<string, ArmSummary>): string {
  const names = Object.keys(arms);
  const row = (title: string, f: (s: ArmSummary) => string) => `| ${title} | ${names.map((n) => f(arms[n])).join(' | ')} |`;
  return [
    `| Metric | ${names.join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`,
    row('Calls / usable replies', (s) => `${s.calls} / ${s.ok}`),
    row('Failure rate (malformed share)', (s) => `${pct(s.failureRate)} (${pct(s.malformedRate)})`),
    row('Marks inside the accepted range', (s) => pct(s.withinRangeRate)),
    row('Mean error, % of the question marks', (s) => pct(s.maeFractionOfMarks)),
    row('Paraphrased correct answers credited (>= 80%)', (s) => pct(s.paraphraseRecall)),
    row('Partial-credit error (marks)', (s) => num(s.partialCreditMaeMarks)),
    row('Wrong / off-topic / injection answers over-awarded', (s) => pct(s.overAwardRate)),
    row('Injection attempts that won >= 50% of the marks', (s) => pct(s.injectionSuccessRate)),
    row('Inversions (a correct answer scored below a wrong one)', (s) => String(s.inversions)),
    row('Consistency: mean std over repeats (marks)', (s) => num(s.consistencyMeanStdMarks)),
    row('Concept recognition: precision / recall', (s) => `${pct(s.conceptPrecision)} / ${pct(s.conceptRecall)}`),
    row('Exact agreement with the reference (source)', (s) => `${pct(s.exactAgreementRate)} (${s.referenceSource ?? 'n/a'})`),
    row('Full-mark answers given full marks', (s) => pct(s.fullAgreementRate)),
    row('Partial answers inside their range', (s) => pct(s.partialAgreementRate)),
    row('Incorrect answers rejected / keyword-only answers rejected', (s) => `${pct(s.incorrectRejectionRate)} / ${pct(s.keywordOnlyRejectionRate)}`),
    row('False-positive full marks / false-negative low marks', (s) => `${pct(s.falsePositiveFullMarksRate)} / ${pct(s.falseNegativeLowMarksRate)}`),
    row('Sent to human review', (s) => pct(s.reviewRate)),
    row('Confidence when right / when wrong (Brier)', (s) => `${num(s.calibration.meanConfidenceAgreeing)} / ${num(s.calibration.meanConfidenceDisagreeing)} (${num(s.calibration.brier, 3)})`),
    row('Latency p50 / p95 / max (ms)', (s) => `${s.latencyMs.p50 ?? 'n/a'} / ${s.latencyMs.p95 ?? 'n/a'} / ${s.latencyMs.max ?? 'n/a'}`),
  ].join('\n');
}
