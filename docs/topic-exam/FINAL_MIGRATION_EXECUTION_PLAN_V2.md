# Final migration execution plan for `studyguard` (PREPARED - NOT APPROVED, NOT RUN)

Evidence: `REHEARSAL_REPORT_V2.md` (M4a -> M4b -> M5 applied to `minova_restore_check_20261107_124256`, a restored copy of `studyguard`: 17 tables / 245 columns / 29 FKs / 52 CHECKs / 31 indexes / 11 triggers / 8 functions as designed, all 29 existing tables identical after each step, history unchanged, drift only the 5 known dormant `AssessmentTiming` statements, 12/12 behaviour checks, full regression 51/51).

## 0. What this changes
Adds 17 new tables, 11 triggers, 8 functions to `studyguard`. Changes no existing table, row, constraint or index. Adds no rows. The app behaves exactly as today until `COURSE_EXAM_V2_ENABLED=true`.

## 1. Preconditions (all must hold; the script re-checks the technical ones)
1. Your explicit approval to apply on `studyguard` (this document is the proposal).
2. A NEW verified backup made within 2 hours of the apply: `npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm --label=pre-v2-apply` (needs your approval as a backup beyond the earlier rehearsal; it also creates one new restore-check database).
3. Quiet period: stop the dev API and any test suites (no other client on `studyguard`); announce a short window.
4. The six SQL files still match the safety-pack hashes (`sha256sum` in `MIGRATION_SAFETY_PACK_V2.md` section 2).
5. `prisma migrate status` = 9 migrations, up to date.

## 2. Dry run (safe, read-only; can be done any time)
`cd backend && node scripts/applyV2ToStudyguard.cjs --backup="<dump path>"`
Runs the guards, baseline snapshot (counts + checksums of every table) and pre-checks, then stops: "DRY RUN ... nothing was changed". (Verified today against the 12:42 backup: pre-checks passed; `--apply` without approval flag is refused; without a valid dump is refused.)

## 3. Apply (after approval)
`node scripts/applyV2ToStudyguard.cjs --backup="<dump path>" --apply --approved-for-db=studyguard`
For each of M4a, M4b, M5 in order: `BEGIN; <unchanged migration.sql>; COMMIT;` via `prisma db execute` (credentials only in the child process environment), then verify: every existing table identical (row counts + md5 of all rows), column/constraint fingerprint of existing tables identical, `_prisma_migrations` identical, the migration's tables exist and are empty, cumulative functions/triggers = 2/4, 5/8, 8/11. Any surprise => STOP (no automatic rollback; the failed migration's own transaction has already rolled back).
Final output must read: `new tables present: 17/17; functions 8; triggers 11; _prisma_migrations rows 9 (unchanged: true)` and a drift check showing only the 5 `AssessmentTiming` statements.

## 4. Post-apply checks (read-only)
`node scripts/inventoryDbReadOnly.cjs studyguard` -> newTables 17, columns 245, PK 17, FK 29, CHECK 52, indexes 31, triggers 11, functions 8, newTableRows 0, users 156, userRoles 0. Then `npx prisma migrate status` (see section 5), and start the API with the flag still OFF: login, Assessments, an Easy/Medium/Hard attempt and the per-topic exam must behave as before.

## 5. Registering the migrations (separate small step after section 4 is green)
The folders live in `prisma/proposed/v2/migrations/` so that nothing applies them by accident. To register without re-running SQL: copy the three folders (migration.sql only, not rollback.sql) into `prisma/migrations/` (same names), then `npx prisma migrate resolve --applied <name>` for each, in order. This inserts the history rows (checksum of the file). Verify `migrate status` = 12 migrations, up to date. Also update `prisma/schema.prisma` from `proposed/v2/models.v2.prisma` only when the app code is switched to Prisma models for these tables (the v2 services use plain SQL and do not need it, so this can wait).

## 6. Rollback (reverse order; only objects these migrations created)
Run `rollback.sql` of M5, then M4b, then M4a with the same `BEGIN; ...; COMMIT;` wrapper and `prisma db execute`. Proven on `minova_test` (existing tables identical afterwards). **Warning:** rollback deletes all v2 data (questions, grants, attempts, audit). After the pilot starts, export first. If registration (section 5) was done, remove the three history rows with `prisma migrate resolve --rolled-back <name>` (or per Prisma guidance) after the SQL rollback. Not yet proven on a real-data copy (see approvals below).

## 7. Failure handling
| Situation | Action |
|---|---|
| Guard refuses | read the message; nothing changed |
| A migration statement fails | its transaction rolled back; stop; report the error; do not edit the SQL |
| Existing-table mismatch after a step | stop; run that migration's rollback.sql; compare to the backup; report |
| Post-check mismatch | stop; do not enable the flag; investigate before anything else |
| Restore from backup is the last resort | only with separate approval |

## 8. Approvals needed (each exact)
| # | Action | Exact impact |
|---|---|---|
| A | Fresh backup of `studyguard` (`pre-v2-apply`) | writes one dump (+sidecars) and creates one new `minova_restore_check_*` database; `studyguard` only read |
| B | OPTIONAL: rollback + re-apply rehearsal on `minova_restore_check_20261107_124256` | drops and recreates the 17 new objects in that copy only; proves rollback on real-shaped data |
| C | Apply M4a, M4b, M5 to `studyguard` | section 0 |
| D | Register the migrations (section 5) | inserts 3 rows into `_prisma_migrations`; copies 3 folders into the repo |
Recommended order: A -> (B) -> C -> post-checks -> D.
