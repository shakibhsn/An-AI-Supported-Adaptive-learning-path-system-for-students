# Restore-based migration rehearsal plan v2 (PLAN ONLY; nothing in it has been run)
Purpose: prove M4a/M4b/M5 on a copy of the REAL development data, with the exact apply method, before any approval to touch a real database. Per your instruction I have **not** run backup scripts, restored anything, created a database, or touched an existing scratch database. Every step below needs your explicit approval (see section 9).

## 1. Principles
- The source `studyguard` is only ever read (one read-only snapshot). Nothing is applied to it in this plan.
- The rehearsal runs on a **brand-new** database created by the restore; no existing scratch database (including `minova_exam_migration_check_*`, `minova_restore_check_*`) is reused or modified, and nothing is deleted. The new database is kept afterwards (listed in `SCRATCH_DATABASE_INVENTORY.md`).
- Stop rule: on any unexpected result stop, change nothing further, report the exact output, wait. No `--force`, no retry loop, no manual SQL without telling you.
- No credentials in files, logs or documents; the backup tooling already prints only host/port/database names.

## 2. Preconditions (read-only checks)
1. `cd backend && npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --preflight --label=pre-v2-rehearsal` -> must report PASS. (Dry check of tools, free space, source name.)
2. `npx prisma migrate status` against dev -> "9 migrations, up to date" (unchanged).
3. Read-only `SELECT count(*) FROM pg_stat_activity WHERE datname='studyguard'`: note other clients (the "Copy" checkout shares this database; a snapshot is safe with them connected, the check is for the record).
4. Section 3 of `MIGRATION_SAFETY_PACK_V2.md` hashes still match the files (`sha256sum` of the six SQL files).

## 3. Step A - fresh verified backup (existing tooling)
`npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm --label=pre-v2-rehearsal`
- Writes `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-v2-rehearsal__<UTC>.dump` + `.sha256` + `.report.json`, read-only, never overwrites.
- Built-in verification restores the dump into a new database `minova_restore_check_<yyyymmdd>_<hhmmss>` and compares all tables, rows and checksums against the snapshot taken at the same instant. Required output: `RESULT: PASS`, `restoreMatchesSource: true`, `sourceChangedDuringRun: false`.
- **That restore-check database is the rehearsal database** (newly created by this run; nothing existing is reused). I record its exact name from the report and use only that name below.

## 4. Step B - rehearsal on the restored copy (`REHEARSAL_DB` = the new restore-check database)
Guards in the rehearsal script (to be written when approved; same safety pattern as `testCodingMigration.ts`): the target name must start with `minova_restore_check_`, must differ from `studyguard` and `minova_test`, and must have been created in the last 24 hours; otherwise abort before any statement.
1. **Baseline**: for the 28 + dev tables record per-table row counts and content checksums (`scripts/lib/backupDeps.ts` already does this) plus the migration history (9 rows).
2. **Pre-checks**: the section 4 queries of the safety pack (0 of the 17 new tables exist; parents present).
3. **Apply M4a, then M4b, then M5** with the exact method of the safety pack (wrapper `BEGIN; <migration.sql unchanged>; COMMIT;` via `prisma db execute`, `DATABASE_URL` set for that child process only). After each: post-checks and a baseline comparison.
4. **Compare**: all pre-existing tables byte-identical to the baseline (counts + checksums); 17 new tables empty; object counts equal the safety-pack inventory; `_prisma_migrations` unchanged (v2 folders are not registered).
5. **Prisma drift check**: `prisma migrate diff --from-url <REHEARSAL_DB> --to-schema-datamodel prisma/proposed/v2/schema.v2.prisma --script` -> must show **no differences** apart from the 5 known dormant `AssessmentTiming` statements (proves the SQL and `schema.v2.prisma` agree on the real server).
6. **Behaviour smoke test on real-shaped data**: insert one fixture course/topic/user set with a unique code (`V2REHEARSAL`), run the 10 most important database-level guards from `IN_MEMORY_VERIFICATION.md` (publish guard, immutability, one open attempt, unverified question blocked from an official attempt, append-only audit), then delete only those fixture rows by their ids. (Fixture rows live in a throwaway copy.)
7. **Rollback**: run the three `rollback.sql` in reverse order with the same wrapper; verify the 17 tables and all functions/triggers are gone and the baseline comparison is identical again.
8. **Re-apply** M4a, M4b, M5 once more (this is the state the owner would approve for `minova_test`), repeat checks 4-5, then leave the database as it is for inspection.
9. **Report**: a dated `REHEARSAL_REPORT_V2.md` with every command's name, exit code and result, the counts, the checksums and the three required confirmations (existing data unchanged, rollback leaves only the original, drift check clean).

## 5. What a pass proves, and what it does not
Proves: the SQL applies cleanly to PostgreSQL 17 on a copy of the real dev schema and data; existing data is unchanged; rollback and re-apply work; `schema.v2.prisma` matches the real result.
Does not prove: application behaviour under load, the Groq provider, or the restricted-role grants (separate approvals).

## 6. Failure handling
| Situation | Action |
|---|---|
| Backup `RESULT` is not PASS | stop; report the output; nothing else runs |
| A migration statement fails | the wrapper transaction rolls that migration back; stop and report; do not edit the SQL on the fly |
| Baseline mismatch after a migration | stop; run that migration's rollback in the rehearsal DB only; report the differing table |
| Drift check shows differences | stop; fix the proposal files (never the database), regenerate the pack, ask for a new approval |
| Rehearsal DB name check fails | abort before any statement |

## 7. Cleanup / retention
No deletion. The backup dump and the rehearsal database are kept and added to the scratch inventory; their deletion needs your later approval by exact full name.

## 8. Order of the three approval gates after a clean rehearsal
1. Rehearsal passes (this plan). 2. Apply to `minova_test` by the same method. 3. Only after content readiness and your separate decision, anything on `studyguard`.

## 9. Approvals required to start (separate, explicit)
(a) running the backup script on `studyguard` (creates the dump and one new restore-check database); (b) running the rehearsal on that new database. Not requested by this document.
