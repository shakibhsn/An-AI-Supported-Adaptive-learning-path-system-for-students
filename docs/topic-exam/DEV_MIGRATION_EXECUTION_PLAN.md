# Dev migration - FINAL execution plan (NOT executed; awaiting the owner's explicit go)

Target: ONLY the real dev database `studyguard` on `localhost`. Owner decisions already taken: 23-question Graphs exam accepted for now; all worked solutions stay UNVERIFIED; OS/CA/DBMS solutions are a separate content task; `AssessmentTiming` stays unapplied; the Developer role is NOT part of this (separate step); no production change, no commit, no deployment, no scratch-database deletion.

## Facts that shape the plan (checked read-only)
- `prisma migrate status` on dev: "6 migrations found ... Database schema is up to date".
- The exam is considered "ready" by the app only when ALL SIX exam tables exist.
- **Fail-open default:** a topic with NO `TopicExamSettings` row counts as eligible, active and visible. So between "migration 1 applied" and "seed finished" a running app would show an exam card on every topic, including Hashing and the 8 inactive topics. Therefore the backend is STOPPED for the whole window and restarted only after the seed is verified.
- The seed is a single `createMany` (one INSERT statement = atomic): it either creates all 57 rows or none.
- Migration order is fixed by folder name (`20261107...` < `20261108...` < `20261109...`, all after the applied `20261106090000_material_language`), exactly the rehearsed order.

## Stop rule (applies to every step)
Run ONE step at a time and read its output before the next. On ANY unexpected result (non-zero exit, hash mismatch, extra/missing table, a changed row count or checksum in an existing table, a failed check, an open database connection I did not expect) STOP, change nothing further, report the exact output, and wait. No `--force`, no `migrate resolve`, no retry, no manual SQL without telling the owner first.

## Step 0 - pre-flight (read-only)
```
cd backend
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --preflight --label=pre-topic-exam-migration-final
npx prisma migrate status                                  # must say: 6 migrations, schema is up to date
```
Then: stop the backend I started (port 4000) and confirm the port is free; confirm with a read-only `SELECT count(*) FROM pg_stat_activity WHERE datname='studyguard'` that no other client (for example the "Copy" checkout, which shares this database) is connected. STOP if anything else is connected.

## Step 1 - fresh backup, verified (the ONLY thing that touches dev here is a read-only snapshot)
```
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm --label=pre-topic-exam-migration-final
```
- Destination: `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-topic-exam-migration-final__<UTC timestamp>.dump` plus `.sha256` and `.report.json`; the file is made read-only; an existing file is never overwritten.
- Verification built in: non-empty, listable by pg_restore, SHA-256 sidecar, restored into a NEW isolated database `minova_restore_check_<yyyymmdd>_<hhmmss>`, 18 tables / all rows / content checksums compared against a snapshot taken at the same instant.
- Required output: `RESULT: PASS`, `restoreMatchesSource: true`, `sourceChangedDuringRun: false`. Otherwise STOP. (The 06:43 backup stays as a second fallback.)

## Step 2 - put the three migrations in place, byte-checked
```
cp -r prisma/proposed/20261107090000_topic_exam   prisma/migrations/
cp -r prisma/proposed/20261108090000_dev_exam_tools prisma/migrations/
cp -r prisma/proposed/20261109090000_coding        prisma/migrations/
sha256sum prisma/migrations/20261107090000_topic_exam/migration.sql prisma/migrations/20261108090000_dev_exam_tools/migration.sql prisma/migrations/20261109090000_coding/migration.sql
```
Must equal: `5b66b379323e8d0651bf9618c8afeaa5964c4871673e342ac4b8cf22b9e51ab4`, `ecedf0369a76d84580574d25ef88f0ee57d58ba3b5fc8712a8002fe5d24fa201`, `dadcd1ad39bb48e12e80671a547544dbdcba3fc11156734602b889043c57ff85`. (Each folder also carries its own `rollback.sql`.)

## Step 3 - rehearse the EXACT command on a throwaway copy first (recommended; adds one scratch database, KEEP)
Restore the fresh dump into a new `minova_exam_migration_check_<ts>` and run the same `npx prisma migrate deploy` against it with `DATABASE_URL` pointed at the copy; then check: `migrate status` clean with 9 migrations, existing tables byte-identical, only the 5 `AssessmentTiming` statements left in Prisma's diff, seed dry-run and apply give 57/48. This closes the one gap in the earlier rehearsal (it applied the same SQL in explicit transactions, not via `migrate deploy`). STOP on any difference.

## Step 4 - apply to dev
```
npx prisma migrate deploy          # DATABASE_URL from .env = studyguard (its name is printed and checked first)
```
Applies exactly three migrations, in order: topic_exam, dev_exam_tools, coding.

## Step 5 - verify the migration (read-only)
- `npx prisma migrate status` -> 9 migrations, up to date; `_prisma_migrations` has 9 rows, the first 6 unchanged.
- All 19 pre-existing tables: row count + content checksum identical to the fresh backup's restore-check database; 10 new tables, all empty.
- `prisma migrate diff` from dev to `schema.prisma` -> only the 5 dormant `AssessmentTiming` statements.
STOP on any difference (go to the rollback plan).

## Step 6 - seed (still with the backend stopped)
```
npx tsx scripts/seedTopicExamSettings.ts                                        # dry run: must show 48 eligible / 9 not, exit 0, writes nothing
npx tsx scripts/seedTopicExamSettings.ts --approved-for-db=studyguard --apply   # creates 57 rows, create-only
```
Verify: 57 rows; 48 eligible+active+visible; Hashing not eligible but visible; 8 inactive hidden; a repeat run creates nothing.

## Step 7 - verify, then restart
Read-only check of all 57 topic exam-state endpoints against the running app (signed token of an existing user, GET only): 48 cards, 9 none, existing `/api/courses` and the Easy/Medium/Hard hub unchanged, developer API 404, no answer key or developer flag leaked. Re-run the 19-table comparison. Only then restart the backend (and the frontend).

## Rollback plan
- Before the seed finishes or if anything fails: keep the backend STOPPED. Run the three `rollback.sql` files in the order coding, dev_exam_tools, topic_exam (each only `DROP TABLE IF EXISTS` of its own new tables); delete the three folders from `prisma/migrations`; delete the three rows from `_prisma_migrations`; verify the 19 tables against the fresh backup. Rehearsed: the database came back byte-identical to the backup.
- After the app is live (soft, lossless): `UPDATE "TopicExamSettings" SET "examEligible" = false` hides every exam card and keeps all data.
- Full rollback after students have used the exam is lossy (attempts/results are dropped) - restore decisions would then be made with the owner.
- Last resort: restore the verified dump into a NEW database and compare; never overwrite dev in place.

## Not part of this
Developer role (`dev@bscse.uiu.ac.bd`), commit, deployment, production, deleting any scratch database, authoring questions/solutions, `AssessmentTiming`.

---
## EXECUTED 2026-11-06 (owner said "go") - result: SUCCESS, no stop condition triggered
- Step 0: preflight OK; `migrate status` up to date (6); backend stopped (port 4000 free); 0 other connections to `studyguard`.
- Step 1: fresh backup `studyguard__pre-topic-exam-migration-final__2026-11-06T15-28-38-294Z.dump` (562,959 bytes, SHA-256 `db5665d113822ccae912d3f6e8272032717244956fa42b89c945c041d2d19212`), RESULT: PASS, restore check `minova_restore_check_20261106_152838` identical (18 tables, 4,097 rows). Dev had gained 1 AssessmentAttempt and 1 LearningActivity row since the 12:43 backup (normal app use); the fresh backup contains them.
- Step 2: three folders copied into `prisma/migrations`; all three SHA-256 matched.
- Step 3: exact `prisma migrate deploy` rehearsed on `minova_exam_migration_check_20261106_212942` (restore of the fresh dump): 12/12 checks.
- Step 4: `prisma migrate deploy` on `studyguard` applied exactly topic_exam, dev_exam_tools, coding, in that order, no errors.
- Step 5: 18 existing data tables byte-identical to the fresh backup (4,097 rows); 10 new tables; `_prisma_migrations` 6 -> 9 (first 6 unchanged, 3 new finished, none rolled back); Prisma diff = only the 5 dormant AssessmentTiming statements; `migrate status` up to date.
- Step 6: seed dry run 48 eligible / 9 not / 57 to create; applied; 57 rows (48 eligible, Hashing not eligible but visible, 8 hidden); repeat creates 0; every other new table still empty.
- Step 7: backend restarted; all 57 exam-state endpoints 200 and matching the manifest (48 cards, 9 none; for the sampled user all 48 locked); existing endpoints unchanged; developer API 404; no answer keys; no exam attempts created.
- Not done (by decision): Developer role, commit, deployment, production, scratch deletion.
