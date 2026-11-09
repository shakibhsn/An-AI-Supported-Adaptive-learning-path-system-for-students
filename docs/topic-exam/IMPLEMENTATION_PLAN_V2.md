# Implementation plan v2 - Option B course exam, question bank, async grading, testing (PLAN; nothing implemented or applied)
Basis: `UNIFIED_ARCHITECTURE_V2.md` (decisions 1-11, Option B approved). Evidence produced for this plan is listed in section 9. Every apply/import/role/commit/deploy step below is gated and is **not** performed.

## 1. What is already done and verified (no database changed)
| Item | Artifact | Verification |
|---|---|---|
| Exact additive schema (17 new tables incl. optional links) | `backend/prisma/proposed/v2/models.v2.prisma`, `schema.v2.prisma` | `prisma validate` passes; `prisma migrate diff` (offline) shows only CREATE TABLE/INDEX and ALTER on **new** tables, no DROP/RENAME, no existing table touched |
| Three independent migrations + rollbacks | `prisma/proposed/v2/migrations/{20261110090000_question_bank, 20261111090000_course_exam, 20261112090000_testing}` | applied in an **in-memory PostgreSQL (PGlite)** after the repo's 9 existing migrations: **90/90 checks pass** (`IN_MEMORY_VERIFICATION.md`), including constraint/trigger behaviour, rollback, re-apply, and "existing schema fingerprint identical before/after" |
| Grading queue design | `GRADING_BUDGETS_AND_GROQ_LIMITS.md`, `scripts/simulateGradingQueue.cjs` | 10/10 simulation checks (`GRADING_QUEUE_SIMULATION.md`): no job lost, autotune lowers over-optimistic budgets, provider-down falls back to review, concurrency never exceeded |
| Role plan | `RESTRICTED_TESTING_DB_ROLE.md` | documentation only (SQL not executed, by instruction) |
| 174 draft solutions + review package | `backend/content-drafts/`, `CONTENT_REVIEW_PACKAGE.md` | 60/60 calculation checks; draft rules pass |
| Regression baseline | existing suites | typecheck clean; unit `npm test` (16 suites) green; DB suites on `minova_test`: exam 115, dev-exam 88, coding 55, unlock 20, integration 68, review 66, untimed 17, practice 33 - all pass |
A real defect was found and fixed by the in-memory run: a CHECK using `NULL IN (...)` silently allowed a TOPIC_ASSESSMENT testing override without a difficulty. It is fixed in `hardening_m5.sql` and covered by a test.

## 2. Phases (two-day baseline; each ends with its tests green; every DB-applying step needs your approval)
| Phase | Days | Deliverables (files) | Tests that must pass first |
|---|---|---|---|
| 1 Question bank backend | 1-2 | M4a applied to `minova_test` only. `services/questionBank/{versioning,lifecycle,verification,exception,audit}.service.ts`; snapshot fix: exam review reads only the attempt's frozen snapshot | unit state-machine tests; DB trigger tests (reuse the 90 PGlite cases against `minova_test`); review-snapshot regression |
| 2 Developer Panel | 3-4 | `controllers/questionBank.controller.ts`, `routes/questionBank.routes.ts` (`/api/dev/question-bank/*`), panel UI in `frontend/index.html` | role matrix (student 404 / developer / admin), Chromium panel suite, audit-row assertions |
| 3 Grading engine | 5-6 | `services/grading/{rubric,budget,worker,queue,reviewQueue}.service.ts`; fake provider for tests; worker started from `server.ts` behind `GRADING_ENABLED` | queue unit tests (port of the simulator), 429/5xx fakes, lease/restart, idempotency, load test |
| 4 Course exam backend | 7-8 | M4b applied to `minova_test`; `services/courseExam/{config,selection,attempt,finalize,eligibility}.service.ts`; store interface (`OfficialStore`) | unlock (all eligible topics Easy/Medium/Hard), selection (24x5 + 16x2, coverage, no repeat, VERIFIED+PUBLISHED only), timer/autosave/tab rules, bypass attempts |
| 5 Student UI | 9-10 | course-exam card and flow, grading-status page, review queue UI; per-topic exam cards hidden by feature flag (APIs kept) | Chromium + e2e, phone-width, accessibility |
| 6 Testing sessions | 11-12 | M5 applied to `minova_test`; `services/testing/{override,attempt,finalize}.service.ts` with `TestingStore`; labelled TESTING_SESSION UI; revocation | isolation/contamination suite, unverified-question rules, revoke-in-flight |
| 7 Topic-assessment testing | 13-14 | `TestingAssessmentAttempt` store; Easy/Medium/Hard testing flow | contamination tests: no mastery/unlock/achievement/analytics change |
| 8 Hardening | 15-16 | regression, load, security review, migration rehearsal on a restore, readiness report | all suites, rehearsal, owner review |
Order matters only through foreign keys: M4a -> M4b -> M5. Content verification runs in parallel from day 1 and is the real critical path: **a course is `CONTENT_READY` only when enough VERIFIED + PUBLISHED questions pass the coverage gate** (no course is today).

## 3. API contract (additive; existing `/topics/:id/exam/*` and `/dev/exam/*` unchanged)
Student (auth required; server-authoritative; never returns answers, rubrics, solutions or `verificationAtServe` of other users):
- `GET /api/course-exams/:courseCode/state` - eligibility, lock reason, attempts used/left, cooldown, result, config summary.
- `POST /api/course-exams/:courseCode/attempts` - start (409 if locked/open attempt/cooldown/max attempts/config disabled).
- `GET /api/final-exam-attempts/:id` - questions (stems, options, marks only), deadline, saved answers, `rev`.
- `PUT /api/final-exam-attempts/:id/answers` - autosave with `rev` (optimistic, idempotent); `POST .../tab-event`; `POST .../submit`.
- `GET /api/final-exam-attempts/:id/status` - `grading` progress (answers graded/total, ETA), partial marks flagged provisional.
- `GET /api/final-exam-attempts/:id/result` and `/review` - only after `completed` and per `reviewMode`; review reads the frozen snapshot only.
Testing sessions (same shapes, separate namespace and tables): `/api/testing-attempts/:id/*`, labelled `TESTING_SESSION`, never returns or writes official data.
Developer/Admin (`/api/dev/...`, DB role per request, rate-limited, audited): `question-bank/{questions,versions,verify,publish,exceptions,coverage,shortages}`, `course-exams/:courseCode/config`, `grading/{queue,review,retry}`, `testing-overrides` (grant/list/revoke, add listed questions).
Rules: every state change writes an `AuditLog` row; errors use the existing `{error:{code,message}}` envelope; no endpoint accepts a client-computed score, deadline or question list.

## 4. Developer Panel (spec)
Tabs: **Question bank** (filter by course/topic/type/status; version history; side-by-side diff; rubric editor whose criteria must sum to marks; outline reference), **Verification queue** (checklist, approve/request changes, author != reviewer enforced; Admin exception dialog with reason >= 20 chars and daily cap), **Coverage** (pool depth, shortages, unverified counts per topic, "course READY?" gate), **Course exam config** (duration, pass %, attempts, cooldown, structure; timing validator shows work vs duration), **Grading queue** (depth, oldest job, 429s, NEEDS_REVIEW list with manual award), **Testing overrides** (grant with reason/expiry/session cap, list questions, revoke, session log). Shown only to DEVELOPER/ADMIN; student sessions get 404 (existing pattern).

## 5. Backward compatibility
New tables only; `ExamAttempt`, per-topic exam services/routes/tests, coding, hub unlock, practice, mastery formulas and thresholds (Easy 80 / Medium 85) unchanged. Readiness probes (as `examInfrastructureReady()`) make new routes return 404/disabled until their tables exist, so code can ship before a migration. `CourseExamConfig.enabled=false` by default. Per-topic cards are hidden only by a flag at Phase 5 (data kept, reversible).

## 6. Missing dependencies and risks found (with status)
| Finding | Impact | Status / action |
|---|---|---|
| ZERO VERIFIED content anywhere (`ContentReview` has 0 rows); `outlineStatus` unknown for all legacy questions except the DSA outside-outline list | no exam can open | critical path; instructor review package ready; outline mapping needed for OS/CA/DBMS/OOP/SPL |
| Review screens read LIVE bank data (history gap); exam snapshots lack version ids/explanations | edited questions would change past reviews | fixed in Phase 1 (snapshot-only review) |
| Fail-open default "no `TopicExamSettings` row = eligible" | a new topic could appear in the course gate | course gate uses an explicit `CourseExamTopic` list (fail-closed) |
| The app connects as the PostgreSQL superuser; one role only | no database-level isolation today | restricted testing role plan (not executed); main app least-privilege is a later, separate change |
| Groq limits unknown | grading speed unknown | everything configurable; simulator + autotune; table in section 7 |
| One DSA topic has < 25 valid questions | thin pool for that topic | accepted earlier for per-topic; course gate uses course-wide pool (DSA: 48 PS, 48 SA before verification) |
| Pools vs structure | 24x5 + 16x2 needs >= 48 PS and >= 32 SA at depth 2 | every course has >= 48 PS (DSA 48, OS 54, others 60) and >= 48 SA (DSA 48, OS 54, others 60) before verification/outline filtering; DSA is exactly at the 2x PS limit, so it has no spare problem-solving questions after any rejection |
| Draft solutions exist for Problem-Solving only; Short-theory (SHORT_ANSWER) items have expected concepts but no worked solution | verification checklist needs a model answer | rubric from expected concepts is the minimum; short-theory model answers can be drafted next (content task) |
| Frontend is a single 7k-line file | UI additions raise regression risk | new UI isolated in its own sections, Chromium suites per phase |

## 7. Groq values to update when you have the real limits (all env/config, no code change)
`GRADING_RPM_BUDGET` (50-70% of RPM), `GRADING_TPM_BUDGET` (50-70% of TPM), optional `GRADING_DAILY_REQUEST_BUDGET` / `GRADING_DAILY_TOKEN_BUDGET` (from RPD/TPD), `GRADING_WORKER_CONCURRENCY` (<= `GROQ_MAX_CONCURRENT` - 2), `GRADING_EST_TOKENS_PER_CALL` (from observed usage). Capacity: submissions/minute = min(RPM_budget/40, TPM_budget/44,000).

## 8. Security checklist (each item gets a test in the phase shown)
| Threat | Control | Test |
|---|---|---|
| Student calls developer/testing APIs | `requireAuth` + DB role per request; 404 for students | role matrix (P2) |
| Answer/rubric/solution leakage | client DTO whitelist; review only after completion from snapshot | non-disclosure tests (P4) |
| Client forges score/deadline/questions | server computes all; DB CHECKs; unique open attempt index | bypass suite (P4) |
| Unverified question reaches an official exam | selection filter + DB trigger `ceaq_published_only` | trigger tests (done in-memory) + P4 |
| Testing data contaminates official data | separate tables, no FKs, store interfaces, static import test, optional restricted DB role | contamination suite (P6/P7) |
| Prompt injection via student answer into grader | answer sent as quoted data, fixed system prompt, output schema validation, marks capped by rubric, low-confidence -> review | grader tests (P3) |
| Grading abuse / cost | per-attempt job cap (40), budgets, no re-grade endpoint for students | queue tests (P3) |
| Audit tampering | append-only triggers on `AuditLog`, `GradingEvent`, `ExamQuestionVerification` | done in-memory |
| Admin exception misuse | reason >= 20, approver != author, daily cap, off in production, reported | P1 |
| Secrets | none in repo (checked this round: `.env`, `.env.test` ignored; no key patterns in new files); API key never logged | CI grep (P8) |
| Code execution | out of scope for Course Exam v1; config validator rejects a coding section | P4 |

## 9. Evidence index
`backend/prisma/proposed/v2/IN_MEMORY_VERIFICATION.md` (90/90), `docs/topic-exam/GRADING_QUEUE_SIMULATION.md` (10/10), `backend/content-drafts/review-package/CALCULATION_EVIDENCE.md` (60/60), regression results in section 1. Reproduce: `node scripts/buildV2Proposal.cjs && node scripts/splitV2Proposal.cjs`, `PGLITE_DIR=<dir> node scripts/verifyV2InMemory.cjs` (PGlite is installed outside the repo), `node scripts/simulateGradingQueue.cjs`.
Honest limits: in-memory PostgreSQL is real PostgreSQL code but not the user's server; a rehearsal on a restore of the real dev database is still required before any apply. The role SQL has not been executed anywhere.
