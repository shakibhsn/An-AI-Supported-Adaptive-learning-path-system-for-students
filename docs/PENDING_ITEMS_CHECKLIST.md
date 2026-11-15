# Pending items checklist (reconciled)

2026-11-10, branch `feature/uiu-syllabus-alignment`. This replaces the "pending" list from the previous status report. Every item was rechecked against the code, the database (read-only) and the documents. **Nothing was assumed approved.**

**Not done in this audit:** no migration, backup or restore, import, verification or publication; no account created and no role changed; no grant revoked and no database deleted; no real Groq or Gemini call; no provider setting changed; no commit, push or deployment. The frontend is unchanged.

## 1. The 11 previous items, rechecked

| # | Item | State today (evidence) | Status |
|---|---|---|---|
| 1 | Second reviewer/Developer account | You decided it is **not required at this stage**. Still exactly 1 DEVELOPER among 157 users. The app records the importing account as author and refuses self-verification, so **nothing can be VERIFIED in the app without a different account** (`QUESTION_REVIEW_WORKFLOW.md` section 2). | Deferred by your decision. Does not block a pilot without the Final Test. |
| 2 | Import the 1,140 drafts as DRAFT | `studyguard` has 0 questions in the bank and 0 topics with a published Final Test (unchanged). The import rehearsal (7/7) passes on in-memory PostgreSQL. | Pending, **needs your approval** |
| 3 | Human review of the drafts | Pack, flags and workflow are ready (`QUESTION_BANK_REVIEW_PACK.md`, `QUESTION_REVIEW_WORKFLOW.md`). No question has been reviewed by a human. | Pending, **needs a human reviewer** |
| 4 | Decide DBMS Concurrency Control | All 20 questions depend on whether the outline teaches locking, 2PL, deadlock and timestamps. | Pending, **your decision** |
| 5 | Publish each topic's set | Blocked by items 2, 3, 4 and a verifier. | Blocked |
| 6 | Fresh `studyguard` backup and restore-check | Newest dump is 2026-11-08 14:33 (before the last migration). The preflight passes again today (nothing connected or written). Procedure: `PRE_TESTING_CLOSURE.md` section 4. | Pending, **needs your approval** |
| 7 | `JWT_EXPIRES_IN=12h` | Not set in the environment file, so sessions last the 7-day default. | Pending, **needs your approval** (a configuration change) |
| 8 | Real Groq usage during the pilot | The app limits itself to 28 requests per minute; at most 21 per minute are available for grading. Burst result in section 3. | Pending, **needs your approval** |
| 9 | Pilot logistics | Run sheet and feedback form are now drafted (`docs/pilot/`). Still open: you fill them in, students register, the dry run, and a check on the pilot room's network (Tailwind is now local; Google Fonts and the YouTube player are still external, with fallbacks). | Drafts done; the rest is pending and safe |
| 10 | Cleanup | All 11 testing grants are stored as ACTIVE but **expired and unused** (1 retired course-exam grant, 10 Medium assessments, one student). 12 scratch databases remain; `minova_restore_check_20261108_143306` is kept. `frontend/package-lock.json` is still an empty stray file. | Optional, **needs your approval** for each deletion or revoke |
| 11 | After tomorrow's frontend work | Re-run the browser suites on the new frontend, move the token out of browser storage, server-side logout. | Waits for the frontend work |

### New items from this audit
| # | Item | Status |
|---|---|---|
| 12 | **Final Test grader decision** (Groq vs Gemini, and the prompt) | Evaluation plan, gold set and offline tooling are ready. The real comparison needs your approval. |
| 13 | **Policy for a keyword-graded answer** | Decision needed (section 3). Safe to decide today. |
| 14 | **Rubric criteria that are not self-contained** | Human reviewer work, added to the review checklist. |
| 15 | **Commit today's work** | Needs your approval. |

## 2. Completed and verified
- **Full regression**: see the status line below (current checkpoint 2026-11-11: 83 items, 3,210 checks, 0 failures).
- **Database state** (read-only, rechecked): 13 migrations applied and none pending; 57 topics; 157 users; 1 Developer; 2,134 practice questions; 200 active materials; question bank empty; isolation checks all 0.
- **Grant audit**: 11 grants, all expired and unused.
- **Question-bank review kit**: 1,140 drafts, 177 precise outline decisions, 7 ambiguous, 8 short answers, 33 topics ready for a normal review and 24 needing flagged theory resolved.
- **Security review**: logout risk, the 12-hour mitigation and the `tokenVersion` migration risks.
- **Backup procedure and preflight.**
- **Grading evaluation kit** (offline): a 51-case gold set, a metric engine, simulated graders, a burst model and a harness that refuses real calls; 43 offline checks.
- **Pilot drafts**: run sheet and feedback form.

**Regression status (earlier checkpoint, 2026-11-10; SUPERSEDED by 2026-11-11: 83 items, 3,210 checks, 0 failed, see `docs/topic-exam/FINAL_TEST_GRADING_REPORT_2026-11-11.md`):** 81 items, every one exit code 0: the type check, 78 test suites (2,993 checks), the migration verification (90) and the mutation check (23 of 23 defects caught). **3,083 checks passed, 0 failed.** It verifies the code state with fingerprint `3d73ad93…ccf77`; if that fingerprint changes, the result no longer verifies the new code state. Full record, the fingerprint command, known issues and remaining risks: `docs/CHECKPOINT_2026-11-10_TAILWIND_AND_REGRESSION.md`. *Earlier checkpoints, superseded: 79 items / 2,990 checks (2026-11-09) and 80 items / 3,033 checks (2026-11-10, before the local Tailwind build and the sorting fix).* Not run: the rehearsal file that targets the protected restore-check database (its `minova_test` twin passed).

## 3. New findings that affect the pilot
Measured offline with real code and no AI (`docs/ai-comparison/grading-eval-local-baseline.md`):

1. **The keyword fallback marks correct written answers far too low.** Fully correct answers earned about 13% of the marks and paraphrased ones about 6% (Final Test draft rubrics; the practice questions' concepts were not measured).
2. **A simultaneous submission exhausts the AI grading budget.** Five students submitting 10 answers each at the same moment get 21 AI-graded and 29 keyword-graded. Thirty seconds apart: all 50 AI-graded.
3. **This also affects a pilot without the Final Test.** The Easy/Medium/Hard assessments use the same grader, and their question pool includes short-answer and problem-solving questions.
4. **The Final Test grader sees only short criterion labels**, never the model answer, and its prompt has no untrusted-answer guard. 66% of the draft criteria are three words or fewer.

**Mitigations that need no code change:** stagger submissions at least 30 seconds apart, treat written-answer scores in the pilot as provisional, and check the stored provider tags afterwards.

**Decision for you (item 13):** what happens to an answer that could only be keyword-graded? Options: keep the score and say so (today), mark it "needs review" and withhold pass or fail (recommended for the Final Test), or retry the AI later.

## 4. Pending but safe to do (no approval needed)
- Decide the keyword-graded policy (item 13).
- Decide whether DBMS Concurrency Control is in the outline (item 4), and which of the 177 outline-unconfirmed questions are IN or OUT (offline, using the pack).
- Choose the first Final Test pilot topic (suggestions in section 8).
- Fill in the run sheet, adapt the feedback form, and plan the staggered submission order.
- Check the page on the pilot room's network. Tailwind no longer needs the internet; Google Fonts (falls back to system fonts) and the YouTube player (falls back to a link) still do.
- An instructor reviews the gold-set expected marks and adds a few anonymised real answers.
- Practise review on `minova_test`.

## 5. Requires your approval (none given)
| Action | Notes |
|---|---|
| `studyguard` backup and restore-check | Creates a dump file and one scratch database |
| `JWT_EXPIRES_IN=12h` and a backend restart | Configuration change |
| Real Groq usage in the pilot | Real usage on the live key |
| Real Groq calls for the grader comparison | Stage 1 is 51 calls; the maximum is 612 |
| Any real Gemini call, including `npm run verify:gemini` | Quota or paid usage on an unverified key |
| A Final-Test-only grading switch, a prompt change, a temperature change | Changes provider routing or how students are graded |
| Import the 1,140 drafts as DRAFT | Database writes; makes the importing account the author |
| Verify and publish questions | Never in bulk |
| Create accounts, change roles, create testing grants | Data changes |
| Revoke the 11 expired grants, delete scratch databases, delete the stray lock file | Deletions |
| The `tokenVersion` migration | Schema change |
| Commit and push today's work | Files listed in section 7 |

## 6. Requires a human reviewer
- Verify every question you want students to see, and decide IN or OUT of outline (177 precise items).
- Fix the 7 ambiguous stems and expand the 8 short model answers.
- Rewrite rubric criteria that are not self-contained.
- Write replacement theory questions where one is rejected (there is no spare per topic).
- Confirm the gold set's expected marks before any grader comparison is trusted.

**Not a blocker today:** a second Developer account (your decision). It becomes a blocker the moment anyone wants a question VERIFIED in the app.

## 7. Blockers

### Blocks a pilot without the Final Test (each must be done, or knowingly accepted)
1. Fresh backup and restore-check (approval).
2. Approval of real Groq usage (tutor, Adaptive Learning, written-answer grading).
3. A decision on session lifetime: `JWT_EXPIRES_IN=12h` (approval), or accept the 7-day token risk.
4. The dry run with one test student, student registration, and a check on the room's network (fonts and video are the only external parts).
5. Agreeing to stagger written-answer submissions and to treat those scores as provisional.

### Additionally blocks a pilot with the Final Test (for the topic you pilot)
6. Owner decisions on the outline questions for that topic (and DBMS Concurrency Control if you choose it).
7. Approval to import the drafts as DRAFT.
8. Human review of at least 5 problem-solving and 5 theory questions for that topic.
9. **A way to VERIFY them in the app**: a different account or the audited exception. Neither exists, and neither was created or enabled.
10. Approval to publish that topic's set.
11. A Final Test testing grant per student (approval).
12. The keyword-graded policy (item 13), and a decision on the grader comparison (item 12).

**Only the topic you pilot needs this**, not all 57. Topics where nothing is flagged and nothing is outline-unconfirmed are the easiest first choice, for example DBMS Normalization, DBMS SQL, DSA Recursion, OOP Constructors or SPL Strings. Each has all 15 problem-solving and all 5 theory questions without a flag.

## 7a. Added 2026-11-11: Final Test semantic grading

Details in `docs/topic-exam/FINAL_TEST_GRADING_REPORT_2026-11-11.md`. The grading, result and teacher-review software is built and tested with mocks; it is **off** until configured. **Final Test pilot: NOT READY.**

| # | Item | Needs |
|---|---|---|
| 16 | **0 of 57 topics have a published Final Test question** (read-only audit) | Approval to import the drafts as DRAFT; a human reviewer; a way to verify in the app (a second account or the audited exception); explicit publication of full 5 + 5 sets |
| 17 | Verify the current Gemini model (`npm run verify:gemini`) | Approval (a real Gemini call; the earlier attempt timed out) |
| 18 | Measure the grader on the real Gemini (51 calls for one pass over the gold set, 153 for three) and its real latency, quota and review rate | Approval (real provider calls) |
| 19 | Switch on `FINAL_TEST_GRADING_PROVIDER=gemini`, and set `GEMINI_RPM_LIMIT` and `FINAL_TEST_GRADING_MAX_WAIT_MS` for the pilot | Approval (environment change); only when no Final Test attempt is in progress |
| 20 | A teacher on duty to confirm the answers sent to review during a real run | A human reviewer |
| 21 | A fresh `studyguard` backup before the first real use | Approval (procedure in `FINAL_TEST_SEMANTIC_GRADING.md` section 10) |

## 8. Readiness
- **Pilot without the Final Test:** **not ready yet.** Items 1 to 5 in section 7 are open. They are all approvals, decisions and logistics: no code blocker is known.
- **Pilot with the Final Test:** **not ready.** Items 1 to 12 in section 7 are open, and the app cannot verify a question until a second account (or the exception) exists.

Previous reports said a pilot without the Final Test was "ready with limitations" once the backup was taken. This audit adds two conditions to that statement: stagger the written-answer submissions, and treat those scores as provisional.
