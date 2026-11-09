# Topic Final Test - schema changes and coding-sandbox plan

> **Status 2026-11-08:** M6 (section B) was APPROVED by the owner and APPLIED to `studyguard` and `minova_test` (details in section B2). M7 (section C) and the sandbox (section E) remain proposals only.

## A. Why a schema change is needed at all
Developers can already grant an individual student testing access to ONE Easy, Medium or Hard assessment of ONE topic (scope `TOPIC_ASSESSMENT`). The same cannot yet be done for a topic's **Final Test**, because the database `CHECK` constraints on `TestingOverride` allow only two scopes: `COURSE_EXAM` and `TOPIC_ASSESSMENT` (`TO_scope_chk`, `TO_scope_fields_chk`). Inserting a Final Test grant is rejected by the database. This is a constraint limit, not a missing table.

## B. Proposed migration M6 (constraint-only, no new columns, no data change)
1. Drop and re-create `TO_scope_chk` to allow a third value, `TOPIC_FINAL`.
2. Drop and re-create `TO_scope_fields_chk` so that `TOPIC_FINAL` requires `topicId` set and `difficulty` NULL (same shape as `TOPIC_ASSESSMENT` minus the level).
3. Re-create the unique "one active grant per student+scope+topic(+level)" index so a Final Test grant for Array does not collide with, or unlock, Linked List.
4. Relax the matching `CHECK` on `TestingExamAttempt` (if it names the scope) - the table already has `overrideId, studentId, courseId, servedQuestions, status`, so it can store a topic Final Test testing attempt; the topic is read from the grant.

Application code that goes with it (after approval): grant/revoke/extend for `TOPIC_FINAL`, a testing-session start path that draws from the same bank query as the official Final Test (VERIFIED + PUBLISHED + this topic only), and the "Unlocked for testing - not counted" marker on the topic's Final Test card (the same pattern as the Easy/Medium/Hard marker already built).

**Compatibility:** purely additive to the allowed values; every existing row stays valid; old code that only writes the two existing scopes keeps working; no existing query changes.
**Rollback:** re-create the two constraints with the original two-value definitions (safe once no `TOPIC_FINAL` rows exist; if any exist, revoke/delete those test rows first - they are testing rows, never official data). A rehearsal on a restored copy of `studyguard` (the existing check DB workflow) is proposed before any real apply.
**Approved by the owner on 2026-11-08 and applied.**

### B2. What was actually done (2026-11-08)
| Step | Result |
|---|---|
| Read-only pre-check of `studyguard` (`scripts/m6Inspect.cjs`) | both constraints exactly as documented; 11 grants (1 COURSE_EXAM, 10 TOPIC_ASSESSMENT); 0 rows would violate the new rules; 12 migrations in history |
| Verified backup (`scripts/backupAndVerifyDev.ts --confirm --label=pre-m6 --rehearse=...`) | `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-m6__2026-11-08T14-33-06-806Z.dump` (664,045 bytes, sha256 1ac584e3...5d15); restored into `minova_restore_check_20261108_143306`: 45 tables, 4,220 rows, identical columns, indexes, constraints, history and content; allChecksPassed = true |
| Rehearsal on the restored copy | M6 applied (4 statements, existing rows and columns kept); rollback to the exact pre-M6 definitions; re-apply + history registration - all OK, row counts unchanged |
| Apply to `studyguard` (`scripts/applyM6.cjs --apply --register --approved-for-db=studyguard --backup=<that dump>`) | one transaction; constraints now allow TOPIC_FINAL; 11 grants unchanged; every table's row count unchanged; `_prisma_migrations` row `20261114090000_testing_topic_final` (checksum 2f36cb42...8f3b = sha256 of migration.sql, Prisma's convention); `prisma migrate status`: 13 migrations, "Database schema is up to date" |
| Apply to `minova_test` | same, for the automated tests |

Exact SQL: `backend/prisma/migrations/20261114090000_testing_topic_final/migration.sql` (also mirrored in `prisma/proposed/v2/migrations/` so the in-memory test harness applies it after the testing tables). Rollback: `backend/prisma/proposed/v2/m6_rollback.sql` via `node scripts/applyM6.cjs --target=<db> --apply --rollback --register` (refuses while any TOPIC_FINAL grant exists; on studyguard only when the owner asks).

### B3. How a TOPIC_FINAL grant works (application code)
- Grant (single or batch) names one student, one course, one topic; the topic must belong to the course; no level; unverified questions are impossible (TO_unverified_chk unchanged).
- The student starts it from the topic page (`POST /testing-final-tests/:overrideId/start`). The server checks owner, scope, revocation, expiry and remaining sessions, then the existing topic exam engine builds an attempt for the GRANT's topic only, from the same VERIFIED + PUBLISHED bank, with the same complexity-based timer, stored with isDevTest = true (never counted: no mastery, result, achievement, attempt-limit or cooldown change) and linked to the grant in configSnapshot.testingOverrideId. A second click resumes; only a new attempt uses a session.
- Revoke blocks new attempts (a started one may finish); Extend expiry (new, any grant type, max 30 days, revoked grants cannot be revived); all audited (TESTING_GRANT, TESTING_FINAL_START, TESTING_EXTEND, TESTING_REVOKE).

## C. Optional, separate proposal M7 (NOT applied; only if you want them stored in columns)

Complexity is now available WITHOUT a migration: it is derived from each question's stored estimated minutes (Standard / Moderate / Complex, thresholds configurable with `FINAL_TEST_COMPLEXITY_MINUTES`) and shown in the Developer Question Bank. A stored column is only needed if a reviewer must set complexity independently of the time estimate.
- `ExamQuestionVersion.complexity` (`LOW|MEDIUM|HIGH`, nullable) - today complexity is expressed through the per-question **estimated minutes** (already stored) and difficulty; a separate column is only needed if you want to filter/report by complexity.
- A coding question type in the bank (`ExamQuestion_type_chk` currently allows only `PROBLEM_SOLVING`, `SHORT_ANSWER`, `MCQ`) with a test-case table (hidden + visible cases). Existing `CodingProblem` already has test cases for the legacy per-topic exam; the question-bank equivalent would reuse its shape.
Both are nullable/additive. Not needed for the Final Test to work with problem-solving and theory questions.

## D. Student ID / username / account status
- Student ID: stored from signup in `User.studentId` (required for students), shown in the Developer directory; searchable by Student ID, name and email. Accounts without a Student ID (staff/Developer accounts) are shown as "no Student ID", never invented.
- **Username** and **account status** columns do not exist in the schema, so they cannot be displayed or searched. Email is the login handle. Adding them would be a new-field migration and needs your separate approval.

## E. Code questions - why they are disabled, and the safe plan
There is **no secure code-execution environment** in this project. The code-execution layer has only `fake` and `none` providers, so coding questions stay disabled in the Final Test and no code editor is shown. Running student code on the application server would let a student read `.env`, the database, or the network, so it will not be done.

Requirements for a real sandbox (all must hold): one isolated container/microVM per submission; no network; no mounted secrets, environment variables or database access; hard CPU, memory, process-count and wall-time limits; read-only root filesystem with a small scratch directory removed afterwards; output size cap; per-student isolation; results returned only as pass/fail per test case. Options: a self-hosted runner (e.g. isolated containers with gVisor/Firecracker) or a vetted hosted execution service. Grading: hidden + visible test cases, partial credit by cases passed, optional rubric for style - never exact-text matching.
Decision needed from you: which runner to adopt (this is infrastructure and cost). Until then, programming-skill questions can still be asked as written problem-solving questions graded by rubric.
