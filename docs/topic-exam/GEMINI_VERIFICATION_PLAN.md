# Gemini verification plan

2026-11-11. **No real Gemini call was made.** Running the verification generates API usage, so it needs the owner's approval (approval rule 6).

## 1. Current state (read without printing any key)

| Item | State |
|---|---|
| `GEMINI_API_KEY` | set (value never printed) |
| `GEMINI_MODEL` | `gemini-3.8-flash` |
| Verification record (`backend/.runtime/gemini-verification.json`) | **missing**, so the model counts as UNVERIFIED |
| `FINAL_TEST_GRADING_PROVIDER` | **unset**: the Final Test uses the previous grading path. Gemini grading is built but OFF. |
| `GEMINI_ADVISOR_ENABLED` / `GEMINI_FALLBACK_ENABLED` | not set: the Adaptive Learning advisor and the Groq-to-Gemini fallback are off |
| Groq | primary for the tutor and adaptive features; unchanged |
| Earlier attempt | One verification attempt timed out under the OLD script (20 s / 30 s limits). The script was rewritten since (two stages, 60 s default, up to 180 s) and **the rewritten script has never been run against the real API**. |

## 2. What would run (exact)

```bash
cd backend
npx tsx scripts/verifyGemini.ts --timeout-ms=90000
```

| Stage | Request | Billable | Timeout | Retries |
|---|---|---|---|---|
| 1. Model lookup (`models.get`) | 1 | no (metadata only) | 15 s | 0 |
| 2. Generation (`generateContent`, output capped at 256 tokens) | 1 | **yes, one small request** | 90 s (`--timeout-ms`; default 60 s, maximum 180 s) | 0 (no hidden retry) |
| **Total** | **2 requests, 1 billable** | | | |

**State change:** only on success does it write `backend/.runtime/gemini-verification.json` (`{ ok, model, verifiedAt, latencyMs }`). On failure it writes nothing. It never prints the key.

**What the record does and does not switch on:**
- It enables **nothing by itself**.
- Gemini Final Test grading still needs `FINAL_TEST_GRADING_PROVIDER=gemini` (approval rule 9).
- The advisor still needs `GEMINI_ADVISOR_ENABLED=true`.
- Neither is set, so after a successful verification students see **no change**.
- The record is tied to the model name: if `GEMINI_MODEL` changes, the model is unverified again.

**Expected output:** a stage-by-stage report. Lookup: model found, `generateContent` supported, token limits. Generation: latency, finish reason, and whether text came back. A failure names the stage (lookup or generation; for a generation timeout, whether no response arrived or the body did not finish).

## 3. After a successful verification (separate approval)

**Optional single grading smoke call:** one real call through the production grading path, with one gold-set answer.

```bash
npx tsx scripts/gradingEvalReal.ts --provider=gemini --approved-by-owner=<that day> --approved-calls=1 --confirm-gemini-model=gemini-3.8-flash --limit=1
```

- 1 billable request.
- It checks that the real model returns parseable grading JSON within the timeout.
- It writes only `docs/ai-comparison/grading-eval-gemini-<date>.{json,md}`.
- It touches no database.

Then the gold-set evaluation, one pass (`GEMINI_GOLD_SET_EVALUATION_PLAN.md`).

## 4. Provider isolation (verified with mocks only, 2026-11-11)

| Suite | Result | What it proves |
|---|---|---|
| `tests/finalTestGrading.test.ts` | 111 / 111 | Final Test grading calls only Gemini (Groq is never used for it). The mode switch is honoured. Unverified Gemini means review, not a call. Rollback while queued means review. No real network. |
| `tests/geminiFallback.test.ts` | 56 / 56 | The optional Groq-to-Gemini fallback stays off unless enabled. The tutor stays on Groq. |
| `tests/geminiFallbackExam.test.ts` | 8 / 8 | Exam grading with the fallback stays within its rules |
| `tests/geminiRpm.test.ts` | 3 / 3 | One provider-wide Gemini request budget (`GEMINI_RPM_LIMIT`) |
| `tests/verifyGeminiScript.test.ts` | 13 / 13 | The verify script against a local mock server: two stages, timeouts, nothing written on failure, no key printed |

**Untested:** real Gemini reachability, real latency, the real per-minute quota of this key, and how `gemini-3.8-flash` handles the grading prompt. These are only learned from the approved run.

## 5. Approval request

| Field | Content |
|---|---|
| Exact operation | `npx tsx scripts/verifyGemini.ts --timeout-ms=90000` in `backend/` |
| Reason | Gemini grading, the advisor and the gold-set evaluation all require a verified model; it is unverified |
| Expected impact | On success one local file `backend/.runtime/gemini-verification.json`; no user-visible change |
| API calls | 2 requests, 1 billable small generation (at most 256 output tokens) |
| Risk | Very low: one small billable call. A failure changes nothing. |
| Rollback | Delete `backend/.runtime/gemini-verification.json`, and the model counts as unverified again |
