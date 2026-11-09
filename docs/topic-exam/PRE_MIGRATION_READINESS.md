# Pre-migration readiness report (2026-11-06, ~17:50 local)

Scope: everything needed to decide on applying the three topic-exam migrations to the real dev database (`studyguard`).
Nothing in this report applied a migration, assigned a role, staged, committed, deployed or deleted anything.

## Verdict
**Technically ready.** The three migrations, the seed and the rollback were rehearsed end to end on a fresh copy of real dev data and behaved exactly as planned. Real dev is byte-identical to the verified backup. Three non-blocking content items and two housekeeping items are listed below; none requires a code change before migrating.

## 1. Question bank (all 48 eligible topics, read-only on dev)
| Check | Result |
|---|---|
| Topics audited | 48 of 48 present in dev |
| Valid in-outline questions per topic | 47 topics have 27-30; **1 topic below 25: DSA Graphs = 24** |
| Exam size | 47 topics build a full 25-question exam; **DSA Graphs builds 23** (MCQ 14 of 15, Problem 4 of 5; shortage is reported to the student, nothing is duplicated) |
| Invalid questions (bad options/answer key/no key points) | 0 |
| Duplicate question texts | 0 within a topic, 0 across topics |
| MCQs without an explanation | 0 |
| Totals (in-outline, valid) | 1,431 = 858 MCQ + 287 short answer + 286 problem solving; difficulty 480 / 475 / 476 |
| Out-of-outline (listed, excluded from exams only) | 9 (Graphs 6, Trees 3) |
| Rows outside the exam pool | 347 with no subtopic tag (legacy practice bank) + 18 follow-ups; not defects, not used by the exam |

Specific investigation
- **Graphs:** 35 rows; 30 tagged; 6 out-of-outline Dijkstra/Bellman-Ford/Floyd-Warshall questions excluded; 24 remain. Subtopic "Shortest Path" now has only 2 in-outline questions (the BFS ones). Two untagged legacy MCQs are in-outline (BFS shortest path; graph representation) but untagged; using them would fix the MCQ shortage but not the Problem shortage (needs 1 more in-outline Problem question). **Not changed; academic call (see decisions).**
- **Trees:** 36 rows; 3 out-of-outline AVL/red-black excluded; 27 remain (16/5/6) -> full 25-question exam. No shortage.
- **Dereferencing:** 36 rows; 30 valid (18/6/6); nothing excluded; full exam.
- Thin subtopics: DBMS Indexing "Multilevel Index" 2 questions; Graphs "Shortest Path" 2.
- Limitation of this audit: the manifests list no outline subtopics for these topics, so "coverage against the outline" cannot be checked mechanically; coverage was judged from the question subtopic tags only.
- No eligible topic was removed.

## 2. Solutions
| Course | PS questions | Worked solutions | Status |
|---|---|---|---|
| DSA | 48 | 48 | all UNVERIFIED |
| OOP | 60 | 60 | all UNVERIFIED |
| SPL | 60 | 60 | all UNVERIFIED |
| OS | 54 | **0** | none written |
| CA | 60 | **0** | none written |
| DBMS | 60 | **0** | none written |
Missing total 174 (OS 54 + CA 60 + DBMS 60); 156 of them are on eligible topics (OS 54, CA 48, DBMS 54).
Checks on the 168 existing: every solution matches exactly one bank question (0 orphans, 0 missing), has >= 3 steps, no duplicate steps, an example, status UNVERIFIED, none labelled VERIFIED. A word-overlap check against each question's expected concepts flagged 109 (crude: mostly paraphrase). The 31 that missed two or more concepts (DSA 8, OOP 8, SPL 15) were READ IN FULL: **no technical error found** (examples recomputed, e.g. hash 97*31+98 = 3105 -> bucket 5; Java `process(5,5)` ambiguity matches the language's specificity rules). A risky-idiom scan of all 168 (gets, void main, fflush(stdin), unbounded scanf, string ==, ...) found none. **Not read line by line: the other 137.** Nothing was marked VERIFIED; that needs an instructor.

## 3. Coding feature
- The fake provider never executes anything: its only contact with student text is `includes(<marker>)` and one regex; it imports only local types; the static scan (55 checks, self-tested against known-bad snippets) finds no process spawning, eval, Function, dynamic require, network module, HTTP client; no sandbox/runner package exists in package.json.
- Fixed in this review: with the fake active (development/test only) the UI did not say the results were scripted. Now: a banner "Real code execution is not available ... it does NOT run your code", a "Simulated" tag on every result, and with provider `none` the "real code execution is not available" notice appears immediately instead of the buttons. The fake is refused outside development/test; unknown/paid provider names fall back to `none`.
- No paid or external runner was connected.

## 4. Regression and security (final run, after the last code change)
- `tsc` clean. Unit chain: 15 suites, 454 checks, exit 0. Database suites: exam 115, coding 55, developer 88, untimed 17, integration 68, unlock 20, practice 33, materials 48, review 66, frontend 12, migration rehearsals 17 + 10 + 12. Browser suites: exam UI 60, developer UI 46, developer e2e 27, coding UI 56, coding e2e 30, review UI 27, practice UI 26, playlist UI 46. Total about 1,333 checks, 0 failed.
- Isolation: the developer API suite proves a full developer lifecycle changes none of the other 24 tables (checksums), a real attempt of the same user survives a reset, other users/real attempts cannot be touched, students get 404 on every developer route.
- Files: 19 modified, 2 deleted, 47 untracked entries; 0 staged. Secret scan over all 83 changed/new files: only placeholders in `.env.example`; no keys, credentialed URLs, private keys, dumps or `.env`; `.env` and `.env.test` are git-ignored. The only mention of the developer email is in two docs; no password anywhere.
- Review notes: `assessment.controller.ts` diff is a pure move of two helpers (logic unchanged; unlock suite 20/20). `assessmentTiming.service.ts` makes the Topic Assessment timer permanently off (product decision). **Two deleted test files** (`timedAssessment.test.ts`, `timedAssessmentUi.test.ts`) test the abandoned timer; nothing references them; recoverable from commit 421c873; confirm at commit time. `frontend/package-lock.json` (87 bytes) is an accidental empty lockfile from `npx serve`: keep out of any commit.

## 5. Migration readiness
Exact plans (all additive; ALTER TABLE only adds foreign keys FROM the new tables; no existing table or column is touched)
| Order | Migration | Statements | Creates | SHA-256 (migration.sql) |
|---|---|---|---|---|
| 1 | `20261107090000_topic_exam` | 19 (6 tables, 6 indexes, 7 FKs) | UserRole, TopicExamSettings, ExamConfig, ExamAttempt, TopicExamResult, ContentReview | `5b66b379323e8d0651bf9618c8afeaa5964c4871673e342ac4b8cf22b9e51ab4` |
| 2 | `20261108090000_dev_exam_tools` | 4 (1 table, 1 index, 2 FKs) | DevExamOverride | `ecedf0369a76d84580574d25ef88f0ee57d58ba3b5fc8712a8002fe5d24fa201` |
| 3 | `20261109090000_coding` | 11 (3 tables, 3 indexes, 5 FKs) | CodingProblem, CodingTestCase, CodeSubmission | `dadcd1ad39bb48e12e80671a547544dbdcba3fc11156734602b889043c57ff85` |
Rollback files (reverse order 3, 2, 1; each only drops its own new tables): `83c09c33...a049fa` (topic_exam), `d81796f9...b0c` (dev tools), `00ed991c...c9b` (coding).

Prisma's own diff from the real dev schema to `schema.prisma` (read-only) = these 34 statements + 5 statements for the dormant `AssessmentTiming` table (the old, never-applied `20261105090000_timed_assessment` proposal; nothing uses the table; Topic Assessments are permanently untimed). Decision: **leave it unapplied** (documented residual drift; it only matters to `prisma migrate dev`). No destructive or column-altering statement exists.

Rehearsal on a NEW scratch copy of the verified backup, `minova_exam_migration_check_20261106_173139` (migrated, left unseeded):
- backup SHA-256 recomputed = sidecar; restore 19 tables / 4,101 rows (incl. `_prisma_migrations`)
- 3 migrations applied atomically, in order: 84 + 12 + 37 ms; all 19 pre-existing tables byte-identical (row count + content checksum); 10 new empty tables
- schema matches `schema.prisma` except the 5 AssessmentTiming statements
- seed: dry run wrote nothing; apply created 57 rows (48 eligible; Hashing not eligible but visible; 8 hidden/inactive); second apply changed nothing
- student's-eye smoke test (real app on the copy): all 57 exam-state endpoints answer 200 and agree with the manifest (48 cards, 9 none); Hashing no card; existing `/api/courses` and the Easy/Medium/Hard hub state still work; developer API 404; code endpoints refuse; no answer key or developer flag leaks
- rollback in reverse order: all new tables gone, database byte-identical to the original backup; forward migration then re-applies cleanly
- Finding: **0 real (student, topic) pairs meet the unlock rule today**, so right after migration no student sees an enabled "Start exam" (cards show the locked checklist). Expected, not a defect.

Eligibility seed preview (57 rows)
- DSA 7: Arrays, Recursion, Linked Lists, Stacks, Queues, Graphs, Trees (Hashing: visible extension, not eligible)
- OOP 10: Constructors, Access Modifiers, Encapsulation, Overloading, Inheritance, Static Members, Polymorphism, Abstract Classes, Interfaces, Exception Handling
- SPL 5: Data Types, Strings, Structures, Pointers, Dereferencing (inactive, not eligible: Arrays & Pointers, Storage Classes, Dynamic Memory, Deallocation, Call Stack)
- OS 9: OS Fundamentals, Processes, CPU Scheduling, Threads, Synchronization, Memory Management, Virtual Memory, Deadlocks, File Systems
- CA 8: Computer Organization Fundamentals, Performance and Parallelism, Instruction Set Architecture, Number Systems and Data Representation, CPU Organization, Pipelining, Memory Hierarchy, Cache Memory (inactive: I/O Organization, Digital Logic and Boolean Concepts)
- DBMS 9: Database Fundamentals, Relational Algebra, Relational Model, SQL, ER Model, Functional Dependencies, Normalization, Indexing, Transactions (inactive: Concurrency Control)
Seeded groups: 48 eligible+active+visible; 1 not eligible but visible (Hashing); 8 not eligible, inactive, hidden.

Verified backup: `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__before-topic-exam-migration__2026-11-06T06-43-43-292Z.dump`, 561,715 bytes, read-only file, SHA-256 `3785f2898376e57061d119d7b0360b595284f386d97b00a4bae53864d78ba2a1` (+ `.sha256`, `.report.json`); restore check `minova_restore_check_20261106_064343` matched (18 tables, 4,095 rows, content identical).

Real dev unchanged: read-only comparison today: database `studyguard`, 19 of 19 tables byte-identical to the backup, no new tables, `_prisma_migrations` still 6 rows (latest `20261106090000_material_language`).

Rollback instructions (dev, after approval)
1. Soft switch, no data loss: set `TopicExamSettings."examEligible" = false` (all rows) and every Full Topic Exam card disappears while the tables and any student attempts stay. (The `DEV_TOOLS_ENABLED` switch only controls the developer tools, not the student exam.)
2. Full rollback: run the three `rollback.sql` files in the order coding, dev_exam_tools, topic_exam (each is `DROP TABLE IF EXISTS` of its own tables only); then remove the three folders from `prisma/migrations` and the three rows from `_prisma_migrations`. Lossy once students have real exam data (attempts/results are dropped).
3. If anything else were wrong: restore the verified dump into a new database and compare; never overwrite dev in place.

Proposed apply runbook (NOT executed): fresh backup with the same hardened script (adds ~1 min), copy the 3 folders into `prisma/migrations`, `prisma migrate deploy`, run the seed with `--approved-for-db=studyguard`, verify counts and the student smoke test, keep the developer role for a later, separate step.

## Decisions for the owner (none blocks the migration)
1. Graphs: accept a 23-question exam (recommended), or author 1 in-outline MCQ + 1 Problem question, or approve using the 2 untagged legacy BFS/representation MCQs (fixes only the MCQ shortage).
2. Confirm the two deleted timed-assessment test files at commit time.
3. `AssessmentTiming`: leave unapplied (recommended) or add the old 5-statement migration as an optional 4th step.
