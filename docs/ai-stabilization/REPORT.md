# Minova Edu - Dual AI Stabilization: implementation report

Branch: `feature/ai-stabilization` (checkpoint commits; `frontend/index.html` is deliberately NOT committed).
Scope: only the approved decisions. The adaptive engine, mastery maths, assessment thresholds, prerequisites, schema and the dev database were not changed.

## 1. What changed (by approved decision)

| # | Decision | Implemented |
|---|---|---|
| 1 | Labeled Groq fallback for the Gemini advisor **only** | `advisor.service.ts`: Gemini first (1 retry); on any Gemini failure ONE Groq call, response carries `provider:'groq'`, `fallback:true` and a student-visible notice. Both fail -> friendly 503. `ADVISOR_GROQ_FALLBACK=false` disables it. No other feature falls back, and nothing falls back for grading or path decisions. |
| 2 | Student-controlled Continue (Bangla truncation) | Backend detects `finish_reason=length`, trims to the last complete paragraph/sentence (handles the Bengali danda and code fences), returns `canContinue`. Continue is an atomic claim (double click -> 409, no second paid call), keeps the conversation as context, hands the claim back if the continuation fails, and cannot be used by another student. Frontend button appears only when `canContinue`. |
| 3 | Minimal frontend | Chat controls disabled while a request runs; AI replies written with text nodes (never `innerHTML`); Continue button; practice-attempt submit guarded. Diagnostic/assessment/follow-up buttons already disabled themselves (left as is). |
| 4 | `minova_test` database | Created and migrated by `scripts/setupTestDb.ts` (guards: name must be `minova_test` and differ from dev). `.env.test` is git-ignored. Every integration run re-verifies `current_database()` before any write. |
| 5 | Quotas / billing | See section 3. No paid test was run. |
| 6 | Gemini 503 | Re-diagnosed `gemini-3.8-flash` (see section 4). No alternative model was probed. |
| 7 | AIInteraction retention | Inspected only; proposal in section 5. Nothing deleted. |

Plus the reliability plan you approved: request IDs and structured logs, safe client errors, per-student rate limit, bounded retries with exponential backoff + full jitter, concurrency gate, circuit breaker, task token budgets, conversation history, atomic assessment submission, idempotent submits.

## 2. Files

New: `services/aiReliability.ts`, `services/geminiClient.ts`, `services/advisor.service.ts`, `middleware/requestId.middleware.ts`, `middleware/idempotency.middleware.ts`, `utils/logger.ts`, `utils/textCompleteness.ts`, `scripts/setupTestDb.ts`, `scripts/verifyGemini.ts`, `tests/reliability.test.ts`, `tests/integration.test.ts`, `tests/integration/testEnv.ts`, `tests/frontendSafety.test.ts`.

Modified: `services/llm.service.ts` (transport, budgets, truncation, history; exported function names unchanged), `controllers/ai.controller.ts`, `controllers/assessment.controller.ts` (submit only), `services/learningPath.service.ts` (supersede + create in one transaction), `app.ts`, `middleware/auth.middleware.ts` (error handler logging only), `routes/ai.routes.ts`, `routes/{diagnostic,practice,followUp}.routes.ts`, `.env.example`, `package.json`, `tsconfig.json`, `.gitignore`, `frontend/index.html` (uncommitted).

Untouched (verified by `git diff`): `mastery.service.ts`, `assessment.service.ts` (thresholds, scoring helpers), `adaptiveEngine.service.ts`, Prisma schema and migrations.

## 3. Quotas and billing (measured, not assumed)

- **Groq `openai/gpt-oss-120b`, from live response headers:** 1,000 requests and **8,000 tokens per minute**. Your tier was not identified; these values look like a free/low tier (inference). A daily token cap is not exposed in headers - check the Groq console.
- **What 8,000 tokens/minute means for the pilot:** one chat turn is about 500 tokens in plus 600-1,300 out, so the *whole class* gets roughly 3-5 replies per minute. Request count (1,000/day) is not the bottleneck; tokens per minute is. Raising the Bangla/English budgets (needed for complete answers) makes each reply larger. Bursts will hit HTTP 429; the app now honours Retry-After, queues briefly and then shows a friendly "busy" message. **Recommended: upgrade the Groq tier before 30 students use it at once, and set `GROQ_MAX_CONCURRENT=3` until then.**
- **Gemini:** billing status cannot be verified through the API (no billing/quota endpoint is exposed to an API key; `models.get` returns 200 but no limits). Check AI Studio. All Gemini generation attempts so far failed (503/timeout), so none should have been billed.
- **API usage in this task:** Gemini - 3 tiny diagnostic generations plus `models.get` lookups (all 503/timeout); Groq - 1 tiny call to read headers. Everything else used mocked providers.

## 4. Gemini status and alternative-model proposal

`gemini-3.8-flash`: `models.get` -> 200 (exists, 1M input / 65k output), but generation returns HTTP 503 "high demand" (earlier: timeouts). Re-checked with `npm run verify:gemini`: still 503; **no verification record written, so the advisor is OFF**.

Proposal (needs your approval - nothing probed yet), one ~20-token request each, stop at the first that verifies:
1. Wait and retry `gemini-3.8-flash` off-peak (free).
2. `gemini-3.7-flash` -> `gemini-3.6-flash` -> `gemini-3.5-flash` -> `gemini-3.1-flash-lite` (pinned IDs from your key's model list).
Avoid `*-preview` and `*-latest` aliases for the pilot (behaviour can change silently). `gemini-2.5-flash` is unavailable to your key (404, closed to new users).
Then run one real advisor report on test data before enabling it.

To enable once a model verifies: set `GEMINI_MODEL`, run `npm run verify:gemini`, then set `GEMINI_ADVISOR_ENABLED=true`. Changing the model automatically disables the advisor until re-verified.

## 5. AIInteraction retention - findings and proposal (nothing deleted)

Findings (dev DB, aggregate counts only): 42 rows, 23 students, 192 kB, 2026-09-21 to 2026-11-02. Types: chat 30, personalize 9, analyze_progress 3. Each row stores the **full student message and the full AI reply** with user, course, topic and timestamp. No email-like, phone-like, long-ID or credential-word patterns were found in chat messages (a regex check, not proof - free text can hold anything). One `personalize` row stores an internal error string. `User` and `Course` foreign keys are `RESTRICT`, so a student with AI rows cannot be deleted until those rows are.

How the app uses the data: the UI shows no chat history; the server reads only the last 30 minutes (conversation context and Continue) and 30 minutes / 1 hour (advisor cache and cap). So anything older than a day has **no functional value for students**; its only value is debugging and usage statistics.

Proposed policy (for approval):
- **30 days:** blank `userMessage` and `aiResponse` (keep the row: type, user, course, topic, time) - keeps usage counts, removes free text.
- **12 months:** delete the row.
- **On request:** delete all of one student's AI rows (needed before a user can be removed).
- Implemented as `scripts/pruneAiInteractions.ts`, **dry-run by default**, run manually or scheduled after you approve; plus a one-line notice to students that AI chats are kept for 30 days.
Effect: debugging a complaint needs the text, so reports must come within 30 days (logs keep request IDs and outcomes indefinitely, without text). Students lose nothing.

## 6. Test results

| Suite | Result |
|---|---|
| Typecheck (`tsc --noEmit`) | clean |
| Adaptive engine (existing) | 20 / 20 |
| Comparison harness (existing) | 38 / 38 |
| Reliability primitives, text completeness, logger privacy | 36 / 36 |
| Integration on `minova_test` (real Express + real PostgreSQL, providers mocked) | 68 / 68 |
| Real Chromium against your `index.html` (API stubbed) | 12 / 12 |

Highlights proven by tests: two simultaneous assessment submits -> one 200 + one 409, grader called once, mastery blended once; a grading failure writes nothing and releases the attempt; student B cannot submit or continue student A's items and never sees A's conversation; double-clicking Continue makes one API call; 503 is retried exactly 1+2 times and the browser never sees provider text; 429 honours Retry-After; invalid key is not retried; breaker opens and recovers; limiter is per student; advisor stays off until flag + verification match, sends only a de-identified digest, strips URLs and invented topics, changes no mastery/path/assessment row, caches for 30 minutes, caps at 3 per hour, labels Groq answers, and shows a friendly error when both fail; logs contain no student text and no keys; HTML in an AI reply is displayed as text and runs nothing.

Secrets audit: none of the API keys, JWT secret or full connection strings is in any commit or tracked file (two scanner hits were false positives: the DB password is the common word "postgres", and the test JWT is a placeholder). The dev database is unchanged (156 users, 42 AI rows, no test rows, no stuck attempts).

## 7. Known limitations and risks

- **`grading` status:** the claim uses a new value in the existing text column (no migration). If the server crashes during the ~60 s grading window the attempt stays `grading` and cannot be resubmitted. A small follow-up migration (a claim timestamp) would allow automatic recovery; until then a stuck attempt needs a one-line manual reset.
- Idempotency and rate limiting are in memory: correct for one backend instance, not for several.
- The advisor has no UI yet (not in the approved frontend scope); the API is ready.
- Grader temperature (0.4) and reasoning-effort were left alone to avoid changing grading behaviour.
- The personalize screen is tab-driven, not a submit button; it is protected by the server limiter only.
- Prompt A/B (old vs improved wording) was not run: it needs real API calls, which were not approved.
- Local DB password is "postgres": never expose this database or reuse that password on a server.
