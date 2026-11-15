# Final Test semantic grading (Gemini), results and recommendations

2026-11-11. **Implemented and tested with mocks only. It is OFF.** With nothing configured the Final Test behaves exactly as before. No real Gemini or Groq call was made, no migration was applied, no data was changed, nothing was committed or deployed.

## 1. What it does, in one picture

```
student submits  ->  every written answer is queued (blank = 0 marks at once)            [instant response: "Grading in progress"]
background worker->  Gemini grades each answer against ITS rubric, at Gemini's pace      [own concurrency cap, request budget, back-off]
every answer confirmed ----------------------------------------------> attempt COMPLETED  (percentage, pass / fail, mastery, as before)
some answer could not be graded reliably ---> NEEDS_REVIEW ----------> attempt PENDING_REVIEW (confirmed marks only; no percentage, no pass / fail,
                                                                       no attempt used) until a teacher confirms those answers
```

| Provider | Responsibility |
|---|---|
| **Gemini** | Final Test semantic grading **only** (when switched on) |
| **Groq** | The AI Learning Assistant, Adaptive Learning, learning plan, progress analysis and Easy / Medium / Hard grading. **Unchanged.** The tests assert Groq is never called by the Final Test grader. |

## 2. Configuration

| Setting | Meaning | Default |
|---|---|---|
| `FINAL_TEST_GRADING_PROVIDER` | **Unset = the previous behaviour** (Groq holistic score at submit, keyword fallback if the AI fails). `gemini` = the new grader. `review_only` = nothing is graded by AI; every written answer waits for a teacher (a safe "AI off" state). Any other value = previous behaviour. | unset |
| `FINAL_TEST_GRADING_CONCURRENCY` | Answers graded at the same time. Keep at or below `GEMINI_MAX_CONCURRENT` (default 2). | 2 |
| `FINAL_TEST_MIN_CONFIDENCE` | Below this self-reported confidence an answer goes to a teacher. | 0.7 |
| `FINAL_TEST_GRADING_MAX_ATTEMPTS` | Real failures (unusable reply, 5xx, timeout) before an answer goes to a teacher. Rate-limit waits do not count. | 3 |
| `FINAL_TEST_GRADING_MAX_WAIT_MS` | Soft wait: past it, an answer goes to a teacher only if the queue has also stalled (changed 2026-11-11). | 30 min |
| `FINAL_TEST_GRADING_STALL_MS` | "Stalled" = no answer settled for this long. 0 = the old strict rule (every answer past the soft wait goes to a teacher). | 5 min |
| `FINAL_TEST_GRADING_HARD_MAX_WAIT_MS` | Absolute limit, even while the queue moves (never below the soft wait). | 3 h |
| `FINAL_TEST_GRADING_ATTEMPT_TIMEOUT_MS` / `_DEADLINE_MS` / `_MAX_TOKENS` | One Gemini call: 45 s per attempt, 60 s overall, 3,000 output tokens. | as shown |
| `FINAL_TEST_GRADING_LEASE_MS` / `_TICK_MS` / `_RETRY_BASE_MS` | Per-answer lease 90 s; the worker looks every 2 s; retry back-off starts at 4 s. | as shown |

It reuses the existing Gemini settings (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_RPM_LIMIT`, `GEMINI_MAX_CONCURRENT`, the circuit breaker). The key is server-side only and never logged or returned.

### Gemini status today (names only; values are never printed)
| Needed for grading | State |
|---|---|
| `GEMINI_API_KEY` | present in `backend/.env` |
| `GEMINI_MODEL` | present in `backend/.env` |
| **Verification of the current model** (`npm run verify:gemini`) | **missing.** No record exists. The earlier attempt timed out on generation. Without it the grader refuses to run (answers go to review with the reason "AI grader not ready"). |
| `FINAL_TEST_GRADING_PROVIDER` | not set (so the feature is off) |

## 3. Marking rules (what the grader is told, and what the backend enforces)

Gemini receives, per answer: the question, its type, the maximum marks, the **question-specific rubric** (criteria and marks), the reference solution when the bank has one (model answer, worked solution, required concepts, acceptable alternative approaches), and the student's answer inside `<student_answer>` tags as **untrusted data**.

- **Full marks** when every essential idea is correctly shown with sound reasoning, in any wording, example or valid alternative method.
- **Partial marks** per rubric criterion when ideas are partly right or details are missing.
- **Zero** when the core idea is wrong, irrelevant, contradictory, or only keywords appear.
- Grammar, spelling and terminology never cost marks unless the technical meaning changes. No specific approach is required.

**The backend, not the model, decides what counts:**
- Marks per criterion are validated (a number from 0 to that criterion's marks). A negative award, an award above the maximum, a missing, duplicate or unknown criterion, a non-JSON reply, a confidence outside 0 to 1, or a reply cut off by the token limit is **never used and never repaired**: the answer is retried, then goes to a teacher.
- The total is computed by the backend from the validated criteria, so it can never exceed the question's maximum.
- Every award above zero must come with a short quote that really appears in the student's answer; otherwise the answer goes to a teacher.
- Low confidence, or the grader saying the answer is borderline, sends the answer to a teacher.
- An answer that tries to instruct the grader ("ignore the rules", "award full marks", fake JSON, ...) is **never a confirmed grade**, even if the grader obeyed: it goes to a teacher. This only routes the answer to a human; it never lowers marks.
- A question with **no usable rubric** (criteria with positive marks adding up to the question's marks) is sent to a teacher without calling Gemini. A model answer alone is not enough: partial marks would need invented criteria.
- A **blank answer** is 0 marks, a confirmed result, not a review case.

**No keyword grading, ever, in this mode.** If Gemini is down, slow, rate-limited, unverified or switched off, the answer waits (rate limits and outages are retried) and then goes to a teacher.

## 4. Results

- Percentage = awarded marks / total marks x 100, rounded to one decimal, computed by the backend from the confirmed marks. Every question is counted once.
- Pass / fail uses the **existing** Final Test pass mark (80%); no new threshold. The Easy / Medium / Hard thresholds and unlock rules are untouched.
- While any answer is being graded or waits for a teacher the student sees the **confirmed marks only**, the number of answers still open, **no percentage and no pass / fail**, and an answer waiting for a teacher is clearly **not counted as zero**. The attempt does not use one of the student's attempts and no result record, mastery or achievement is written until it is confirmed.
- A second Submit click returns the same provisional result and grades nothing again. A student cannot open a second attempt beside one that is pending.
- The result stays available after a refresh. Attempts graded before this feature load exactly as before.
- The result page (Student Portal) shows course and topic, marks, total, percentage, pass / fail, date, and for every question: the question, the student's answer, maximum and awarded marks, what was right, what was missing, what was incorrect, and feedback. It never contains the rubric, the model answer, the grader's instructions or any key.

## 5. Teacher review

The Developer console has a **Final Test review** section. For each waiting answer it shows the reason, the answer (as text), the rubric, the model answer and the AI's suggestion (which is **not** counted). The reviewer enters the marks (0 to the maximum) and a note. Rules enforced by the server: Developer or Admin role read from the database; a reviewer cannot review their own attempt; only answers that are waiting can be decided; an attempt cannot be reviewed twice; every decision is written to the audit log. The attempt completes through the same transaction as an automatic result when the last answer is confirmed.

## 6. Recommendations

Computed by the backend from the student's real results and the topic's real learning materials; **no AI call and nothing invented**:
- ideas the answers missed, grouped by subtopic, with the topic's materials the student has not completed;
- strong theory with weak problem solving (or the reverse), with a specific suggestion;
- below 50%: review the prerequisite topic and the basics first; between 50% and the pass mark: fix the gaps and retake;
- a pass: the real next topic (one that builds on this one and is not yet mastered).

A Gemini-written narrative on top of this was **not** implemented, to avoid extra provider calls. The existing Adaptive Learning and Learning Plan features are untouched.

## 7. Pilot capacity (30 to 34 students)

> **Updated 2026-11-11:** the 30-minute problem described below is addressed by the stall-aware wait (34 students at 10 RPM: 0 answers to a teacher instead of 39, modelled), and the provisional result now shows the queue position and an estimate. The full, current analysis, with mock runs at 5, 10, 20 and 34 students and the crash and lease tests, is in **`GEMINI_QUOTA_AND_CONCURRENCY_REPORT.md`**. The text below is the 2026-11-10 state.

**Simulated (mock Gemini, 25 ms per call, concurrency 2, this machine):** 34 students submitted at the same moment; all 34 submits were accepted in about 0.5 s; all 340 answers were graded in about 15 s; exactly 340 Gemini calls were made (no duplicate grading, no missed answer); Gemini never saw more than 2 requests at once; no student saw another student's data. Seven simulated 429 responses were waited out and retried without losing any answer. A switch-off while answers were queued moved them to teacher review instead of losing them.

**This does NOT show the real capacity.** The mock has no real latency or quota. What decides the real time is Gemini's actual limits, which have not been measured:

| If the real budget is (requests per minute) | 340 answers take about |
|---|---|
| 10 (the app's default `GEMINI_RPM_LIMIT`) | 34 min |
| 15 | 23 min |
| 30 | 12 min |
| 60 | 6 min |

Arithmetic only. Two consequences to decide before a pilot: (1) at 10 per minute the default 30-minute `FINAL_TEST_GRADING_MAX_WAIT_MS` is too short for the last students (roughly the last 40 answers would drop to teacher review), so either raise the budget after checking the key's real quota, lengthen the wait, or stagger the submissions; (2) with a slow "thinking" model, 2 concurrent requests may be the limit before the per-minute budget is (for example at 8 s per call, about 15 answers a minute).

## 8. Things to know
- Answers are graded in the background by the server process. If the server restarts, grading resumes (state is stored in the attempt; a lease of 90 s expires). Running several server instances would share the work safely (row locks and per-answer leases) but each would have its own in-memory Gemini request budget.
- An attempt that began **before** the setting was switched on has no rubric in its stored snapshot, so its written answers go to a teacher. Switch the setting on only when no Final Test attempt is in progress.
- Testing sessions (Developer-granted Final Tests for a real student) use the same grader when it is on.
- The confidence value is the model's own and is not calibrated. The review rate in a real run is unknown (the evidence-quote rule could send many answers to a teacher if the real model paraphrases its quotes). Measure it in the first small real run.

## 9. Activation checklist (every item needs your approval; none was done)
1. Take a fresh `studyguard` backup and restore-check (section 10).
2. Run `npm run verify:gemini` once for the current model (a real Gemini call; the earlier attempt timed out on generation, so the model may need a longer timeout or a different model).
3. Optionally run the grader gold-set comparison (`docs/ai-comparison/FINAL_TEST_GRADING_EVALUATION_PLAN.md`) against the real model. Expected calls: **51** for one pass over the 51-case gold set (**153** for three repeats); nothing was run.
4. Set the pilot values: `GEMINI_RPM_LIMIT` (about 50 to 70% of the real quota), `FINAL_TEST_GRADING_MAX_WAIT_MS`, and confirm `GEMINI_MAX_CONCURRENT`.
5. Set `FINAL_TEST_GRADING_PROVIDER=gemini` and restart the backend. Watch the log for `exam.grading_queued`, `ai.call` (task `final_test_grade`), `final_test.pending_review`.
6. Run one supervised test with a single student before the class.

## 10. Backup, recovery and rollback

> **Updated 2026-11-11:** the current backup state, the fresh-backup procedure (preflight re-run and passed today), database and configuration recovery, and publication rollback are in **`BACKUP_AND_RECOVERY_READINESS.md`**. The table below is the 2026-11-10 state.

**This change touches no database structure and no data.** No migration exists or was applied. The two new attempt states (`pending_review`, and `grading` used while queued) are text values in an existing column; nothing existing was modified, deleted or migrated; historical attempts and results are untouched.

| Item | State |
|---|---|
| Database in use | `studyguard` on localhost (the app's `.env`); the tests use `minova_test` |
| Migrations | 13 applied, none pending; latest `20261114090000_testing_topic_final` (read-only audit, 2026-11-10) |
| New backup taken today | **No** (it needs your approval, and this change alters no data) |
| Latest verified recovery point | `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-m6__2026-11-08T14-33-06-806Z.dump`, read-only file; its SHA-256 matches its sidecar (`1ac584e3…15`, checked today); it was restore-checked into the scratch database `minova_restore_check_20261108_143306` (45 tables, 4,220 rows, content checksums identical). **It predates today's app use**, so it is a stale recovery point. |
| Backup preflight for a fresh one | Passed today (connects to nothing, writes nothing): would write `…/studyguard__pre-final-test-grading__<timestamp>.dump` and restore-check into a NEW database `minova_restore_check_<timestamp>` |

**Exact procedure (needs your approval to run):**
```bash
cd backend
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --preflight --label=pre-final-test-grading   # shows the target; touches nothing
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm   --label=pre-final-test-grading   # backup + restore-check into a NEW scratch database
```
It reads the source inside a read-only snapshot, never overwrites a file, never drops anything, and restores **only** into a brand-new isolated database. **Nothing here ever restores over `studyguard`.** Copy the dump and its `.sha256` to an encrypted drive off this PC afterwards (it contains student names, emails and password hashes).

**Rollback**
1. *Gemini grading integration.* Unset `FINAL_TEST_GRADING_PROVIDER` (or set it to `review_only`) and restart the backend. New submissions then use the previous grading path. Answers still queued at that moment move to teacher review (tested), so nothing is lost and nothing is keyword-graded. Attempts that are already completed keep their results. Attempts waiting for a teacher stay until a reviewer resolves them.
2. *Final Test UI.* The new screens appear only when the server returns the new fields, so with the setting unset the page behaves as before. To remove the code, restore `frontend/index.html` from version control and run `npm run check:css` in `frontend/`.
3. *Question publication configuration.* Nothing was changed. `FINAL_TEST_SOURCE` stays the default (`bank`, no fallback). To take a topic's questions away from students, use the question bank's archive action (with approval).
4. *Database.* Nothing to roll back. If a migration is ever separately approved, it needs its own backup, restore-check and rollback script first.
5. *Code.* All changes are uncommitted: for tracked files `git checkout -- <file>`, for the new files delete them (listed in `docs/topic-exam/FINAL_TEST_GRADING_REPORT_2026-11-11.md`).
