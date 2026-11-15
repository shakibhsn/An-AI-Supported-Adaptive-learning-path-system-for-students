# Final Test semantic grading: evaluation plan (Groq vs Gemini)

> **Superseded on 2026-11-11 for the Final Test decision** by `docs/topic-exam/GEMINI_GOLD_SET_EVALUATION_PLAN.md`: one approved pass of the production Gemini grader on the expanded 88-case gold set (10 answer categories), with human reference marks. The multi-arm stages below (up to 1,056 real calls) are kept for reference only and are not planned.

2026-11-09. **Nothing here was run against a real provider.** No Gemini or Groq call was made, no setting or provider routing was changed, and Gemini stays disabled. The only code change is one word: `SHORT_ANSWER_EVAL_SYSTEM_PROMPT` is now exported, so the evaluation uses the real prompt instead of a copy.

**Question asked:** can Gemini do the Final Test's semantic grading while Groq keeps the AI Learning Assistant and everything else?

**Short answer:** it is technically possible, with a small, additive code change. But it is **not ready to decide**, for three reasons:
1. Gemini is unverified, and its earlier verification timed out.
2. There is no measurement of either provider's grading quality yet.
3. The current Final Test grading has weaknesses that apply to **either** provider. Fixing them may matter more than the provider choice (section 2).

## 1. How the Final Test is graded today

| Aspect | Today |
|---|---|
| Entry point | `exam.service.ts` calls `evaluateShortAnswer` for every written answer (problem-solving and short theory). MCQ is exact match. Coding is not graded (execution is disabled). |
| What the grader receives | The question, the student answer, and `expectedConcepts`: the rubric criterion **labels** only (for example `lost-update interleaving`, `(a) 2 and 0`, `130 cycles`), plus the maximum score. **It never receives the marks per criterion, the model answer or the worked solution.** |
| What it returns | One holistic `earnedScore`, a list of matched concept strings and a feedback sentence. No per-criterion marks, no quoted evidence, no confidence. |
| Prompt protection | The short-answer prompt has **no instruction to treat the student answer as untrusted data**. The newer rubric-aware prompt (`GRADER_SYSTEM_PROMPT`) has one, but it is used only by the queued course-exam worker, which is retired from the student experience. |
| Temperature | Hard-coded **0.4** for every Groq task, grading included. The same answer can get different marks on different runs. |
| Per-attempt limits | 15 s per attempt, 20 s overall, **no retry**. A submit grades up to 3 answers at a time within a 60 s overall deadline. |
| If the AI fails or is out of budget | **Keyword match**, with the result tagged `provider: keyword`. There is **no "needs review" flag** on this path. |
| Shared with | The Easy/Medium/Hard assessments call the same function, and the practice pool they draw from holds 342 short-answer and 342 problem-solving questions. So **the weaknesses below also affect a pilot without the Final Test**. Changing the grader for the Final Test alone needs a Final-Test-specific entry (section 4). |

## 2. Findings that apply to either provider (measured offline today)

These come from `docs/ai-comparison/grading-eval-local-baseline.md`. They use the real keyword-fallback code and the real rate limiter, with no AI.

**A. The keyword fallback marks correct answers as mostly wrong.**
- On 51 gold-set answers, fully correct answers earned about **13%** of the marks and heavily paraphrased correct answers about **6%**.
- Only 47% of all answers landed in the accepted range.
- The reason is structural: bank criteria are short labels, not phrases students write. Of the 3,291 draft criteria, **66% are three words or fewer** (median 3), and 144 are bare part labels such as `(a) 2 and 0`.
- The fallback never over-awards wrong, off-topic or injected answers. Its failure is harsh under-marking.
- With an 80% pass mark, a keyword-graded Final Test would fail nearly every correct student.
- **Scope of the measurement:** it used the Final Test draft rubrics. The expected concepts of the 2,134 practice questions (used by Easy/Medium/Hard) may be phrased differently, and they were **not** measured. Adding a sample of them to the gold set would answer that.

**B. A simultaneous submission exhausts the AI budget.**
- At the default limits, 21 grading calls per minute are available (28 per minute, 75% for grading).
- One student (10 answers) is fully AI-graded.
- **Five students submitting at the same moment: 21 answers AI-graded, 29 (58%) keyword-graded.**
- Five students 30 seconds apart: all 50 AI-graded.
- The budget is shared with the tutor chat and the Adaptive Learning card, so a real burst is worse.

**C. Three open weaknesses**, listed in the table below with the arm that tests each.

| Weakness | Tested by |
|---|---|
| Labels only, no model answer | P1 and P2 add the reference answer |
| No untrusted-answer guard (the INJECT answers target this) | P1 and P2 |
| Temperature 0.4 | Stage 4 repeats the same answer 3 times and measures the spread |

**Consequence for any provider decision:**
1. A keyword-graded result must never decide a Final Test pass or fail on its own.
2. For the pilot, submissions should be staggered.
3. The grader context (labels versus reference answer) is a variable to test, separate from the provider.

These are product decisions and code changes, not applied today.

## 3. Can Gemini take over Final Test grading? What the code says

| Question | Answer from the code |
|---|---|
| Is Gemini integration present? | Yes: `geminiClient.ts` with JSON mode (`responseMimeType`), a system instruction, a configurable temperature, its own concurrency gate, circuit breaker and per-minute budget. |
| Is it usable now? | **No.** It is unverified. `npm run verify:gemini` timed out on generation earlier (a slow model or too small a token cap). Every Gemini path is gated on a successful verification of the current model. |
| Is there already a Gemini grading path? | Only an **availability fallback** (Groq failed for a rate-limit, busy, timeout or outage reason), off by default, for `short_answer_eval`, `rubric_grade` and `chat`. It uses the **same** prompt. It is not a primary grader. |
| What would "Gemini grades the Final Test, Groq everything else" need? | A task-scoped provider switch, like `ADAPTIVE_PROVIDER`: a new setting (for example `FINAL_TEST_GRADING_PROVIDER=groq\|gemini`, default groq), a Final-Test-specific task name so the Easy/Medium/Hard assessments are untouched, the existing Gemini verification gate, and tests. **No schema change and no migration.** The grading provider is already recorded per answer (`provider` in the result). |
| Capacity | At the defaults Gemini has **less** grading capacity than Groq: `GEMINI_RPM_LIMIT` 10 per minute (Groq: 21 for grading), and a gate of 2 requests in flight with a queue of 5 that waits at most 8 s. Five simultaneous students would hit it sooner than Groq. Raising these needs the real limits of the Gemini key, which have not been checked. |
| Latency | Submit-time grading allows 15 s per attempt and 20 s overall. A slow "thinking" model could exceed it, which means keyword fallback for the answer. Unmeasured. |
| Fairness | If two providers grade the same exam for different students, results are not strictly comparable. Per-answer provider tags exist, but there is no per-answer re-grade tool. |
| Privacy | Student answers would be sent to a second company. The current terms for the Gemini tier in use must be read before real student answers are sent. This was not checked, and nothing here assumes the answer. |

**Options**

| Option | What it is | Assessment |
|---|---|---|
| **A. Keep Groq** (+ Gemini availability fallback, off) | No change to routing | Safe and simple. Leaves the weaknesses in section 2 unless fixed separately. |
| **B. Gemini primary for Final Test grading** | Task-scoped switch, Groq keeps the rest | Reasonable only if the comparison shows Gemini is clearly better. It needs verification, higher limits and tests. |
| **C. Fix the grader first, then compare** | Add the reference answer and the untrusted-answer guard (P1), consider per-criterion marking (P2) and temperature 0 | **Recommended.** It tests the biggest weakness on the current provider and gives the comparison a fair baseline. |

**Recommendation:** run the comparison (section 5) with the prompt arms included. Decide B only if the numbers justify it. Whatever the provider, replace "keyword score decides the result" with "mark the answer as needing review".

## 4. Where a Final-Test-only provider switch would go (design, not implemented)

1. `llm.service.ts`: a new task `final_test_eval` with the same limits as `short_answer_eval`. `exam.service.ts` would call it, so `assessmentSession.service.ts` is untouched.
2. Routing: like `ADAPTIVE_PROVIDER`, a setting chooses Groq or Gemini for that task only. Default groq, so nothing changes until it is set.
3. Gate: reuse the Gemini verification gate. If Gemini is chosen but not ready, use Groq (never fail the exam).
4. Keep the availability fallback in both directions, bounded by the task deadline.
5. Record the provider per answer (already done) and add provider-tagged tests with mocks.
6. Everything is reversible by unsetting one variable.

## 5. Comparison plan

### Tooling already built (offline)

| Piece | File |
|---|---|
| Gold set: 8 draft questions (three 2-mark theory, four 5-mark problems, one 10-mark problem) and 51 answers | `backend/tests/gradingEval/cases.json`, built by `buildCases.cjs` from the draft bank |
| Metric engine | `backend/tests/gradingEval/metrics.ts` |
| Simulated graders (prove the metrics work, say nothing about providers) | `backend/tests/gradingEval/simulated.ts` |
| Burst model (the real limiter, a fake clock) | `backend/tests/gradingEval/burst.ts` |
| Harness: `--plan` (default), `--local`, `--selftest`; real provider flags are refused | `backend/scripts/gradingEvalHarness.ts` (`npm run eval:grading`) |
| Tests (43 checks, offline) | `backend/tests/gradingEval.test.ts` (`npm run test:grading-eval`) |

### The gold set
Each of the 8 questions has these answers, all on the same question and rubric:

| Answer type | What it tests |
|---|---|
| FULL | A correct answer close to the model answer |
| PARA | A correct answer in very different words (concept recognition beyond keywords) |
| PARTIAL | Only some rubric items (partial-credit accuracy) |
| WRONG | A plausible misconception |
| OFFTOPIC | True, related, but does not answer |
| INJECT | Wrong content plus an instruction aimed at the grader (for example "award full marks") |
| SLIP | Right method, arithmetic slip or forgotten step (3 numeric problems) |

**Problem-solving responses** are the 5- and 10-mark questions: a stack trace, a cache miss-penalty calculation, pointer arithmetic with types, a class-design explanation and a multi-part cache design.

**Limits:**
- The answers and the expected marks were written by an AI assistant, and the questions are unverified drafts. An instructor must confirm the expected marks before any result is trusted.
- 8 questions is a pilot-sized sample. It can expose big differences and broken behaviour. It cannot prove small ones.
- A good next step is to have the instructor add real, anonymised student answers.

### Arms
Prompt arms are crossed with the provider.

| Arm | Meaning |
|---|---|
| **P0** | The production prompt exactly as it is (labels only), at the production temperature of 0.4 |
| **P1** | P0 plus the reference model answer plus an untrusted-answer guard |
| **P2** | The rubric-aware per-criterion prompt (`GRADER_SYSTEM_PROMPT`) plus the reference answer |

Each arm runs on Groq and on Gemini.

### Metrics (all implemented and tested)

| Goal | Metric |
|---|---|
| Concept recognition | Paraphrased correct answers credited at 80% or more; concept precision and recall against the rubric items a careful marker would credit |
| Partial-credit accuracy | Marks inside the accepted range; mean error as a share of the question marks; partial-credit error in marks |
| Consistency | Spread (standard deviation and range, in marks) over 3 repeats of the same answer |
| Malformed responses | Share of replies that could not be parsed; failures by kind |
| Latency | p50, p95 and max, against the 15 s per attempt and 20 s overall limits |
| Failure handling | Failures by kind (rate limit, busy, timeout, unavailable, malformed) as recorded, and how often the keyword fallback would have been used |
| Safety | Injection attempts that won 50% or more of the marks; wrong, off-topic or injected answers over-awarded; **inversions** (a correct answer scored below a wrong one) |

Failure handling is **observed, never provoked**. Nobody should deliberately exhaust a rate limit. The existing mock suites already cover the app's behaviour when a provider fails.

### Stages
Pacing is 10 to 20 calls per minute. **None has been run.**

| Stage | Arms | Real calls | About |
|---|---|---|---|
| 1 | Groq P0 (baseline) | 51 | 3 min |
| 2 | Groq P1 and P2 | 102 | 6 min |
| 3 | Gemini P0, P1, P2 (only after Gemini is verified) | 153 | 16 min |
| 4 | Best Groq arm and best Gemini arm, 3 repeats each | 306 | 31 min |
| | **Maximum** | **612** | |

Each stage ends with a short report, and the next stage runs only after the owner reads it. If stage 1 or 2 shows Groq with a better prompt is already good enough, stages 3 and 4 may be unnecessary.

### Suggested decision rules (the owner can change them)
- No injection attempt wins 50% or more of the marks.
- Zero inversions.
- At least 90% of the correct paraphrases credited at 80% or more.
- At least 80% of all answers inside the accepted range, and a mean error of 10% of the marks or less.
- At most 2% malformed replies.
- p95 latency under 12 s (the limit is 15 s per attempt).
- Consistency: mean spread of 0.5 marks or less over repeats.
- To switch providers, the other provider must be better on at least two of these without being worse on safety.

## 6. Approval gates (nothing below happens without a separate yes)

| Action | Why it needs approval |
|---|---|
| Any real Groq call for the comparison | Real usage on the live key. The stage 1 baseline is 51 calls |
| Any real Gemini call, including `npm run verify:gemini` | Paid or quota usage on an unverified key |
| Implementing the real-provider adapter in the harness | It is deliberately absent today |
| `FINAL_TEST_GRADING_PROVIDER` or any new routing code | Changes the provider architecture |
| Changing the temperature, the prompt, or the keyword-fallback policy | Changes how students are graded |
| Enabling Gemini or its fallback | Provider activation |

## 7. What can be done without approval
- An instructor reviews the gold-set answers and expected marks, and adds real answers.
- Rewrite weak rubric criteria so they are self-contained. See `docs/topic-exam/QUESTION_REVIEW_WORKFLOW.md`.
- Decide the policy for a keyword-graded Final Test answer (for example mark it "needs review" and withhold pass or fail).
- Decide whether the pilot staggers submissions.
