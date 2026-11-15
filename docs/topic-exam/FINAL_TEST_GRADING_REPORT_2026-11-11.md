# Final Test: student availability, Gemini semantic grading and results. Final report

2026-11-11, branch `feature/uiu-syllabus-alignment`. **Nothing was committed, pushed or deployed. No migration was applied. No production data was changed. No real Gemini or Groq call was made.** Everything below was verified with code inspection, read-only database queries, mock providers and local browsers.

## G. Readiness decision (first, because it answers the question)

# NOT READY for a Final Test pilot

The grading, result and review code is built and passes its tests. Three things the pilot depends on are not true, and none of them can be changed by code:

1. **No student can take a Final Test today.** Not one of the 57 topics has a single published, verified, in-outline question in `studyguard`. The 1,140 drafts exist only as files on disk.
2. **The Gemini grader has never run against the real Gemini.** The current model is unverified (no verification record exists; the earlier `verify:gemini` timed out), and all grading tests use scripted mock replies. They prove the pipeline, not Gemini's judgement.
3. **The real capacity is unknown.** The 34-student result below is a simulation.

What this is, accurately: **the software for semantic Final Test grading is ready to be switched on and evaluated; the pilot is blocked by content, approvals and real-provider evidence.** See section F for who must do what.

## A. Final Test question availability

Read-only audit of `studyguard` (`backend/scripts/finalTestAvailabilityAudit.ts`, full per-topic table in `FINAL_TEST_AVAILABILITY_REPORT.md`). "Available" means exactly what the Student Portal uses: ACTIVE, the current published version, VERIFIED, PUBLISHED, IN_OUTLINE, written type. No fallback to the 2,134 practice questions (`FINAL_TEST_SOURCE` is unset, so the default `bank` applies).

| Course | Topics | Published theory | Published problem-solving | Draft files: theory / problem-solving (not in the database) | Topics: band A / band B | Outline-unconfirmed | Ambiguous | Thin answers |
|---|---|---|---|---|---|---|---|---|
| CA | 10 | 0 | 0 | 50 / 150 | 4 / 6 | 35 | 0 | 3 |
| DBMS | 10 | 0 | 0 | 50 / 150 | 7 / 3 | 28 | 1 | 0 |
| DSA | 8 | 0 | 0 | 40 / 120 | 5 / 3 | 17 | 1 | 2 |
| OOP | 10 | 0 | 0 | 50 / 150 | 7 / 3 | 16 | 3 | 0 |
| OS | 9 | 0 | 0 | 45 / 135 | 4 / 5 | 48 | 2 | 2 |
| SPL | 10 | 0 | 0 | 50 / 150 | 6 / 4 | 33 | 0 | 1 |
| **Total** | **57** | **0** | **0** | **285 / 855** | **33 / 24** | **177** | **7** | **8** |

- **Topics a student can take today: 0 of 57.** Draft, unverified, rejected and out-of-outline question rows in the database: **0** (the question bank is empty).
- Drafts are AI-written, **unverified and not human-approved**. Band A (33 topics) means at least 5 theory and 5 problem-solving drafts carry no review flag; band B (24 topics) needs flagged theory questions accepted or replaced. DBMS Concurrency Control (all 20 questions outline-unconfirmed) and OS Fundamentals need the most attention.
- **Not done, deliberately:** importing the drafts, verifying, publishing, creating a reviewer account, enabling the verifier exception. The app records the importing account as author and refuses self-verification, and only one Developer exists, so **nothing can become VERIFIED in the app until a different account (or the audited exception) exists.** Review can start offline with `QUESTION_REVIEW_WORKFLOW.md`.
- Existing Easy, Medium and Hard assessments, prerequisite rules, testing grants and historical attempts are unchanged (their suites pass).

## B. Gemini grading

| Item | Status |
|---|---|
| Configuration | `GEMINI_API_KEY` and `GEMINI_MODEL` are present; **no verification record** for the current model; `FINAL_TEST_GRADING_PROVIDER` is not set. So **the feature is OFF and the Final Test behaves exactly as before** (Groq at submit, keyword fallback). |
| Provider routing (when switched on) | Gemini for Final Test written answers only. **Groq is not used by the Final Test grader** (a test makes any Groq call fail the suite), and Groq's tutor, Adaptive Learning and Easy / Medium / Hard grading are untouched. |
| Switch | `FINAL_TEST_GRADING_PROVIDER`: unset = previous behaviour; `gemini`; `review_only` (every written answer to a teacher; a safe "AI off"). Unsetting it is the rollback. |
| What Gemini receives | Question, type, maximum marks, the question's own rubric, the model answer / worked solution / required concepts / alternative approaches when the bank has them, and the student's answer as untrusted data. |
| Output | Per-criterion marks with a quote from the answer, correct concepts, missing concepts, incorrect reasoning, student feedback, confidence, a review flag. Strictly validated by the backend. |
| Full / partial / zero | Per rubric criterion, by understanding not wording; alternative approaches and examples accepted; grammar not penalised. The backend computes the total; it can never exceed the maximum. |
| Never a final grade | A reply that is malformed, cut off, has a negative or too-large mark, a missing or unknown criterion, an unsupported quote, low confidence, a "borderline" flag, or a suspected prompt injection. |
| Failure handling | Rate limits are waited out without using attempts; timeouts, outages and bad replies are retried (3 times), then **NEEDS_REVIEW**. **No keyword fallback in this mode.** Unverified / unconfigured Gemini, a missing rubric, or review-only mode send answers to a teacher immediately. An answer waiting too long (default 30 min) goes to a teacher. |
| Human review | `pending_review` attempt: no percentage, no pass / fail, no attempt used, no mastery change. A teacher confirms each answer in the Developer console (rubric, model answer, AI suggestion shown; reviewer cannot review their own attempt; audit-logged). The attempt then completes through the normal transaction. |

## C. Student results

- **Calculation:** percentage = awarded / total x 100, one decimal, from the confirmed marks; every question counted once. Pass / fail uses the **existing 80%** policy. Pending answers are never counted as zero.
- **While grading or waiting for a teacher:** a "Grading in progress" / "Waiting for a teacher" screen with the confirmed marks so far, **no percentage and no pass / fail**; it updates by itself when grading finishes; the topic card shows "result pending" and never a second Start button; a second Submit grades nothing again.
- **Confirmed result:** course and topic, marks, total, percentage, pass / fail, date; per question: the question, the student's answer (shown as text), maximum and awarded marks, what was right, what was missing, what was incorrect, feedback, and a note when a teacher confirmed the mark. Stays after a refresh. No rubric, model answer, internal prompt or key is ever in the page.
- **Recommendations** (from the real results and the topic's real materials; no AI, nothing invented): the missed ideas by subtopic with unfinished materials, theory-versus-problem-solving advice, foundations review below 50%, "fix the gaps and retake" below the pass mark, and the real next topic after a pass. Adaptive Learning and Learning Plan are unchanged.

## D. Testing

| What | Result |
|---|---|
| New suite `finalTestGrading` (pure core, the 25 requested scenarios at grader level, engine + HTTP workflows, review, rollback, 34-student concurrency) | **97 / 97**, stable over repeated runs |
| New browser suite `finalTestGradingBrowser` (real Chromium + real app + `minova_test`): start, answer, submit, grading screen, automatic update, result, per-question feedback, recommendations, refresh, XSS, teacher review in the Developer console, layouts at 1280 / 820 / 390 | **30 / 30**, stable over repeated runs |
| Existing Final Test engine suites (`topicExam` 115, `topicFinalTest` 27, `finalTestBrowser` 49, and the rest) | pass unchanged: the new behaviour is opt-in |
| One existing test updated | `developerConsoleAndExamLayout`: its exact list of console sections now includes the new "Final Test review" section (9 to 10 entries). Nothing else was changed in any test, and no timeout was changed. |
| Full regression | **One complete run, 2026-11-11 (00:45 to 01:07): 83 items, every one exit code 0, none retried, 0 failed checks: the type check, 80 test suites (3,120 checks), the migration verification (90) and the mutation check (23 of 23 deliberate defects caught). 3,210 checks passed, 0 failed.** The previous checkpoint was 81 items and 3,083 checks; the difference is the two new suites. Earlier runs in this session showed environment failures that were not test results (two `rc=127` launch failures in different suites and one page-load timeout; each suite passed when rerun alone) and one intended update (the Developer console's section list). The runner now retries an item once on `rc=127` and labels it; none was needed in the final run. |

**The 25 scenarios** (all with scripted mock replies): full marks in different wording, paraphrase and an alternative example; correct concept with missing detail; partial reasoning; correct conclusion with incomplete reasoning; keywords without understanding; fundamentally wrong; irrelevant; contradictory; a valid alternative problem-solving approach; pseudocode; code tracing; maximum-marks and negative-marks enforcement; zero marks; malformed reply; timeout; unavailable provider; low confidence; prompt injection; duplicate submission; historical results preserved; percentage; pass / fail; pending human review.

**Simulated pilot (mock Gemini, 25 ms per call, concurrency 2, this machine):** 34 students started the Final Test at the same moment (every start succeeded, one attempt each, 10 questions each) and submitted at the same moment (all accepted in about 0.13 s); all 340 answers were graded in about 9 s; exactly 340 Gemini calls (no duplicate, none missed); never more than 2 in flight; 34 results, no student saw another's answers (68 cross-checks); seven simulated 429 responses were waited out without losing an answer.

**Simulated capacity is not verified capacity.** The mock has no real latency and no real quota. At a real limit of 10 requests per minute, 340 answers need about 34 minutes, which exceeds the default 30-minute wait (the last ~40 answers would drop to a teacher). Real capacity needs a real, approved measurement.

**Untested:** the real Gemini's judgement quality, latency, quota and review rate (the evidence-quote rule could send many answers to a teacher if the real model paraphrases its quotes); a real server restart during grading (the design persists state and leases; only the state transitions are tested); several backend instances at once.

## E. Backup and recovery

- **This change makes no database change:** no migration, no schema change, no data modified, no historical attempt touched. The two new attempt states are text values in an existing column. So no new backup was required, and none was taken (it needs your approval).
- **Environment:** `studyguard` on localhost (the running app), 13 migrations applied and none pending (latest `20261114090000_testing_topic_final`); tests use `minova_test`.
- **Latest verified recovery point:** `studyguard__pre-m6__2026-11-08T14-33-06-806Z.dump` in `E:/trimester 12/fydp 2/db-backups/studyguard/` (read-only, SHA-256 verified again today; restore-checked into the scratch database `minova_restore_check_20261108_143306`: 45 tables, 4,220 rows). **It predates the last days of app use, so it is stale.**
- **Fresh backup:** the preflight passed today (connects to nothing, writes nothing). The exact commands and the safe restore-check procedure (only ever into a NEW scratch database, never over `studyguard`) are in `FINAL_TEST_SEMANTIC_GRADING.md` section 10. Needs your approval to run.
- **Rollback instructions** for the Gemini grading integration, the Final Test UI, the question publication configuration and the database are in that same section.

## F. Remaining blockers

| Blocker | Needs |
|---|---|
| **Requires your approval** | Import the 1,140 drafts as DRAFT; publish reviewed topic sets; a fresh backup and restore-check; `npm run verify:gemini` (a real Gemini call); any real grading run; setting `FINAL_TEST_GRADING_PROVIDER=gemini`, `GEMINI_RPM_LIMIT` and `FINAL_TEST_GRADING_MAX_WAIT_MS`; `JWT_EXPIRES_IN`; creating a second Developer account or enabling the verifier exception; committing |
| **Requires a human reviewer** | Verifying every published question and deciding in or out of the outline (177 precise items), fixing 7 ambiguous stems and 8 thin answers, replacing rejected theory questions (there is no spare per topic), confirming the grader gold set's expected marks; later, confirming answers sent to review during a real run |
| **Requires real Gemini testing** | Verify the current model (the earlier attempt timed out); measure grading quality on the gold set (**51 real calls** for one pass, **153** for three; not run); measure real latency, the real quota and the review rate; a supervised single-student run |
| **Requires frontend migration** | Nothing. The new UI is in the existing page and in the existing styling; no React / Vite work was started. |
| **Blocks a Final Test pilot** | Everything in the first three rows: no published questions (0 of 57), no way to verify them in the app, no verified Gemini, no real quality or capacity evidence |
| **Blocks a general lab pilot (without the Final Test)** | Not this feature. See `PENDING_ITEMS_CHECKLIST.md`: backup, Groq usage approval, session lifetime, a dry run, staggered written-answer submissions in Easy / Medium / Hard (the keyword fallback weakness there is unchanged by this work) |

## Risks and things to know
1. **Enabling the setting changes how Final Test attempts are graded.** Switch it on only when no Final Test attempt is in progress: an attempt that began earlier has no rubric in its snapshot, so its written answers go to a teacher.
2. **Review load is unknown.** A confidence value is the model's own and is uncalibrated. If real replies are often unsure or their quotes do not match, many answers will wait for a person.
3. **The default Gemini budget is small** (10 requests per minute, 2 at a time); see the capacity note. Raise it only after checking the key's real quota.
4. **Test-runner reliability:** the full run occasionally loses a process with `rc=127` (a launch failure, seen in three different suites across runs; each passed when rerun on its own) and one browser suite (`assessmentReviewUi`) once timed out waiting for the page's `load` event, then passed 27 of 27 on its own. That suite lets external requests (Google Fonts, YouTube) go out, so a slow network is the likely cause, but the cause was not isolated. Both are environment effects, not test results. A page that waits for external resources could also be slow for a real student on a network that silently drops requests; self-hosting the fonts would remove that dependency (not done).
5. **Single server process assumed for the Gemini request budget** (it is in memory). Several instances share the queue safely but not the budget.
6. Teacher review has no appeal flow for students, and no bulk tools.

## Files

**Modified (tracked):** `backend/src/services/exam.service.ts`, `backend/src/routes/exam.routes.ts`, `backend/src/controllers/exam.controller.ts`, `backend/src/server.ts`, `backend/package.json`, `backend/.env.example`, `backend/tests/v2/developerConsoleAndExamLayout.test.ts` (one assertion), `frontend/index.html`, `docs/topic-exam/MASTER_COMPLETION_REPORT.md` and `docs/PRE_TESTING_CHECKPOINT.md` (earlier edits), and the generated `backend/prisma/proposed/v2/IN_MEMORY_VERIFICATION.md` run-date stamp.

**New (untracked), this work:**
- Backend: `src/services/finalTestGradingCore.ts`, `src/services/finalTestGrading.service.ts`, `src/services/finalTestResult.service.ts`, `src/controllers/finalTestReview.controller.ts`, `scripts/finalTestAvailabilityAudit.ts`, `content-drafts/final-test/drafts/REVIEW_STATUS.json`
- Tests: `tests/finalTestGrading.test.ts`, `tests/v2/finalTestGradingBrowser.minovaTest.ts`
- Documents: `docs/topic-exam/FINAL_TEST_SEMANTIC_GRADING.md`, `docs/topic-exam/FINAL_TEST_AVAILABILITY_REPORT.md`, this file

**Earlier new files in the same branch, still uncommitted:** the Tailwind build files in `frontend/`, the grading evaluation kit, the review pack and the pilot documents (see `CHECKPOINT_2026-11-10_TAILWIND_AND_REGRESSION.md`).

**Checkpoint of this code state:** fingerprint `ea9d37c56ad623d41fa0cef9f2e9f435432a4ae4009babf8b346aa22c5904366` over 415 code, test and configuration files, computed with the command in `docs/CHECKPOINT_2026-11-10_TAILWIND_AND_REGRESSION.md` section 2 (same file list; it now includes the new files). **If that command prints a different value, a file changed after this checkpoint and the result above no longer verifies the new code state.** Why this value is the verified state: no code file was edited while the run was in progress; the only files with later timestamps are the mutation check's targets (each restored and SHA-256 verified: 23 caught, 0 not restored) and the generated run-date stamp `IN_MEMORY_VERIFICATION.md` (excluded). Documentation outside that file list can change without invalidating it.
