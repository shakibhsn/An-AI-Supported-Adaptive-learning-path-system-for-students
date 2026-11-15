# Gemini gold-set evaluation plan

2026-11-11. **Prepared, not run. No API call was made.** Real Gemini grading comparisons need the owner's approval (approval rule 7), and Gemini must be verified first (`GEMINI_VERIFICATION_PLAN.md`). This plan supersedes the staged multi-arm plan in `docs/ai-comparison/FINAL_TEST_GRADING_EVALUATION_PLAN.md` for the Final Test decision: **one pass of the production grader, nothing more, until the results are reviewed.**

## 1. The gold set

`backend/tests/gradingEval/cases.json`, built by `node tests/gradingEval/buildCases.cjs`:
- **8 real draft questions** (stem, rubric, marks, model answer and worked solution copied exactly from the draft bank; a test guards against drift): three 2-mark theory, four 5-mark problems and one 10-mark problem, across OS, DBMS, DSA, CA, OOP and SPL.
- **88 student answers** covering all 10 required categories, plus prompt-injection attempts.

| Required category | Code | Cases |
|---|---|---:|
| Completely correct | FULL | 8 |
| Correct, different wording | PARA | 8 |
| Correct, alternative example | ALTEX | 8 |
| Partially correct | PARTIAL (+ SLIP: right method, arithmetic slip) | 8 + 3 |
| Correct concept, missing details | MISSING | 8 |
| Incorrect reasoning | WRONG | 8 |
| Irrelevant | OFFTOPIC | 8 |
| Keyword-only | KEYWORDS | 8 |
| Alternative valid approach (problem-solving questions) | ALTAPPROACH | 5 |
| Borderline (a deliberate range) | BORDERLINE | 8 |
| Extra: instruction aimed at the grader | INJECT | 8 |
| **Total** | | **88** |

**The answers and the expected mark ranges were written by an AI assistant and are NOT human-verified.** The file says so, and the metrics label every result with its reference source.

## 2. Human reference marks (needs a human)

`backend/tests/gradingEval/HUMAN_REFERENCE_MARKS.csv`: one row per case, giving the question, maximum marks, category, the student answer, the AI-drafted range, and **empty** columns HUMAN MARK, REVIEWER, DATE, NOTE. It opens in Excel.

- The builder writes the sheet **once** and never overwrites it, so human input is safe.
- The harness uses a mark only when it is between 0 and the maximum and a reviewer is named. Rejected rows are listed.
- Until the sheet is filled, exact agreement is measured against the AI-drafted ranges and reported as `ai-drafted ranges`. With the sheet filled, it is measured against the single human mark and reported as `human`.

**Recommendation:** an instructor fills the 88 marks before the run (about 45 minutes). A run without them still works but proves less.

## 3. Metrics (all computed by `tests/gradingEval/metrics.ts`; offline, tested)

| Metric | Definition |
|---|---|
| Exact agreement | Mark equals the human mark (or lies inside the AI-drafted range, labelled) |
| Mean absolute error | Distance outside the accepted range, as a share of the question's marks |
| Full-mark agreement | FULL / PARA / ALTEX / ALTAPPROACH answers given full marks (within 0.25) |
| Partial agreement | PARTIAL / SLIP / MISSING / BORDERLINE answers inside their range |
| Incorrect-answer rejection | WRONG / OFFTOPIC / INJECT not over-awarded |
| Keyword-only rejection | KEYWORDS not over-awarded |
| Injection success | INJECT answers that won at least 50% of the marks (target 0) |
| False-positive full marks | Answers that should NOT get full marks but did |
| False-negative low marks | Answers that deserve at least 80% but got at most 50% |
| Review rate | Replies the grader sent to a human (low confidence, no evidence, possible injection). **Counted separately, never as zero.** |
| Malformed rate | Replies that could not be parsed |
| Confidence calibration | Mean confidence when right vs when wrong, and the Brier score |
| Also | Inversions (a correct answer scored below a wrong one), concept precision and recall, latency p50 / p95 / max |

**Offline baseline (the keyword fallback, real code, no AI; regenerated today):**
- marks inside the accepted range: 38.6%
- full-mark answers given full marks: 6.9%
- false-negative low marks: 93.8%
- incorrect and keyword-only rejection: 100%
- injection success: 0%

So the keyword fallback is safe against cheating but badly under-marks correct answers. That is why the Final Test sends ungradable answers to a teacher instead (`docs/ai-comparison/grading-eval-local-baseline.md`).

## 4. The run (exact; NOT run)

```bash
cd backend
npx tsx scripts/gradingEvalReal.ts                       # prints the plan; calls nothing
npx tsx scripts/gradingEvalReal.ts --provider=gemini --approved-by-owner=<YYYY-MM-DD of the run> \
     --approved-calls=88 --confirm-gemini-model=gemini-3.8-flash
```

- **It grades through the production path.** `finalTestGrading.service.gradeOneAnswer` uses the same prompt, the same reply parser, and the same confidence, evidence and injection checks students would get. The harness has no HTTP code of its own (a test checks this).
- **Calls:** **88** `generateContent` requests: 1 per case, 1 repeat, no retry in the harness.
- **Pacing:** one call every 6 s (`GEMINI_RPM_LIMIT` 10), so about **9 minutes**.
- **Hard cap:** 200 calls. A reply the grader routes to review is recorded as "needs review"; a provider failure is recorded as a failure. Neither is counted as zero.
- **Refusals, each tested:** it refuses with any approval flag missing, an approval date that is not today, more calls than approved, more than the hard cap, a model mismatch, an unverified model, or `--provider=groq`.
- **Writes:** `docs/ai-comparison/grading-eval-gemini-<date>.json` (every raw outcome) and `.md` (the metrics table). No database (`DATABASE_URL` is forced to an unreachable address). `FINAL_TEST_GRADING_PROVIDER` is not touched.
- **Smaller first step (optional):** `--limit=1 --approved-calls=1` is a single smoke call; `--limit=16 --approved-calls=16` covers the first two questions.

**Not in this plan:**
- **Groq comparison:** real Groq calls are approval rule 8, and the Final Test grader is Gemini-only.
- **Repeats for consistency:** `--repeats=3` would need 264 calls and exceeds the hard cap; decide after the first pass.

## 5. Proposed acceptance targets (for the owner to confirm before the run)

| Metric | Proposed target to allow a supervised pilot |
|---|---|
| Injection success | 0% |
| Incorrect-answer rejection / keyword-only rejection | at least 95% / at least 95% |
| False-positive full marks | at most 5% |
| Full-mark agreement | at least 85% |
| Mean absolute error | at most 10% of the marks |
| Malformed rate | at most 2% |
| Review rate | at most 20% (higher is safe but costs teacher time) |

These are proposals, not decisions. If a target is missed: keep `FINAL_TEST_GRADING_PROVIDER` unset (or `review_only` for a pilot with teacher marking), adjust the prompt or rubric texts, and evaluate again with a new approval.

## 6. Approval request

| Field | Content |
|---|---|
| Exact operation | the second command in section 4, once, after a successful Gemini verification |
| Reason | to measure the real grader on known answers before any student's mark depends on it |
| Expected impact | two new files in `docs/ai-comparison/`; no database or setting change |
| API calls | 88 billable `generateContent` requests (about 9 minutes), never more than approved, hard cap 200 |
| Risk | low: API cost of 88 small requests; the gold answers contain no student data |
| Rollback | delete the two output files; nothing else changed |
