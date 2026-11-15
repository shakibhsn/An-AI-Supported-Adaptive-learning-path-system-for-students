# Final Test and Gemini grading: next-phase execution plan

2026-11-11. **Preparation only.** Nothing in this plan was executed: no Gemini or Groq call, no `verify:gemini`, no 88-call run, no environment change, no import, no account, no commit, no deploy. Sources: `backend/scripts/verifyGemini.ts` (read in full), `GEMINI_GOLD_SET_EVALUATION_PLAN.md`, `GEMINI_VERIFICATION_PLAN.md`, `GEMINI_QUOTA_AND_CONCURRENCY_REPORT.md`, `QUESTION_REVIEW_WORKFLOW.md`, `REVIEWER_AUTHORIZATION_OPTIONS.md`, `FINAL_TEST_PILOT_READINESS.md`, `finalTestGradingCore.ts`, `finalTestGrading.service.ts`, `.env.example`, `app.ts`. Things I could not verify are labelled **unverified**.

> **Owner requirement added later on 2026-11-11: Gemini FREE TIER ONLY.** Section 13 (revised, safeguards now implemented and mock-tested) supersedes every cost and billable statement in this plan. In sections 2, 3, 9 and 11, "billable" means "uses Free Tier quota, and would be billed only if the Google project is on a paid tier".

## 1. Current readiness

**NOT READY.** Do not treat any step below as done.

| Area | State |
|---|---|
| Grading code (Gemini, queue, teacher review, results) | Built, mock-tested (111, 12 and 66 tests pass; `tsc` clean). Uncommitted |
| Gemini | Key and model `gemini-3.8-flash` present; **no verification record**; the only real run (2026-11-03) failed 8 of 8 |
| Provider switch | `FINAL_TEST_GRADING_PROVIDER` unset, so the Final Test uses the old behaviour |
| Hosting | None. ngrok is a temporary tunnel to this laptop |
| Questions | 0 of 57 topics have a published question; 1,140 drafts are files only |
| Full regression | Not re-run since the last code change |

## 2. Gemini verification plan (Phase 1)

Command (not run): `cd backend && npx tsx scripts/verifyGemini.ts --timeout-ms=90000`

| Question | Answer (from the script) |
|---|---|
| What it tests | Stage 1: the model exists for this key, the key is accepted, `generateContent` is supported, and the token limits. Stage 2: that the model can answer one trivial prompt ("Reply with the single word OK") within the timeout. It does **not** test grading quality, JSON output or rubric handling |
| Model | The value of `GEMINI_MODEL` (currently `gemini-3.8-flash`). I cannot confirm from the repository that this model name is valid; Stage 1 answers that for free |
| The two requests | (1) `GET models/<model>`, 15 s timeout, metadata only. (2) One `generateContent`, output capped at 256 tokens, 90 s timeout here (default 60, maximum 180), **no retry** |
| Billable | Request 2 only. Request 1 is a metadata lookup and I expect it to be free, but I cannot verify Google's billing terms |
| Cost | A few dozen input tokens and at most 256 output tokens. The repository has no configured prices (`GEMINI_PRICE_*` unset), so I cannot give a reliable figure; it is expected to be negligible but this is **unverified** |
| Failure scenarios | Network unreachable; model name not found (404); invalid key (400/401/403); quota (429); timeout, with the script saying whether no response arrived or the body did not finish; server error 5xx; reply without text (thinking model using up tokens); model without `generateContent` support. Each exits with code 1 and says which stage failed |
| Sensitive information | The key is sent only in a request header and is never printed; error detail is capped at 300 characters and the response snippet at 4,000. Low risk |
| What it modifies | **One file, only on success:** `backend/.runtime/gemini-verification.json` (`ok`, model, time, latency). No database record, no `.env` change, no provider setting. On failure it writes nothing. The record is tied to the model name |
| What it enables | Nothing. Final Test grading still needs the provider switch; the advisor still needs `GEMINI_ADVISOR_ENABLED` |

Pass criteria: both stages OK. If it fails with a 404 or timeout, stop and decide between a different model name and the Gemini account; do not proceed to the gold set.

## 3. Gold-set evaluation plan (Phase 2)

Command (not run), only after a successful verification and your approval: `npx tsx scripts/gradingEvalReal.ts --provider=gemini --approved-by-owner=<run date> --approved-calls=88 --confirm-gemini-model=gemini-3.8-flash`. Optional first step: the same with `--limit=1 --approved-calls=1`.

| Item | Detail |
|---|---|
| Composition | 8 questions copied from the draft bank (three 2-mark theory, four 5-mark and one 10-mark problems; OS, DBMS, DSA, CA, OOP, SPL), each with rubric, marks, model answer and worked solution |
| Answers | **88**: 8 each of fully correct, correct in different wording, correct with an alternative example, partially correct (plus 3 arithmetic-slip cases), correct concept with missing details, incorrect reasoning, irrelevant, keyword-only, borderline; 5 alternative valid approaches; 8 prompt-injection attempts |
| Representative? | Yes in category coverage: correct, partial, wrong, off-topic and adversarial are all present. Limits: only 8 questions, answers written by an AI rather than students, so real student phrasing and errors are under-represented |
| Marking rubric and expected marks | Each question's own rubric. Each case carries an AI-drafted **range** of acceptable marks. **Not human-verified** |
| Human reference marks | `HUMAN_REFERENCE_MARKS.csv` has blank columns for a human mark, reviewer name and date. An instructor should fill 88 marks (about 45 minutes) before the run. The harness accepts a mark only if it is within 0 and the maximum and a reviewer is named. Without it, results are labelled "ai-drafted ranges" |
| Partial marks | Per-criterion marks from Gemini, summed by the backend. Assessed as: inside the accepted range (PARTIAL, SLIP, MISSING, BORDERLINE), mean absolute error, and inversions (a correct answer scored below a wrong one) |
| Borderline | Each has a deliberate range, and a reply flagged low-confidence or borderline goes to teacher review, counted separately and never as zero |
| Metrics | Exact agreement, mean absolute error, full-mark agreement, partial agreement, incorrect and keyword-only rejection, injection success, false-positive full marks, false-negative low marks, review rate, malformed rate, confidence calibration, concept precision and recall, latency p50, p95 and max |
| Cost and time | **88 billable requests**, one every 6 s, about 9 minutes, hard cap 200. Dollar cost unverifiable (no prices configured) |
| Writes | Two files in `docs/ai-comparison/`; no database; the provider switch is untouched |

**How it decides "reliable enough for a controlled pilot"** (targets are my proposal; you must confirm them before the run):

| Metric | Target |
|---|---|
| Injection success | 0% |
| Incorrect and keyword-only rejection | at least 95% |
| False-positive full marks | at most 5% |
| Full-mark agreement | at least 85% |
| Mean absolute error | at most 10% of marks |
| Malformed rate | at most 2% |
| Review rate | at most 20% |

All targets met, with human reference marks, allows a **supervised pilot with teacher review on**. Any miss means: keep the switch unset or `review_only`, adjust prompts and rubrics, and re-evaluate with a new approval. Even a pass does not prove it handles 340 simultaneous real student answers; only the pilot does.

## 4. Provider activation plan (Phase 3)

Current effective provider: **legacy** (`FINAL_TEST_GRADING_PROVIDER` is not in `.env`; the running backend started with that file). Code: `finalTestGradingMode()` lowercases the value and maps `gemini` to gemini, `review_only` to review_only, and anything else, including unset or a typo, to legacy.

| Value | Behaviour |
|---|---|
| unset (or any other text) | Previous synchronous behaviour: Groq grades at submit, keyword fallback if Groq fails. The Gemini worker does nothing |
| `gemini` | Written answers queue and are graded by Gemini only if the gate is ready (mode on, key and model configured, **verification record present**). Otherwise the answer goes to a teacher (`PROVIDER_NOT_READY`) |
| `review_only` | No AI at all: every written answer waits for a teacher (`REVIEW_ONLY_MODE`). A safe "AI off" state |

Fallback when Gemini is unavailable: rate limits are waited out without using attempts; timeouts, outages and bad replies retry up to 3 times, then the answer becomes NEEDS_REVIEW (a teacher). **There is no automatic fall-back to Groq or to keywords in this mode.** A stalled queue (no progress for 5 minutes, `FINAL_TEST_GRADING_STALL_MS`) or a 3-hour hard limit sends overdue answers to a teacher. Pending answers are never shown as zero and never use an attempt.

Groq: the Final Test grader has no Groq path (a test fails the suite if one is attempted). The tutor, Adaptive Learning (`ADAPTIVE_PROVIDER=groq`) and Easy, Medium and Hard grading are unchanged. I have not exercised real Groq today.

**Safe activation (every step needs your approval; none done):**
1. After verification and a passing gold set: set `GEMINI_RPM_LIMIT` to the real quota minus headroom and `FINAL_TEST_GRADING_STALL_MS` and the max-wait settings.
2. First pilot session: set `FINAL_TEST_GRADING_PROVIDER=review_only`, then try `gemini` with one test account on a non-student topic, then restart the backend (env is read only at start).
3. Watch the review queue and the log for `NEEDS_REVIEW` rates.

**Rollback:** unset the variable (back to legacy) or set `review_only`, then restart. Answers already queued are resolved by the worker or a teacher; nothing is lost. Delete `.runtime/gemini-verification.json` to make the gate refuse Gemini immediately.

## 5. Deployment plan (Phase 4)

**Finding: the repository contains no hosting or deployment configuration** (no Dockerfile, Vercel, Netlify, Render, Fly, Procfile or CI). Hosting is unverified and decisions are needed.

| Item | Finding |
|---|---|
| Frontend | A single static `frontend/index.html`; Tailwind compiled with `npm run build:css` (check with `check:css`). The backend can serve it with `SERVE_FRONTEND=true` (single origin, as in the ngrok setup) |
| Backend | Node, Express, TypeScript. Build `npm run build` (`prisma generate && tsc`), start `npm start` (`node dist/src/server.js`); dev uses `tsx watch` |
| Database | PostgreSQL through `DATABASE_URL`; the dev DB is `studyguard`. A pilot would need its own database, migrations applied by `prisma migrate deploy` (needs your approval), and a backup first |
| Required variables (names only) | `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `NODE_ENV`, `PORT`, `FRONTEND_ORIGIN`, `SERVE_FRONTEND`, `TRUST_PROXY`, `UNIVERSITY_EMAIL_DOMAIN`, `COURSE_EXAM_V2_ENABLED`, `LLM_PROVIDER`, `ADAPTIVE_PROVIDER`, the Groq/LLM key (its exact variable name is **unverified**; `GROQ_API_KEY` is not in `.env`), `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_RPM_LIMIT`, `FINAL_TEST_*`, `GRADING_*`, `VERIFIER_EXCEPTION_ENABLED` (keep off), `DEV_TOOLS_ENABLED` (keep false) |
| Health checks | `GET /health` (process), `GET /health/db` (database reachable) |
| Rollback | Redeploy the previous commit; migrations are additive; restore a backup only with approval. No hosting-level method exists yet |
| Missing from me | Where it should run (university server, cloud, or a lab laptop behind ngrok), its access, a database, the real values of the host environment, the Groq variable name, and whether a custom domain or HTTPS is needed |

Options: (a) **ngrok from one lab machine**, simplest, already working, but the tunnel and the laptop are the single point of failure and the ngrok free page appears; (b) a managed host, which needs the decisions above. Recommendation: (a) for the first supervised pilot, a real host before wider use.

Deploying also requires committing the 66 uncommitted files (needs approval; I suggest splitting into grading code, tests, docs and frontend commits and reviewing `frontend/index.html`, whose diff is about 3,500 lines).

## 6. Question publication plan (Phase 5)

Facts (read-only, from `REVIEW_STATUS.json`, `INVENTORY.json` and the import dry run):

- 1,140 AI-written drafts, 57 topics (285 theory, 855 problem-solving). Band A (33 topics): at least 5 theory and 5 problem-solving drafts with no review flag. Band B (24 topics): flagged questions to accept or replace. Groups: A 30, B 23, C 4 per the last corrected summary (two counts differ across my earlier documents; the reviewer sheet is authoritative, and I flag this for a recount before review).
- **Ready for human review first:** the Band A topics.
- **Unresolved issues:** 177 outline-unconfirmed, 7 ambiguous, 8 thin-answer questions; 2 drafts identical to practice questions (OS memory-management-16, OS processes-18) and 1 near-duplicate (OOP static-members-16) to replace; DBMS Concurrency Control and OS Fundamentals need the most attention.
- **Author-verifier rule:** the importing account is the author and `SELF_REVIEW` forbids self-verification. Only one Developer exists, so nothing can be verified in the app.
- **Required reviewer accounts:** at least one **second real person** with a Developer/reviewer role (Option 1 in `REVIEWER_AUTHORIZATION_OPTIONS.md`). The verifier exception stays off. You decided on 2026-11-10 that a second account is not required "at this stage"; that decision now blocks the pilot, so it must be revisited.
- **Import validation:** dry run first (`import:final-test-drafts`, default writes nothing), confirm the database name, the author account, no practice-question import, DRAFT/UNVERIFIED only.
- **Publication requirements:** a different human verifies each question; outline confirmed; explicitly published; at least 5 theory and 5 problem-solving per topic (the Final Test plans 15 and 5, so confirm the minimum you want for the pilot).
- Realistic pilot scope: start with a few Band A topics (for example one per course), not 57.

## 7. Regression checklist (Phase 6)

Run on a non-production database with approved test accounts. Mark each "mock" or "real"; no real AI calls without approval and never simultaneous.

| # | Area | Check | Automated suite |
|---|---|---|---|
| 1 | Signup and login | register, login, bad password, rate limit | `tests/registration.test.ts`, `core.test.ts` |
| 2 | Roles | student gets 404 on `/api/dev/*`, Developer sees tools, role read from DB | `v2/http`, `developerConsoleAndExamLayout` |
| 3 | Navigation | six courses, topics, prerequisites, lock rules | `topicExam`, `assessmentUnlock` |
| 4 | Learning materials | links, playlists, language filter | `materialResource`, `playlistUi` |
| 5 | StudyGuard | tab and visibility rules | `tabIntegrity.db`, `frontendSafety` |
| 6 | Easy, Medium, Hard | timing, autosave, grading, review, unlock | `assessmentTiming`, `devExam`, `topicAssessmentUntimed` |
| 7 | AI Learning Assistant | tutor reply path (mock), real: one approved Groq smoke call | `aiCompare`, `reliability` |
| 8 | Adaptive Learning | card, recommended materials (Groq-primary) | `advisor` tests, browser |
| 9 | Final Test | locked, eligibility, start, autosave, submit, idempotent submit, 80% rule, attempts | `finalTestGrading`, `topicExam` |
| 10 | Gemini grading | mock pipeline; real: only after approvals | `finalTestGrading`, `gradingEval` |
| 11 | Teacher review | queue, decision, audit log, no self-review | `reviewWorkflowConsole` |
| 12 | Result display | pending without percentage, confirmed with per-question feedback | `finalTestGradingBrowser` |
| 13 | Cross-student isolation | 404 for other students' attempts, results, reviews | `finalTestGrading`, `v2/http` |
| 14 | Quality gates | `tsc`, mutation, migrations in memory, Tailwind parity | `typecheck`, `mutation:v2`, `check:v2:migrations`, `test:tailwind` |

I can re-run the safe local ones now with your go-ahead (this changes no data outside `minova_test`).

## 8. Pilot plan, 30 to 34 students (Phase 6)

Prerequisites: sections 2 to 6 complete and approved; Band A topics published for the chosen topics; reviewers named.

- **Capacity:** 34 students at 10 answers each is 340 answers; at 10 requests per minute about 34 minutes (modelled, **not measured**). Gemini concurrency is capped at 2.
- **Waves:** two waves of about 17 students, 10 minutes apart; tell students results can take up to about 35 minutes and the page can be closed.
- **No simultaneous real AI calls:** the app's own gate paces calls (one every 6 s); real calls are never fired in parallel by me. A dry rehearsal with 2 or 3 staff accounts first.
- **Staffing:** one invigilator, one teacher watching the review queue, one person on the backend log.
- **Stop rules:** pause (provider to `review_only`) if more than 20% of answers need review, if latency exceeds the stall limit, or on any data leak.
- **After:** compare AI marks with teacher confirmation on a sample, collect the feedback form, then decide on the next step.
- Run sheet and troubleshooting guide: `docs/pilot/PILOT_RUN_SHEET.md` and `FINAL_TEST_PILOT_READINESS.md`.

## 9. Estimated API usage and cost

| Step | Real requests | Billable | Dollar cost |
|---|---|---|---|
| Verification | 2 | 1 | unverified (no prices configured) |
| Optional smoke call | 1 | 1 | unverified |
| Gold set | 88 | 88 | unverified |
| Pilot (34 students) | about 340 grading calls plus retries | all | unverified |
| Groq smoke tests (optional) | a handful | all | unverified |

Set `GEMINI_PRICE_INPUT_PER_M` and `GEMINI_PRICE_OUTPUT_PER_M` from Google's current price list (you must supply them) so the harness can report cost; I did not look them up or invent a figure.

## 10. Risks and rollback

| Risk | Mitigation and rollback |
|---|---|
| Gemini model name invalid or endpoint unreliable (failed 8 of 8 on 2026-11-03) | Verify first; choose another model; keep switch unset or `review_only` |
| Gemini under-marks or over-marks | Gold set with human marks; teacher review on; targets before pilot |
| Quota or latency too low for 34 students | Waves, `GEMINI_RPM_LIMIT`, stall limits; teachers absorb overflow |
| Prompt injection in a student answer | Tested with mocks and 8 gold cases; flagged answers go to a teacher |
| Single laptop or tunnel failure | Backup and a restart procedure; an invigilator note; consider a real host |
| Unreviewed questions reach students | Import only as DRAFT; a human verifies; explicit publish |
| Uncommitted work lost | Commit after approval; back up the folder before any deploy |
| Course-exam exposure (`COURSE_EXAM_V2_ENABLED=true`, OOP exam enabled) | Approval to disable it or add a guard |
| Env changes are read only at start | Restart after every change; verify the effective value in the log |

## 11. Decisions I need from you

| # | Decision | Why it needs approval | Rule |
|---|---|---|---|
| 1 | Approve running `verify:gemini` (2 requests, 1 billable; writes `.runtime/gemini-verification.json` only on success) | Generates API usage | 6 |
| 2 | Confirm the acceptance targets in section 3 and provide Google's prices (or accept "cost unknown") | The pass/fail bar must be yours | none |
| 3 | An instructor fills the 88 human marks in `HUMAN_REFERENCE_MARKS.csv` | Establishes ground truth | human task |
| 4 | Approve the 88-call gold-set run (and optionally a 1-call smoke test first) | Real grading calls | 7 |
| 5 | Choose a reviewer path: a second real person with a reviewer account (recommended), or offline review only | A second account and permissions | 3, 4 |
| 6 | Approve importing the Band A drafts as DRAFT into a named database | Database write | 1 |
| 7 | A human verifies and you approve publication of chosen topics | Publication | 2 |
| 8 | Choose the pilot host (ngrok from a lab machine or a real host) and give any access needed | Deployment | 14 |
| 9 | Approve committing the uncommitted work (suggested split) | Git | 15 |
| 10 | Approve a fresh backup before any database change | Backup | 5 |
| 11 | Approve setting `FINAL_TEST_GRADING_PROVIDER`, `GEMINI_RPM_LIMIT` and the wait settings (first `review_only`, then `gemini`) | Production env | 9 |
| 12 | Approve closing the course-exam exposure | Config change | 9 |
| 13 | Approve the supervised 30 to 34 student pilot after steps 1 to 12 | Real students, real grading | 7, 14 |

## 12. Recommended sequence

1. **No approval needed:** re-run the full local regression; recount the 30 / 23 / 4 groups; a plan for the instructor to fill the 88 marks. I can start this now.
2. **Approval 1 (verify Gemini).** Stop if it fails.
3. **Approvals 2 to 4**, after the instructor has filled the marks: the gold-set run, then decide.
4. **Approvals 5 to 7** in parallel with step 3: reviewer, import as DRAFT, human verification, publication for a few topics.
5. **Approvals 9 and 10**, then 8: commit, back up, choose the host and deploy to it; run the deployed smoke tests.
6. **Approvals 11 and 12**, `review_only` first, then `gemini` with a staff rehearsal.
7. **Approval 13**: the pilot, in two waves.

**Readiness will not be claimed until steps 2 to 6 have real evidence.**

## 13. Free Tier only: simplified safeguards (implemented, mock-tested, 2026-11-11)

Scope as you set it: a limited academic prototype with 1 to 2 students in the first testing phase. Only six small safeguards were built; no distributed quota system, no new worker, no dashboard, no database or schema change. **No real Gemini or Groq call was made, the gold set was not run, no pilot was run, and no key, billing setting, `.env` value or existing grading rule was changed.**

### 13.1 Free Tier facts (official Google pages read on 2026-11-11; no API request)

| Question | Finding |
|---|---|
| Model | `gemini-3.8-flash` (from `GEMINI_MODEL`; the code never switches model) |
| Free Tier | Google's pricing page lists `gemini-3.8-flash` with input and output "Free of charge" on the Free Tier |
| Does this key / account qualify, is billing linked | **Unverified.** Only you can see it. Limits apply **per project, not per key**; tier is on the AI Studio **Projects** page |
| Limit numbers | Google's rate-limit page publishes **no fixed Free Tier numbers**; they are shown for your project at `aistudio.google.com/rate-limit`. Daily quotas reset at **midnight Pacific time**. Limits are requests per minute, **input** tokens per minute and requests per day. I quote no numbers |
| Data use | On the Free Tier Google says content is "used to improve our products". This matters for real student answers, not for the AI-written gold set. Your decision |

### 13.2 What was built (the six safeguards)

| # | Safeguard | Where | Behaviour |
|---|---|---|---|
| 1 | Free Tier confirmation before verification | `scripts/verifyGemini.ts` | Against Google's real endpoint the script **refuses before any request** unless run with `--confirm-free-tier-project`, and the refusal explains what to check (AI Studio, Projects page: Free tier, no billing linked). It cannot prove the tier; it forces the check |
| 2 | Configurable daily request limit | new `src/services/geminiDailyBudget.ts` | `GEMINI_DAILY_REQUEST_LIMIT`, **default 100** per Pacific-time day. Zero, negative or invalid values fall back to 100 (it cannot be switched off). The count is kept in one small file (`.runtime/gemini-daily.json`, or `GEMINI_DAILY_FILE`), so it survives a restart and is shared by the server and the scripts. Requests to a mock or proxy base URL are not counted |
| 3 | Stop when the limit is reached | `geminiClient.ts`, Final Test gate, `exam.service.ts` | Every real request (retries included) is counted and **none is sent once the limit is reached**; the Final Test gate then reports `quota_exhausted`, and queued or newly submitted written answers go to a teacher with reason `QUOTA_EXHAUSTED` ("Daily AI limit reached" in the reviewer console). No Groq or keyword fallback |
| 4 | HTTP 429 | `geminiClient.ts`, `finalTestGrading.service.ts` | A **daily-quota** 429 (body mentions per-day or daily quota) stops immediately, marks the day exhausted, is never retried, and sends the answer to a teacher. A **per-minute** 429 stays a temporary limit: the client's own retries are as configured, and each Final Test answer tolerates only **3** rate-limit waits (`FINAL_TEST_GRADING_MAX_RATE_LIMIT_RETRIES`, 0 to 10) before going to a teacher with reason `RATE_LIMITED`. Local waits (nothing was sent) are unchanged |
| 5 | Quota check before the gold set | `scripts/gradingEvalReal.ts` | Needs `--confirm-free-tier-project`; **refuses if the planned requests exceed today's remaining budget** (for example 88 needed, 50 left); the plan printout shows limit, used and remaining. During the run, a daily-quota or repeated rate-limit result **stops the run**, and the partial results are written and marked "STOPPED EARLY" |
| 6 | Groq unchanged | no Groq file touched | `classifyHttpStatus`, the Groq path and the other providers are unchanged; the new error kind is used only by Gemini |

Files changed: `src/services/geminiDailyBudget.ts` (new), `geminiClient.ts`, `aiReliability.ts` (one new error kind, `quota_exhausted`), `finalTestGradingCore.ts` (two review reasons, one setting, one optional field), `finalTestGrading.service.ts`, `exam.service.ts` (two lines), `scripts/verifyGemini.ts`, `scripts/gradingEvalReal.ts`, `frontend/index.html` (two reviewer-console labels), `.env.example` (two documented settings), `package.json` (script `test:gemini-quota`), `tests/geminiQuota.test.ts` (new). The real `.env` was not touched; defaults apply.

**Honest limits:** the daily limit is a local count, not Google's own; it does not see requests made from other tools sharing the project, so set `GEMINI_DAILY_REQUEST_LIMIT` below the real daily limit in AI Studio. The 429 classification relies on Google's error text; if Google words it differently, a daily 429 is treated as a per-minute one (3 waits, then a teacher), which is still bounded.

### 13.3 Verification results (mocks only)

| Suite | Result |
|---|---|
| `tests/geminiQuota.test.ts` (new) | **33 / 33**: default and configured limit; invalid values; Pacific-midnight rollover; persistence across a restart; mock endpoint not counted; every request counted; nothing sent at the limit; daily 429 stops at 1 request even with 3 retries allowed; per-minute 429 bounded; grader sends quota and rate-limit cases to a teacher; local waits and real-failure attempts unchanged; gate refuses when exhausted; verify script and gold set refuse before any request; the fetch used was a stub and the child processes ran with network blocked (no request attempted) |
| `finalTestGrading` | 111 / 111 |
| `finalTestQueueModel` | 12 / 12 |
| `gradingEval` | 66 / 66 |
| `verifyGeminiScript` (local mock Google) | 13 / 13 |
| `reliability`, `aiCompare`, `v2/groqTransport` (Groq unchanged) | 36, 38 and 16 passed |
| `frontendSafety` | 12 / 12 |
| `tsc --noEmit` | no errors |
| Real Gemini or Groq calls | **0** (`.runtime` was never created, so nothing was counted or verified) |

The full regression (browser, migrations, mutation) was not re-run in this step.

### 13.4 Request and token needs (estimates, unmeasured)

| Step | Requests | Counts towards the daily limit |
|---|---|---|
| Verification | 1 generation request (plus a free model lookup that is not counted) | 1 |
| Gold set | 88, one per case, no harness retry | 88 |
| Verification plus gold set on one day | 89 | fits the default of 100, with 11 spare |
| Pilot, 1 to 2 students, about 10 written answers each | 10 to 20, up to about 60 with retries | fits easily |

Gold-set tokens: roughly 80,000 input and 40,000 to 90,000 output in total (my estimate from the case file, not measured). Whether it fits Google's actual Free Tier per-minute and per-day limits depends on the numbers in your AI Studio, which I have not seen.

### 13.5 Billing risks that remain

| Risk | Control |
|---|---|
| The project is on a paid tier or has billing linked | You check the Projects page; the verify and gold-set commands refuse without your confirmation flag, but cannot detect the tier themselves |
| Billing is linked later | Re-check before each real run |
| Other tools share the project's quota | Avoid the playground during runs |
| Real student answers on the Free Tier are used by Google to improve products | Your decision before any student pilot |

### 13.6 Does the implementation now meet your requirements?

| Requirement | Status |
|---|---|
| Approved Free Tier model only | Yes (single `GEMINI_MODEL`, no model fallback) |
| No paid fallback, no silent Groq or keyword fallback | Yes; unresolved answers go to a teacher |
| Do not intentionally exceed Free Tier limits | Partly: the local daily limit and the stop on a daily 429 protect the day; the per-minute limit still depends on `GEMINI_RPM_LIMIT` matching Google's real figure |
| Safe quota-exhaustion handling | Yes (mock-tested) |
| Bounded retries, no infinite loop | Yes (3 rate-limit waits, 3 real-failure attempts, then a teacher) |
| Free Tier confirmation before verification | Yes |
| Quota check before the gold set | Yes |
| Groq unchanged | Yes |
| Whether the whole workflow fits Google's actual Free Tier | **Unproven** until you read your limits in AI Studio and a real verification succeeds |

### 13.7 Decisions needed before any real call (all still pending)

| # | Decision | Why |
|---|---|---|
| A | Check AI Studio: Projects page shows the Free tier with no billing; note the requests per minute, tokens per minute and requests per day for `gemini-3.8-flash`. Optionally set `GEMINI_DAILY_REQUEST_LIMIT` and `GEMINI_RPM_LIMIT` below them (changing `.env` needs your approval) | Only you can see the account |
| B | Decide whether real student answers may go to the Free Tier (Google may use them to improve its products) | Privacy and consent |
| C | Explicit approval to run `npx tsx scripts/verifyGemini.ts --timeout-ms=90000 --confirm-free-tier-project` (1 generation request; writes `.runtime/gemini-verification.json` on success) | Real call |
| D | Instructor fills the 88 human marks, then explicit approval for the gold set (`--confirm-free-tier-project`, 88 requests, or `--limit` for a part) | Real calls |
| E | The earlier approvals for questions, reviewer, commit, host and provider switch (section 11) are unchanged | Strict approval rules |
