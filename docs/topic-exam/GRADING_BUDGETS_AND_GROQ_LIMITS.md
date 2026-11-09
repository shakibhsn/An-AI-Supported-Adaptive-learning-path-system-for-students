# Grading budgets, queueing and Groq rate limits (design only; NOT implemented)
Owner decision (this round): **do not assume or hardcode Groq limits.** The limits for the configured model have not been confirmed here. Everything below is configuration with safe defaults; no API key is requested, read, printed or stored by this document, and none is needed to apply it.

## 1. Where to find your exact limits (you do this; you never paste the key)
1. Sign in at the Groq Console (console.groq.com) with the account that owns the key.
2. Open **Settings -> Limits** (also reachable from the account menu as "Limits" / "Rate limits"). The page lists, per model and per plan tier: **RPM** (requests/minute), **RPD** (requests/day), **TPM** (tokens/minute), **TPD** (tokens/day). Find the row for the model in `XAI_MODEL` (the grading model).
3. Cross-check at runtime without any extra cost: every Groq API response carries rate-limit headers (`x-ratelimit-limit-requests`, `x-ratelimit-remaining-requests`, `x-ratelimit-limit-tokens`, `x-ratelimit-remaining-tokens`, reset times), and a 429 includes `retry-after`. The design reads these headers and **self-corrects** if configured budgets are higher than reality.
4. Send me only the four numbers (RPM, RPD, TPM, TPD) for the model, plus your plan tier. Never the key. Limits also change by tier and over time, so these are settings, not constants.
(Console layout and header names are from Groq's published documentation as I know it; confirm against your console, which is authoritative.)

## 2. Configuration (all adjustable, all with safe defaults; none is a Groq claim)
| Setting | Default | Meaning |
|---|---|---|
| `GRADING_ENABLED` | `true` | Master switch for the async worker |
| `GRADING_WORKER_CONCURRENCY` | `2` | Parallel grading calls; clamped to `GROQ_MAX_CONCURRENT - 2` (existing shared gate, default 6) so interactive features keep at least 2 slots |
| `GRADING_RPM_BUDGET` | `15` | Requests/minute the worker may use. **Set to ~50-70% of your real RPM** |
| `GRADING_TPM_BUDGET` | `6000` | Tokens/minute the worker may use. **Set to ~50-70% of your real TPM** |
| `GRADING_DAILY_REQUEST_BUDGET` / `GRADING_DAILY_TOKEN_BUDGET` | unset (off) | Optional guards for RPD/TPD |
| `GRADING_EST_TOKENS_PER_CALL` | `1100` | Prompt ~500 + output cap 600 (existing `shortAnswerEval` budget); refined from observed `usage` |
| `GRADING_MAX_ATTEMPTS` | `5` | 1 try + 4 retries |
| `GRADING_BACKOFF_BASE_MS` / `_MAX_MS` | `2000` / `120000` | Exponential backoff with jitter; a 429 `retry-after` overrides it when longer |
| `GRADING_BREAKER_FAILURES` / `_COOLDOWN_MS` | `5` / `60000` | Pause the whole queue after repeated provider failures |
| `GRADING_JOB_LEASE_MS` | `120000` | A claimed job not finished in time is released and re-queued |
| `GRADING_HEADER_AUTOTUNE` | `true` | Lower effective budgets when response headers show less headroom than configured |
Existing shared settings that stay as they are: `GROQ_MAX_CONCURRENT`, `GROQ_MAX_QUEUE`, `GROQ_QUEUE_WAIT_MS`, `GROQ_BREAKER_*`. Defaults are deliberately low so a wrong guess is slow, not harmful; raising them is a config change after you read the console.

## 3. Queue and rate-limit behaviour
- **Submit never calls Groq.** It stores the attempt as `SUBMITTED_GRADING_PENDING`, creates one `AnswerGradingJob` per written answer (MCQ is graded locally and immediately), and returns at once.
- **Claiming:** worker loop uses `SELECT ... FOR UPDATE SKIP LOCKED` on due jobs, oldest first, sets a lease. Several backend processes cannot grade the same job.
- **Token buckets:** a request-per-minute bucket and a token-per-minute bucket. A job starts only when both have room for `GRADING_EST_TOKENS_PER_CALL`. Otherwise it waits (`nextAttemptAt`), it is not failed.
- **429 / 5xx / timeout:** job goes back to `QUEUED` with exponential backoff + jitter (`retry-after` honoured), attempt counter +1, a `GradingEvent` row records it. The breaker pauses the queue after repeated failures.
- **Permanent failure** (after max attempts, or a malformed model reply): the job becomes `NEEDS_REVIEW`; the answer gets the existing keyword fallback score as a **provisional** mark, labelled provisional, and appears in the human review queue. Nothing is silently lost.
- **Partial results:** MCQ and already-graded answers are visible immediately as "provisional"; the official pass/fail is only set when every answer is `GRADED` or `REVIEWED`.
- **Idempotency / audit:** job key `(attemptId, questionId)` is unique, so a retry or a duplicate submit cannot create a second grade. Every state change is an append-only `GradingEvent`.
- **Backpressure:** answers are always accepted; the student sees an honest ETA computed from queue depth and the configured budgets. A developer dashboard shows depth, oldest job age, 429 rate, NEEDS_REVIEW count.

## 4. Capacity formula (fill with YOUR numbers)
Per submission: at most 40 calls (24+16 written answers; fewer if the exam has MCQ) and about 40 x 1,100 = 44,000 tokens.
- Submissions/minute the worker can clear = `min(GRADING_RPM_BUDGET / 40, GRADING_TPM_BUDGET / 44000)`.
- Time to grade one submission = `max(40 / GRADING_RPM_BUDGET, 44000 / GRADING_TPM_BUDGET)` minutes.
Examples (arithmetic only, NOT Groq facts): with RPM 15 / TPM 6,000 the TPM bucket dominates (44,000 / 6,000 = about 7.3 min per submission, about 8 submissions/hour). If your real limits allow RPM 30 / TPM 60,000, set budgets near 20 / 40,000 and one submission clears in about 2 min. A cohort of N simultaneous submitters needs about N x that time, which is why submit is asynchronous and why a pilot should start with small groups.
If daily limits (RPD/TPD) are tight, the daily-budget guards stop the worker cleanly and the rest queues for the next day instead of failing.

## 5. Failure handling summary
| Situation | Behaviour |
|---|---|
| Groq 429 | back off (`retry-after` wins), requeue, event logged, auto-tune budgets down |
| Groq down / breaker open | queue pauses; answers stay saved; students see "grading delayed" |
| Bad model reply | one retry, then `NEEDS_REVIEW` with provisional keyword score |
| Backend restart mid-grade | lease expires, job re-queued; unique key prevents double grade |
| Key missing/invalid | worker disabled with a clear admin warning; all jobs wait; keyword provisional scores available; key value never logged (existing logger redacts `XAI_API_KEY`) |
| Interactive features need AI | protected by the clamp: worker never uses the last 2 shared slots |

## 6. Not decided / needs you
Real RPM, TPM, RPD, TPD for the grading model and your plan tier (section 1). Until then the defaults above apply and the pilot is sized small. No key, no change to `.env`, nothing implemented.
