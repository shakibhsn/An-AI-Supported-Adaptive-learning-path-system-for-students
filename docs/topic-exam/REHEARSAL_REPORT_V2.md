# Restore-based migration rehearsal report (2026-11-07)

Approved scope: backup of `studyguard` -> restore into a NEW check database -> apply M4a, M4b, M5 there -> integrity checks, suites, report. Nothing was applied, registered or changed on `studyguard`. No rollback, no Developer role, no import/verify/publish, no commit.

## Result: PASS

## 1. Preconditions
- Backup preflight: PASS (target `studyguard` on localhost, tools found, env unambiguous, nothing touched).
- `prisma migrate status` on studyguard: 9 migrations, schema up to date.
- SHA-256 of all six v2 SQL files equals the safety pack.

## 2. Backup and restore
- Command: `backupAndVerifyDev.ts --source=studyguard --confirm --label=pre-v2-rehearsal` -> RESULT: PASS.
- Dump: `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-v2-rehearsal__2026-11-07T12-42-56-489Z.dump` (587,983 bytes, 29 table-data entries, read-only file with `.sha256` and `.report.json` beside it). SHA-256 `a1662759d2269cc798872c1a831c360e9e06d611d9323742bf06137cc43c8afc`.
- Restore integrity (built-in): restored into new database **`minova_restore_check_20261107_124256`**; 28 tables / 4,156 rows compared; columns, indexes, constraints, migration history and content checksums identical; `sourceChangedDuringRun: false`, `writesToSourceByThisScript: false`.

## 3. Migrations on the check database (`scripts/rehearseV2OnRestoreCheck.cjs`)
Guards: target name pattern + age, not studyguard/minova_test, connected name equal, no rollback option, history must be 9 rows, none of the 17 tables/helper functions pre-existing, parents present. Baseline: 29 tables, 4,165 rows, 9 history rows, 0 pre-existing functions/triggers.
| Order | Migration | Result | After it |
|---|---|---|---|
| 1 | 20261110090000_question_bank | OK | +5 tables (empty), +2 functions, +4 triggers; all 29 existing tables identical (counts and checksums) |
| 2 | 20261111090000_course_exam | OK | +7 tables (empty); totals: functions 5, triggers 8; existing tables identical |
| 3 | 20261112090000_testing | OK | +5 tables (empty); totals functions 8, triggers 11; existing tables identical |
Each migration ran in its own transaction (`BEGIN; unchanged SQL; COMMIT;` via `prisma db execute`), with a stop on the first unexpected result. None was needed.

## 4. Migration history before / after
Before: 9 rows (`20260910053050_init` ... `20261109090000_coding`). After each migration and at the end: the same 9 rows (v2 folders are deliberately not registered). Studyguard: unchanged, same 9.

## 5. Integrity checks (read-only inventory, `scripts/inventoryDbReadOnly.cjs`)
| Item | Expected (safety pack) | Check database |
|---|---|---|
| New tables | 17 | 17 (all empty) |
| Columns | 64+100+81 = 245 | 245 |
| Primary keys | 17 | 17 |
| Foreign keys | 7+13+9 = 29 | 29 |
| CHECK constraints | 18+21+13 = 52 | 52 |
| Non-PK indexes | 10+14+7 = 31 | 31 |
| Triggers | 4+4+3 = 11 | 11 |
| Functions | 2+3+3 = 8 | 8 |
| Users / role rows | 156 / 0 | 156 / 0 |
- Existing 29 tables: identical row counts and content checksums before vs after each migration.
- Prisma drift check vs `schema.v2.prisma`: the only difference is the 5 known dormant `AssessmentTiming` statements (CREATE TABLE, 3 indexes, 1 FK) already documented; nothing else. So the SQL and the proposal agree on a copy of real data.
- Behaviour smoke test on the copy (`tests/v2/prismaAdapter.rehearsal.ts`, one transaction deliberately rolled back): 12/12 passed; new tables still 0 rows afterwards.

## 6. Test and regression suites
Suites that truncate data (`minova_test` only) were NOT pointed at the copy. Full regression on `minova_test`: **51 of 51 suite runs passed, 0 failures** (typecheck; 16 unit; 9 DB; 9 old Chromium; v2 in-memory 49/27/16/43/38/60/27/47/51/27; adapter 12; HTTP 149; course-exam UI 146; accessibility 129; resilience 36; migrations 90/90; deliberate defects 21/21 caught).

## 7. Original `studyguard`
Unchanged: `prisma migrate status` = 9 migrations, up to date; 29 tables, 0 of the 17 new tables, 0 new functions/triggers, 9 history rows, 156 users, 0 role rows. Only SELECTs and one pg_dump snapshot were run against it.

## 8. Files created
Dump + sidecars (db-backups), database `minova_restore_check_20261107_124256` (kept, not dropped), `backend/scripts/rehearseV2OnRestoreCheck.cjs`, `backend/scripts/inventoryDbReadOnly.cjs`, `backend/tests/v2/prismaAdapter.rehearsal.ts`, `backend/tests/v2/rehearsalEnv.ts`, `backend/scripts/proposeCourseExamTopics.cjs`, this report. A raw backup log is at `E:/trimester 12/fydp 2/backup_run.log` (no credentials).

## 9. Remaining blockers
Separate approvals still required: applying/registering the migrations on `studyguard`, Developer account, environment/flag, topic lists, question content, Groq limits. Not proven by this rehearsal: rollback on a real-data copy (proved earlier on `minova_test` only), application behaviour under load, real Groq.
