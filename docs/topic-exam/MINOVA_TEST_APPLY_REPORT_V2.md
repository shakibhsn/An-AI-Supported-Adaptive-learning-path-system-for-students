# M4a / M4b / M5 applied to `minova_test` - report (owner approval: item 1, `minova_test` only)
Date: 2026-11-06. Method: `backend/scripts/applyV2ToTestDb.cjs` (guarded: aborts unless `.env.test` names `minova_test` and differs from the dev database; one migration per transaction through `prisma db execute`; credentials never printed). `studyguard`, production, roles, content, Git and deployment were not touched.

## What was done
| Step | Result |
|---|---|
| Pre-checks | database `minova_test` on localhost:5432; 0 other connections; 30 tables, 105 rows; `_prisma_migrations` 6 rows; none of the 17 new tables and none of the 8 helper functions existed |
| Apply `20261110090000_question_bank` | 5 tables created and empty; 2 functions, 4 triggers; existing tables identical |
| Apply `20261111090000_course_exam` | 7 tables, empty; 5 functions, 8 triggers cumulative; existing identical |
| Apply `20261112090000_testing` | 5 tables, empty; 8 functions, 11 triggers cumulative; existing identical |
| "Identical" means | for all 30 pre-existing tables: row count and content checksum equal to the pre-check baseline, columns/constraints fingerprint equal, `_prisma_migrations` unchanged (6 rows). The script would have stopped otherwise |
| Prisma drift check (read-only) | `prisma migrate diff` from the real database to `schema.v2.prisma`: first run showed ONE difference (the hand-written foreign key `EQV_exception_fkey` was not declared in the Prisma schema). Fixed in the schema proposal by declaring it as a named relation (`map: "EQV_exception_fkey"`); the migration files are byte-identical to what was applied (SHA-256 compared). Second run: "-- This is an empty migration." |
| Real-server smoke test | `tests/v2/prismaAdapter.minovaTest.ts` ran the question bank, a course exam self-test attempt with grading by the worker (`FOR UPDATE SKIP LOCKED`) and a testing session through the real Prisma adapter inside one transaction that was deliberately rolled back: 12 checks passed and the 17 tables are still empty afterwards |
| Final state | 47 tables (30 + 17), all 17 new tables 0 rows, `_prisma_migrations` 6 rows |

## Problems found and how they were resolved
1. **Existing suites broke on the new append-only table.** Eleven existing test files reset `minova_test` by truncating every table; the audit trail (`AuditLog`) correctly refuses TRUNCATE (that is the protection working). Fix: those 11 test files (`tests/*.test.ts`, all guarded to `minova_test`) now exclude `AuditLog` from the reset (`tablename NOT IN ('_prisma_migrations', 'AuditLog')`). No product code or trigger was changed. Result: every suite is back to its baseline.
2. **Prisma schema drift** (one foreign key) - see above; fixed in the proposal, not in the applied SQL.
3. **A flaky test of mine** (a "sanity" check that picked a random version, sometimes already in the attempt) made `courseExam.db.test.ts` fail 2 of 6 runs; it was a test bug (the unique constraint was right). Made deterministic: 8 of 8 runs pass.

## Verification after the change (executed)
| Suite | Result |
|---|---|
| Existing DB suites on `minova_test`: exam 115, dev-exam 88, coding 55, unlock 20, integration 68, review 66, untimed 17, practice 33 | all pass (identical to the pre-migration baseline) |
| v2 suites (in-memory): 49 + 27 + 43 + 38 + 59 + 43 | 259 pass |
| v2 through Prisma on `minova_test` (rolled back) | 12 pass |
| Typecheck | clean |
| Chromium UI/e2e suites | not run this round |

## Rollback (not needed; available)
`node scripts/applyV2ToTestDb.cjs --rollback` runs the three `rollback.sql` in reverse with the same guards and checks that the existing 30 tables are identical afterwards. Anything stored in the 17 tables is lost by a rollback (they are empty now).

## Notes for the next gates
- `minova_test` migration history (6 rows) still does not match the repo's `prisma/migrations` folders; the v2 migrations are applied but not registered in `_prisma_migrations`. Registering them (or moving the folders into `prisma/migrations`) is part of a later, separately approved step.
- The restore-based rehearsal on a copy of dev (RESTORE_REHEARSAL_PLAN_V2.md) is still required before anything touches `studyguard`.

## Addendum (later round): one intentional divergence between the proposal files and `minova_test`
While porting the tab-switch rules I found that the **original M4b** `CEA_warning_chk` allowed warning states `NONE/SHOWN/CONFIRMED/DISMISSED`, whereas the per-topic exam (and now the course exam) uses `NONE/PENDING/ACCEPTED/DECLINED`. The proposal files (`hardening_m4b.sql`, hence `20261111090000_course_exam/migration.sql`) are **corrected**; `minova_test` still has the original constraint because no further database change was authorised. Consequences and handling:
- Fresh applies (rehearsal copy, later environments) use the corrected file and need nothing else.
- `minova_test`: the course-exam tab events that set PENDING/ACCEPTED/DECLINED would be rejected by the old constraint until the one-statement correction `prisma/proposed/v2/corrections/001_course_attempt_warning_states.sql` is applied (changes one constraint on one new table, no data; pre-check and undo included). **Not applied; awaiting your approval.** All other tests on `minova_test` are unaffected, and the tab rules are fully tested in the in-memory database built from the corrected files (27 checks) and in the browser with the server replies scripted.
- The M4b `migration.sql` SHA-256 therefore differs from the one recorded in section 2 of the original pack; `MIGRATION_SAFETY_PACK_V2.md` was regenerated from the corrected files.

### Correction APPLIED to `minova_test` (owner approved)
Run with `backend/scripts/applyV2Correction.cjs` (guarded: aborts unless `.env.test` names `minova_test` and differs from the dev database). Pre-check: constraint in its original state, stored warning states `["NONE"]`. Statement: `corrections/001_course_attempt_warning_states.sql` (one transaction). Post-check: **only `CEA_warning_chk` changed** (now `NONE/PENDING/ACCEPTED/DECLINED`); all 47 tables have identical row counts and content checksums; every other constraint and index is identical. Prisma drift check against the real database: "-- This is an empty migration." (the proposal and the database now agree exactly). Real-database tab-switch tests now pass (HTTP: 91 checks; browser against the real server: 97 checks). Undo (not needed) is documented in the correction file. `studyguard` and production were not touched.
