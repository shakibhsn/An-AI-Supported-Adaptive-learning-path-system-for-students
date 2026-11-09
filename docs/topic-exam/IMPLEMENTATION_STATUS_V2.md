# Implementation status v2 (what is built, what is tested, what is blocked)
Nothing below is connected to the running application, and no migration has been applied to any database. The new code lives in `backend/src/services/v2/` (not imported by `app.ts`/routes) and is tested against the PROPOSED schema in a throwaway in-memory PostgreSQL. Run: `PGLITE_DIR=<folder with node_modules/@electric-sql/pglite> npm run test:v2` (without it the DB-backed suites print SKIPPED, never a silent pass).

## 1. Built (code)
| Module | File(s) | What it does |
|---|---|---|
| SQL abstraction | `sql.ts` | one small `SqlClient` interface; Prisma adapter for production, in-memory PostgreSQL for tests |
| Question bank | `questionBank.service.ts` | create question/version, draft edit, new version (old never edited), verification with checklist (author != reviewer), limited audited Admin exception (off by default, off in production, reason >= 20, approver != author, daily cap), solution verification, outline decision, publish (verified + in-outline only, supersedes previous), unpublish, archive, coverage, audit on every change |
| Rubric engine | `rubric.ts` | rubric validation (marks sum), keyword evidence, marks-based partial credit, combining model judgement with evidence (clamp, quote-must-exist, confidence, disagreement, provisional marks, unknown ids ignored) |
| Grading budgets | `gradingBudget.ts` | configuration with conservative defaults (no Groq limits assumed), concurrency clamped to shared gate - 2, rolling RPM/TPM windows, backoff + retry-after, circuit breaker, header autotune |
| Provider layer | `gradingProvider.ts` | injection-safe prompt, strict JSON parsing, transport wrapper (no key handling), fake provider for tests |
| Grading queue | `gradingWorker.service.ts` | idempotent enqueue, `FOR UPDATE SKIP LOCKED` claim, lease recovery, retries, NEEDS_REVIEW with provisional marks, review queue, human review, requeue, progress |
| Course exam | `courseExamConfig.ts`, `courseExamSelection.ts`, `courseExamRules.ts`, `courseExam.service.ts` | defaults (120 min, 24x5 + 16x2, 80%, 3 attempts, 24 h) with timing rule; balanced selection; fail-closed unlock (Easy 80, Medium 85, Hard submitted, every listed topic); start with frozen snapshot, autosave with revision, server deadline, submit -> grading, finalize only when all graded, official result row, cooldown, attempts, review gating, sweeper, developer self-test without official data |
| Testing sessions | `testingExam.service.ts` | grant (reason, <= 30 days, 1-5 sessions, <= 20 listed questions, unverified only on COURSE_EXAM + LISTED_ONLY), revoke (blocks new, started may finish), start (listed + verified fill), labelled view, autosave, submit, finalize into Testing tables only |
| Scripts | `scripts/` | offline schema + migration generation, in-memory verification (90), safety pack generator, queue simulator (10), mutation check (10), bank import DRY RUN |

## 2. Tested (all executed this round)
| Suite | Result |
|---|---|
| `tests/v2/pure.test.ts` (rubric, budgets, provider parsing, prompt safety) | 49 passed |
| `tests/v2/pure2.test.ts` (config, timing rule, selection, thresholds equal the existing 80/85) | 27 passed |
| `tests/v2/questionBank.db.test.ts` | 43 passed |
| `tests/v2/grading.db.test.ts` | 38 passed |
| `tests/v2/courseExam.db.test.ts` | 59 passed |
| `tests/v2/testing.db.test.ts` (incl. static + runtime isolation) | 43 passed |
| Total v2 | **259 passed, 0 failed** |
| Migration verification (`verifyV2InMemory.cjs`) | 90 passed |
| Migration safety pack rehearsal | 15 of 15 checks |
| Queue simulation | 10 of 10 |
| Mutation check (10 deliberate defects) | **10 of 10 caught**; files restored byte-for-byte |
| Existing regression | typecheck clean; 16 unit suites pass; DB suites on `minova_test` (exam 115, dev-exam 88, coding 55, unlock 20, integration 68, review 66, untimed 17, practice 33) pass |
Problems found while testing and fixed: a CHECK that let a NULL difficulty through (fixed in SQL, covered by a test); three test-fixture mistakes (duplicate official attempt number, shallow pool, escaping) fixed in tests; no product defect was hidden by weakening a test.

## 2b. HTTP layer, worker and Groq wiring (built after the `minova_test` apply; see MINOVA_TEST_APPLY_REPORT_V2.md)
**Off by default.** `COURSE_EXAM_V2_ENABLED` unset/false: no v2 route is mounted, no timer starts, the per-topic exam and everything else behave exactly as before (proved by a child-process test). With the flag on but the 17 tables missing (for example the dev database today) the routes answer 503 `EXAM_UNAVAILABLE` and the worker stays idle.
| Piece | Files | Notes |
|---|---|---|
| Student API | `routes/courseExamV2.routes.ts`, `controllers/v2/courseExam.controller.ts` | `/api/course-exams/:code/{state,attempts}`, `/api/final-exam-attempts/:id/{.,answers,tab-event,submit,status,result,review}`, `/api/testing-sessions`, `/api/testing-attempts/:id/*`. Rate-limited saves and mutations; `Cache-Control: no-store`; error envelope `{ code, error }` like the per-topic exam |
| Content API | `controllers/v2/content.controller.ts` | `/api/dev/question-bank/*` (list, create, version, edit draft, verify, Admin-only verify-exception, verify-solution, outline, publish, unpublish, archive, coverage with the readiness gate), `/api/dev/course-exams/:code/{config,topics}`, `/api/dev/grading/{stats,queue,jobs/:id/review,jobs/:id/requeue}`, `/api/dev/testing-overrides` (grant, list, revoke) |
| Authorization | `middleware/v2.middleware.ts` | content routes need a DEVELOPER/ADMIN row read from the database on every request, 404 for everyone else; not tied to NODE_ENV (authoring is a production activity); the verifier exception is Admin-only, off by default and forced off in production |
| Worker | `services/v2/runtime.ts`, `server.ts` | background tick (default 5 s): submit overdue attempts, grade due jobs within budgets, finalise settled attempts; overlapping ticks are skipped |
| Groq | `services/v2/groqTransport.ts`, additive change in `llm.service.ts` (new `rubric_grade` task, usage + token-header reporting) | reuses the shared concurrency gate, breaker and key handling; one HTTP call per attempt (the queue owns retries); shared-gate "busy" waits without penalising the budget; request-count headers are deliberately not interpreted; the key is read only inside `llm.service` |
| Config | `.env.example` | `COURSE_EXAM_V2_ENABLED`, `GRADING_*`, `VERIFIER_EXCEPTION_*` (all commented, safe defaults) |
Tests: `tests/v2/http.minovaTest.ts` 73 (real Express app + PostgreSQL 17 on `minova_test`, scripted model), `tests/v2/groqTransport.test.ts` 16 (mocked `fetch`, dummy key, no quota), `tests/v2/prismaAdapter.minovaTest.ts` 12. Mutation check now covers 12 deliberate defects including "a student reaches content routes" and "a locked exam starts via a direct API call": all caught.
Note: because the suites share `minova_test`, its v2 tables now contain test fixtures and an accumulating `AuditLog` (append-only by design); the earlier "all empty" statement describes the moment of the apply.

## 2c. UI integrated into the existing panels (see UI_INTEGRATION_MAP_V2.md)
**Integration, not recreation.** `frontend/index.html`: 600 lines added, 0 removed; the only touch points in existing code are 5 anchors: the `#courseExamView` container and the `#courseExamCard`/`#courseExamDevPanel` slots in the Assessments screen `s19` / `renderAssessmentsHub`, one `loadCourseExamCard(course)` call, a one-line guard in `loadExamCard` (the per-topic card is not rendered where the course exam is live), and one isolated `<script>` block (functions prefixed `cx`). One small UI bug found by the tests (the verification-queue filter leaking into the bank view) was fixed.
- **Student:** Course Final Exam card between "Topic Assessments" and "Follow-up Assessment": status badge, structure and rules, per-topic prerequisites with the student's best scores, instructions, start (acknowledge then begin), exam view (server timer, numbered chips, autosave, resume after reload, submit confirmation), asynchronous grading progress, result with per-topic marks, answer review (after pass or attempts exhausted), cooldown/attempt messages, and a clearly labelled "Testing session" card (violet banner, UNVERIFIED tag, "not counted"). Renders nothing when the API answers 404 (feature off) or 503 (tables missing).
- **Developer tools:** an extension of the existing violet developer panel pattern, in the same screen: Readiness and coverage, Question bank (list/filter/create with rubric editor/details/verify with checklist/outline/publish/unpublish/archive), Verification queue, Course exam configuration (with the timing validator), Grading and review queue (student text is displayed as text, never executed), Testing overrides (grant by email, revoke), Audit trail. The Admin-only verifier exception action appears only for an Admin.
- **Tests:** `tests/v2/courseExamUi.test.ts`, 82 checks, real Chromium + the current page + the real app + `minova_test` (two consecutive runs pass). Existing Chromium suites against the modified page all pass unchanged: frontend safety 12, topic exam UI 60, developer panel UI 46, coding UI 56, answer review UI 27, practice quiz UI 26, learning materials UI 46, developer end-to-end 27, coding end-to-end 30.

## 2d. Tab-switch integrity (parity with the per-topic exam) - built
`services/v2/tabIntegrity.ts` reuses the per-topic exam's own pure rules (`onTabHidden`, `onWarningChoice`, `savesBlockedByWarning`): first leave warns on return, a second leave or choosing "submit" submits, events are de-duplicated by id, saves wait while the confirmation is open, and the same rules apply to testing sessions. Endpoints: `POST /final-exam-attempts/:id/{visibility,tab-warning}` and the same under `/testing-attempts/:id/`. UI: confirmation dialog (same wording), typing blocked while open, reload-safe, explanation shown after an automatic submit. Tests: 27 server-rule checks (in-memory, corrected migration) + UI dialog flows with the server replies scripted; 14 of 14 deliberate defects caught.
**Resolved:** the correction was approved and applied to `minova_test` only (MINOVA_TEST_APPLY_REPORT_V2.md); the real-database tab path is now verified end to end (HTTP 91, browser 97). Rate limiting: course-exam and testing saves, visibility and tab-warning calls are exempt from the shared per-IP bucket and use per-user limiters, like the per-topic exam.

## 3. Not built yet
- (done: see 2e) Topic-assessment testing sessions.
- Bank import (dry run exists; real import is gated), outline mapping (instructor decisions), restricted role execution.

## 2e. Easy / Medium / Hard testing sessions (TestingAssessmentAttempt) - built and verified
No migration was needed: the table and the override scope already existed in M5.
- **Service** `services/v2/testingAssessment.service.ts`: start/resume, submit, result, per-grant history. Reuses the assessment engine's building blocks (same question bank, 6/2/2 mix, one-time option shuffle frozen in the snapshot, same short-answer evaluator with the same keyword fallback, same subtopic breakdown) but writes **only** `TestingAssessmentAttempt` (plus the audit log and the grant's own counters). It never reads or writes the official attempt, mastery, unlock, learning-path, activity or exam-result tables; the official start endpoint and its unlock rule are untouched, so a level stays locked for everyone without a grant (and a grant does not unlock the official level either).
- **Rules:** grant needs a reason, expiry (<= 30 days), 1-5 sessions, a topic of that course and a level; nobody can grant a session to themselves (a developer's own tests stay in the Developer tools); a revoked, expired or exhausted grant cannot start a NEW attempt; an attempt already started can be resumed and finished (agreed revocation policy); expiry is now recorded on the grant (also fixed for course-exam sessions, where it was rolled back by the failing transaction); double submit is claimed atomically so the AI evaluator runs once.
- **API:** `GET /testing-sessions` (now with topic, level, canStart, open attempt), `POST /testing-assessments/:overrideId/start`, `GET /testing-assessment-attempts/:id`, `POST .../submit`, `GET .../result`; developer `GET /dev/testing-overrides/:id/history`. The student never receives correct answers or expected concepts; every result is labelled TESTING_SESSION with a note that it counts for nothing, and the pass mark is shown "for information only".
- **UI (integrated, no new panel):** Student: the existing testing-session card in the Assessments screen now also lists topic-assessment grants ("Testing session: Hard assessment - Topic"), with an in-session view (options for multiple choice, text boxes for written questions, chips, submit confirmation) and a labelled result. Developer tools -> Testing overrides: a session-type selector (Course Final Exam / Topic assessment with topic and level), the list shows each grant's scope, Revoke (also while an attempt is open) and a History view (attempts, results, grant/revoke events).
- **Verification (real database + real browser):** in-memory 51 checks; real Express + PostgreSQL 17 (`minova_test`) 128-check HTTP suite; real Chromium + current page + real server + real database 128-check UI suite (grant by the Developer in the panel, student on their own account, Medium/Hard still locked before, during and after, revocation mid-attempt, history, course exam still locked, no official row changed). 21 of 21 deliberate defects are caught.
- **Database integrity (read-only check on `minova_test`):** 47 tables, 17 v2 tables, history 6 rows unchanged, drift check empty, no orphan testing attempts, every attempt matches its grant's scope/topic/level, no self-grants, no official attempts or mastery rows for any student who has a testing attempt, no official table references a testing table.

## 2f. Developer practice run, accessibility/dark-mode audit, client resilience - built and verified
- Practice run: `POST /dev/course-exams/:code/practice` (DEVELOPER/ADMIN, role read from DB; service re-checks). Uses isDevTest attempts on the VERIFIED+PUBLISHED pool; never writes CourseExamResult, official attempt numbers, cooldown or eligibility; resumes an open run; labelled `practice` in view/result; review always allowed to the owner. UI: "Practice run" tab in the existing Developer tools. No migration.
- UI audit (`courseExamA11y.test.ts`, 107 checks): contrast AA in light+dark at 1280/375/320, names, touch targets, overflow, dialog semantics/focus trap/Escape/focus return. Fixed: dark-mode rules for the tone classes, slate-400 text, dialog names/trap/Escape, live region for time warnings, aria-pressed on Developer tabs, reason input label, 320 px overflow in the grant form.
- Resilience (`courseExamResilience.test.ts`, 36 checks): fixed frozen submit dialog when offline, submit over unsaved answers, auto-submit without retry, silent 401 loop, retry storm (now exponential backoff), grading poll dying offline, early auto-submit after a client clock jump (now re-synced with the server).

## 2g. Final completion pass
- Bug fixed: abandoned *testing* exam attempts were never swept at their deadline (only official ones were). Added `expireOverdueTesting`, called from the scheduler tick; in-memory tests added (idempotent, jobs queued once).
- Contrast checks skipped for gradient backgrounds: investigated; no text in the course-exam/testing/Developer screens sits on a gradient (audit now asserts skipped = 0 on every scene).
- Tab-switch scope: course exam, course-exam testing sessions: covered (pure rules + DB + HTTP + browser). Easy/Medium/Hard assessments (official and testing) are untimed and unrestricted by the agreed design (verified by `topicAssessmentUntimed` 17/17), so tab rules are NOT APPLICABLE to them. The per-topic Full Topic Exam keeps its own existing rules.
- Students' previous testing results: not required by the agreed requirements (testing sessions are not academic records; the Developer History view holds them). Not built.
- Topic configuration for the six existing courses prepared as a read-only proposal: COURSE_EXAM_TOPIC_CONFIG_PROPOSAL.md (not applied; v2 tables do not exist in studyguard).
- New docs: SCREEN_READER_TEST_CHECKLIST.md, INSTRUCTOR_REVIEW_STATUS.md. No Instructor role/panel exists; none created.

## 2h. Pilot preparation batch
- Rehearsal on a restored copy of studyguard: PASS (REHEARSAL_REPORT_V2.md). studyguard unchanged.
- FINAL_MIGRATION_EXECUTION_PLAN_V2.md + guarded `scripts/applyV2ToStudyguard.cjs` (dry run by default; --apply needs approval flag and a fresh verified backup). Dry run against studyguard passed pre-checks; nothing applied.
- PILOT_ENVIRONMENT_SETUP.md: Developer account, flag/Groq config (no secrets), topic lists, smoke test.
- Question bank import package for all six courses (684 UNVERIFIED drafts, 100% mapped to real topic and legacy ids) + coverage simulation (0 shortages) + `bankImport.service.ts` and guarded `scripts/importBankPackage.ts` (dry run default; refused on studyguard today: no v2 tables). In-memory tests 12/12: only UNVERIFIED/DRAFT/UNKNOWN, idempotent, Developer-only, bad rubric rejected, not served by exams.
