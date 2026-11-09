# `ExamAttempt.topicId` relaxation - separate schema review (NOT applied; owner decision 6)
Nothing in this document was executed against any database. All "current state" facts below were read from the real dev database (`studyguard`) with SELECT-only queries inside a READ ONLY transaction, and from `schema.prisma` / the source code.

## 1. Exact current schema of `ExamAttempt` on dev (31 columns)
Created by migration `20261107090000_topic_exam`, applied to dev on 2026-11-06.
| Column | Type | Null | Default |
|---|---|---|---|
| id | text | NO | - (PK, cuid) |
| userId | text | NO | - |
| **topicId** | **text** | **NO** | **-** |
| attemptNumber | integer | NO | 1 |
| isDevTest | boolean | NO | false |
| status | text | NO | 'in_progress' |
| startedAt / deadlineAt | timestamp | NO / NO | CURRENT_TIMESTAMP / - |
| submittedAt, submitReason | timestamp, text | YES | - |
| autoSubmitted | boolean | NO | false |
| configSnapshot, servedQuestions | jsonb | NO, NO | - |
| shortage | jsonb | YES | - |
| savedAnswers | jsonb | NO | '{}' |
| rev, tabSwitchCount | integer | NO | 0 |
| warningState | text | NO | 'NONE' |
| warningShownAt, warningAnsweredAt, gradingStartedAt | timestamp | YES | - |
| eventIds | jsonb | NO | '[]' |
| score, maxScore, percentage | double precision | YES | - |
| passed | boolean | YES | - |
| results, resultSummary | jsonb | YES | - |
| masteryApplied | boolean | NO | false |
| createdAt, updatedAt | timestamp | NO | CURRENT_TIMESTAMP / - |
Constraints: `ExamAttempt_pkey (id)`; `ExamAttempt_userId_fkey -> User(id) ON DELETE RESTRICT`; **`ExamAttempt_topicId_fkey -> Topic(id) ON UPDATE CASCADE ON DELETE RESTRICT`**.
Indexes: `ExamAttempt_pkey`; `ExamAttempt_status_deadlineAt_idx (status, deadlineAt)`; **`ExamAttempt_userId_topicId_idx (userId, topicId)`**.
Referenced BY: `CodeSubmission.attemptId -> ExamAttempt(id) ON DELETE CASCADE` (the only inbound foreign key).

## 2. Is the relaxation actually necessary?
**No - not any more.** It was only needed if course-level attempts were stored in `ExamAttempt`. A course attempt has no single topic, so `topicId NOT NULL` + the topic foreign key cannot hold it. Three ways to resolve that:
| Option | What changes | Verdict |
|---|---|---|
| **A. Relax `topicId`** (nullable) + add nullable `courseId` + CHECK exactly one of the two is set | ALTER on an existing table | possible, but it is the only non-additive step in the whole plan |
| **B. New official table `CourseExamAttempt`** (recommended) | pure addition; `ExamAttempt` is not touched | needs the attempt-store abstraction, which owner decision 5 (separate testing tables, shared engine) already requires, so the extra cost is small |
| C. Store a "representative" topic id | none | rejected: it would put false data in an official record |
**Recommendation: Option B. The relaxation is then not needed and should not be applied.** Option A is documented below only so it can be reviewed separately if you prefer it.

## 3. Option A in detail (for review only)
Exact SQL it would use (NOT run):
```
BEGIN;
LOCK TABLE "ExamAttempt" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "ExamAttempt") THEN RAISE EXCEPTION 'ExamAttempt is not empty - aborting'; END IF; END $$;
ALTER TABLE "ExamAttempt" ALTER COLUMN "topicId" DROP NOT NULL;
ALTER TABLE "ExamAttempt" ADD COLUMN "courseId" TEXT;
ALTER TABLE "ExamAttempt" ADD CONSTRAINT "ExamAttempt_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "ExamAttempt" ADD CONSTRAINT "ExamAttempt_scope_chk" CHECK (("topicId" IS NULL) <> ("courseId" IS NULL));
CREATE INDEX "ExamAttempt_userId_courseId_idx" ON "ExamAttempt"("userId","courseId");
COMMIT;
```
Affected constraints/indexes: NOT NULL on `topicId` (removed); `ExamAttempt_topicId_fkey` (kept; a nullable FK is satisfied by NULL); `(userId, topicId)` index (kept, still useful for per-topic attempts); a new CHECK, FK and index.
Affected code and APIs: Prisma type of `topicId` becomes `string | null`, so TypeScript flags every use: `exam.service.ts` has 74 topic-related lines (13 of them read `a.topicId` / `where: { topicId }` on attempt rows, e.g. lines 115, 139, 149, 191, 239, 241, 265, 406, 408), `devExam.service.ts` 23, `examEligibility.service.ts` 17, controllers 12. The per-topic routes `/topics/:id/exam/*` and `/dev/exam/topics/:id/...` and the attempt view/result/review payloads (`topicId`, `topicName`) would all have to be reworked to cope with a missing topic.
**Proof the table is empty at migration time:** (1) today: `SELECT count(*) FROM "ExamAttempt"` = **0** on dev (read-only, run for this review), and `CodeSubmission` = 0; (2) at migration time the SQL above takes an ACCESS EXCLUSIVE lock first and then raises an exception if any row exists, all in one transaction, so nothing can be inserted between the check and the ALTER and the migration cannot proceed on a non-empty table; (3) the migration rehearsal on a fresh restore repeats the check, and a second test inserts one row first to prove the abort.
Rollback implications: before any course attempt exists the rollback is clean (drop the CHECK, FK, column and index, then `SET NOT NULL`). **After the first course-level attempt exists, rolling back is not possible without deleting or exporting that attempt**, because `SET NOT NULL` fails on rows with a NULL `topicId`. That makes A the harder one to undo after go-live.

## 4. Option B in detail (recommended)
Adds `CourseExamAttempt` (+ `CourseExamAttemptQuestion`); `ExamAttempt`, its constraints, indexes, the `CodeSubmission` link and every existing per-topic row/API stay exactly as they are (deprecated, unused by the course exam). Rollback = `DROP TABLE` of the new tables only; it never affects any older table. No proof of emptiness is needed for an untouched table, and the new table can be created at any time. The engine reaches both attempt tables through one small store interface, which the testing tables (decision 5) need anyway.

## 5. Side-by-side comparison (owner request: HOLD until understood)
Plain-language difference: **A changes an existing table so it can hold two kinds of attempt. B leaves that table alone and adds a second table for the new kind.** Nothing below has been run.

| Aspect | Option A: relax `ExamAttempt.topicId` | Option B: new `CourseExamAttempt` (+ `CourseExamAttemptQuestion`) |
|---|---|---|
| Schema change | `topicId` NOT NULL dropped; new nullable `courseId` + FK to `Course`; CHECK "exactly one of topicId/courseId"; new index `(userId, courseId)` | None to existing tables. Two NEW tables (columns in UNIFIED_ARCHITECTURE_V2 section 2B) |
| Existing constraints touched | NOT NULL on `topicId` (removed). `ExamAttempt_topicId_fkey` and `(userId, topicId)` index stay | None |
| Statement type | `ALTER TABLE` on an existing table, needs an ACCESS EXCLUSIVE lock (brief; table has 0 rows) | `CREATE TABLE` only (no lock on existing tables) |
| Guard / proof | Empty-table guard inside the transaction (aborts if any row), proven on a restore; today count = 0 | Not needed: nothing existing is altered |
| Prisma / TypeScript impact | `topicId` becomes `string | null` everywhere; compiler flags every use (about 74 topic lines in `exam.service.ts`, 23 `devExam.service.ts`, 17 `examEligibility.service.ts`, 12 controllers) | None for old code. New code uses new models |
| API impact | Per-topic routes and attempt payloads (`topicId`, `topicName`) must tolerate a missing topic; one table now serves two meanings, so every query needs a scope filter | No change to existing routes. New routes `/course-exams/...` and `/final-exam-attempts/:id/*` read only the new tables |
| Migration behaviour | One additive-plus-alter migration; fails closed on a non-empty table | One additive migration; cannot fail because of existing data |
| Risk to current features | Low but non-zero (an existing table and existing code paths change) | None to existing features |
| Testing-separation fit (decision 5) | Awkward: official and course rows share one table | Natural: official table and testing tables are all separate, one store interface |
| Code cost | Lower table count, but scope branching in every query | Slightly more code (store interface), but required for decision 5 anyway |
| Rollback BEFORE any course attempt exists | Clean: drop CHECK, FK, column, index, `SET NOT NULL` | Clean: `DROP TABLE` the two new tables |
| Rollback AFTER the first course attempt exists | **Blocked** unless that data is exported or deleted (`SET NOT NULL` fails on NULL `topicId`) | Drop only the new tables; old table unaffected (course attempts are lost unless exported first) |
| Reversibility | Hard after go-live | Easy at any time |
| Data in old per-topic attempts | Stays, shares a table with course rows | Stays, untouched |
| Recommendation | Only if you want a single attempts table | **Recommended** |

What you decide: B (no relaxation, no change to any existing table) or A (relaxation, separately rehearsed). Either way nothing is applied without a further explicit approval.

## 6. Decision status
**DECIDED: Option B approved by the owner (architecture only).** `ExamAttempt` and all its constraints stay unchanged; Option A (sections 1-3) is kept only as the record of what was not chosen and is not to be applied. The course-level migrations are designed independently (UNIFIED_ARCHITECTURE_V2 section 2F). No migration was applied and no database was changed.
