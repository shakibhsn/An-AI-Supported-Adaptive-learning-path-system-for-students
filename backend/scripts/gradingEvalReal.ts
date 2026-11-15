/**
 * REAL Gemini grading of the gold set: ONE pass through the production Final Test grading path (finalTestGrading.service.gradeOneAnswer, the same
 * prompt, parser, confidence / evidence / injection checks). It GENERATES BILLABLE API USAGE, so it is refused unless every approval flag is present.
 * NOT RUN in this phase. It never touches a database (DATABASE_URL is forced to an unreachable address) and never changes FINAL_TEST_GRADING_PROVIDER.
 *
 *   npx tsx scripts/gradingEvalReal.ts                                  # prints the plan (exact call budget) and exits; calls nothing
 *   npx tsx scripts/gradingEvalReal.ts --provider=gemini --approved-by-owner=<today, YYYY-MM-DD> --approved-calls=<N> \
 *        --confirm-gemini-model=<GEMINI_MODEL> [--limit=<cases>] [--repeats=1]
 *
 * Refuses when: a flag is missing; the approval date is not today; the planned calls exceed --approved-calls or the hard cap; the model does not match;
 * Gemini is not configured; the CURRENT model has no successful verification record (run scripts/verifyGemini.ts first, which also needs approval).
 * A reply the grader routes to review is recorded as "needs review" (never as zero). Output: docs/ai-comparison/grading-eval-gemini-<date>.{json,md}.
 * No key is printed.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.join(__dirname, '..', '.env') });           // does NOT override variables already set in the shell
process.env.DATABASE_URL = 'postgresql://eval:eval@127.0.0.1:1/eval_none';

export const HARD_CAP_CALLS = 200;
const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const refuse = (m: string): never => { console.error('REFUSING: ' + m); process.exit(2); };

(async () => {
  const { summarize, renderTable } = await import('../tests/gradingEval/metrics');
  const { attachHumanMarks, readSheet } = await import('../tests/gradingEval/humanMarks');
  const dir = path.join(__dirname, '..', 'tests', 'gradingEval');
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
  const { cases: all, report: human } = attachHumanMarks(data.cases, data.questions, readSheet(path.join(dir, 'HUMAN_REFERENCE_MARKS.csv')));
  const limit = arg('limit') ? Math.max(1, Math.floor(Number(arg('limit')))) : all.length;
  const repeats = arg('repeats') ? Math.max(1, Math.floor(Number(arg('repeats')))) : 1;
  const cases = all.slice(0, limit);
  const planned = cases.length * repeats;
  const rpm = Number(process.env.GEMINI_RPM_LIMIT || 10) || 10;
  const gapMs = Math.ceil(60000 / rpm);

  const approvalFlags = ['provider', 'approved-by-owner', 'approved-calls', 'confirm-gemini-model'];
  if (!approvalFlags.some((f) => arg(f) !== undefined)) {
    console.log(`Gold set: ${data.questions.length} questions, ${all.length} cases; human reference marks filled: ${human.filled}/${human.total}.`);
    console.log(`Planned: ${cases.length} cases x ${repeats} repeat(s) = ${planned} grading calls (1 Gemini generateContent each; a retryable failure is NOT retried in this harness).`);
    const b = await import('../src/services/geminiDailyBudget');
    console.log(`Free Tier daily budget: limit ${b.geminiDailyLimit()}, used today ${b.geminiDailyUsed()}, remaining ${b.geminiDailyRemaining()} (Pacific-time day ${b.pacificDay()}); a real run needs ${planned} and also --confirm-free-tier-project.`);
    console.log(`Pacing: one call every ${gapMs} ms (GEMINI_RPM_LIMIT ${rpm}), about ${Math.ceil((planned * gapMs) / 60000)} min. Hard cap ${HARD_CAP_CALLS} calls.`);
    console.log('NOT RUN: needs the owner\'s explicit approval and a verified Gemini model. No API call was made.');
    return;
  }
  for (const f of approvalFlags) if (!arg(f)) refuse(`--${f} is required`);
  if (arg('provider') !== 'gemini') refuse('only --provider=gemini is implemented (the Final Test grader is Gemini-only)');
  const today = new Date().toISOString().slice(0, 10);
  if (arg('approved-by-owner') !== today) refuse(`--approved-by-owner must be today's date (${today}): an approval is valid for one run on one day`);
  const approved = Number(arg('approved-calls'));
  if (!Number.isInteger(approved) || approved < 1) refuse('--approved-calls must be a positive integer');
  if (planned > approved) refuse(`the plan needs ${planned} calls but only ${approved} were approved (use --limit)`);
  if (planned > HARD_CAP_CALLS) refuse(`the plan needs ${planned} calls; the hard cap is ${HARD_CAP_CALLS}`);
  const gc = await import('../src/services/geminiClient');
  if (!gc.isGeminiConfigured()) refuse('Gemini is not configured (GEMINI_API_KEY / GEMINI_MODEL)');
  if (arg('confirm-gemini-model') !== gc.geminiConfig().model) refuse('--confirm-gemini-model does not match the configured GEMINI_MODEL');
  if (!gc.isGeminiVerified()) refuse('the configured Gemini model has no successful verification record (scripts/verifyGemini.ts, approval required)');
  // Free Tier only: a simple quota check BEFORE the first request
  const budget = await import('../src/services/geminiDailyBudget');
  if (budget.isRealGeminiEndpoint(gc.geminiConfig().baseUrl)) {
    if (!process.argv.includes('--confirm-free-tier-project')) refuse('--confirm-free-tier-project is required: confirm in AI Studio -> Projects that the project behind this key is on the Free tier with NO billing linked');
    const left = budget.geminiDailyRemaining();
    if (planned > left) refuse(`the plan needs ${planned} requests but only ${left} remain in today's budget (GEMINI_DAILY_REQUEST_LIMIT ${budget.geminiDailyLimit()}, ${budget.geminiDailyUsed()} used; resets at midnight Pacific time). Run fewer cases with --limit, or on another day. Also compare with the daily limit shown in AI Studio.`);
  }

  // ---- approved: one pass ----
  const { gradeOneAnswer } = await import('../src/services/finalTestGrading.service');
  const { newPendingGrading } = await import('../src/services/finalTestGradingCore');
  const Q = new Map<string, any>(data.questions.map((q: any) => [q.id, q]));
  let calls = 0;
  const counted: typeof gc.callGemini = async (req) => { if (calls >= approved) throw new Error('approved call budget exhausted'); calls++; return gc.callGemini(req); };
  const outcomes: import('../tests/gradingEval/metrics').Outcome[] = []; const raw: any[] = [];
  let stoppedEarly = '';
  for (let r = 0; r < repeats && !stoppedEarly; r++) for (const c of cases) {
    if (stoppedEarly) break;
    const q = Q.get(c.question)!; const t0 = Date.now();
    const served = { id: c.id, questionType: q.questionType, question: q.stem, subtopic: q.subtopic ?? null, maxScore: q.marks, rubric: q.rubric, reference: { modelAnswer: q.modelAnswer, ...(q.workedSolution ? { workedSolution: q.workedSolution } : {}) } };   // exactly what the bank stores for the grader
    const out = await gradeOneAnswer(served as any, c.answer, newPendingGrading(q.marks, new Date().toISOString()), { call: counted });
    const g = out.grading, ms = Date.now() - t0;
    if (out.kind === 'retry') outcomes.push({ caseId: c.id, repeat: r, ok: false, failure: 'rate_limited', ms });
    else if (g.state === 'NEEDS_REVIEW') {
      const malformed = g.reviewReasons.includes('MALFORMED_RESPONSE'), providerFail = g.reviewReasons.includes('PROVIDER_FAILURE') || g.reviewReasons.includes('PROVIDER_NOT_READY') || g.reviewReasons.includes('QUOTA_EXHAUSTED') || g.reviewReasons.includes('RATE_LIMITED');
      outcomes.push(malformed || providerFail ? { caseId: c.id, repeat: r, ok: false, failure: malformed ? 'malformed' : 'unavailable', ms }
        : { caseId: c.id, repeat: r, ok: true, needsReview: true, suggested: g.suggestedAwarded ?? undefined, confidence: g.confidence ?? undefined, matched: g.correctConcepts, ms });
    } else outcomes.push({ caseId: c.id, repeat: r, ok: true, earned: g.awarded ?? 0, matched: g.correctConcepts, confidence: g.confidence ?? undefined, ms });
    raw.push({ caseId: c.id, repeat: r, kind: out.kind, state: g.state, awarded: g.awarded, suggested: g.suggestedAwarded, confidence: g.confidence, reasons: g.reviewReasons, model: g.model, ms });
    console.log(`${c.id}: ${g.state} ${g.awarded ?? '-'} / ${q.marks} (${ms} ms)`);
    // quota stop: a daily quota (ours or Google's) or repeated rate limits end the run; the partial results are still written
    if (g.reviewReasons.includes('QUOTA_EXHAUSTED') || g.reviewReasons.includes('RATE_LIMITED')) { stoppedEarly = g.reviewReasons.includes('QUOTA_EXHAUSTED') ? 'daily quota exhausted' : 'rate limit'; console.error(`STOPPED: ${stoppedEarly}. Partial results follow; nothing more is sent.`); break; }
    if (out.kind === 'retry') { stoppedEarly = 'provider rate limit (HTTP 429)'; console.error(`STOPPED: ${stoppedEarly}. Partial results follow; nothing more is sent.`); break; }
    await new Promise((res) => setTimeout(res, gapMs));
  }
  const done = cases.filter((c: any) => outcomes.some((o) => o.caseId === c.id));        // after an early stop, only the cases that were actually sent
  const s = summarize(done, data.questions, outcomes);
  const base = path.join(__dirname, '..', '..', 'docs', 'ai-comparison', `grading-eval-gemini-${today}`);
  fs.writeFileSync(base + '.json', JSON.stringify({ model: gc.geminiConfig().model, date: today, stoppedEarly: stoppedEarly || null, calls, approvedCalls: approved, humanMarks: human, summary: s, raw }, null, 1));
  fs.writeFileSync(base + '.md', [`# Gemini Final Test grading on the gold set (${today})`, '', `REAL run, one pass, ${calls} API calls (approved ${approved})${stoppedEarly ? `. **STOPPED EARLY (${stoppedEarly}): partial results, ${done.length} of ${cases.length} cases**` : ''}. Reference: ${s.referenceSource} (${human.filled}/${human.total} human marks).`, '', renderTable({ gemini: s }), ''].join('\n'));
  console.log(renderTable({ gemini: s }));
  console.log(`calls made: ${calls}; written ${path.basename(base)}.json / .md`);
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
