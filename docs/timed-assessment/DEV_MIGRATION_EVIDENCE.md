# Timed assessment - evidence for the dev-migration decision (NOTHING APPLIED TO DEV OR PRODUCTION)

Status: dev DB `studyguard` untouched (no `AssessmentTiming` table, 5 migrations). `TIMED_ASSESSMENT_ENABLED` is off everywhere.
This document supersedes the earlier version: the proposed migration was AMENDED (4 tab-switch columns) before it was ever applied.

## 1. Where the migration exists
| Database | `AssessmentTiming` table | Timed migration recorded |
|---|---|---|
| `studyguard` (dev) | no | no |
| `minova_restore_check` (copy of the earlier dev backup) | no | no |
| `minova_test` | yes (rehearsal only; synthetic rows) | yes |
It is not inside `prisma/migrations`, so `prisma migrate deploy` cannot apply it. There is no CI/deploy configuration in the repo.

## 2. Exact SQL (amended)
`backend/prisma/proposed/20261105090000_timed_assessment/migration.sql`: 5 statements, all on the new table (CREATE TABLE with 21 columns, 3 indexes, 1 foreign key to `AssessmentAttempt` ON DELETE/UPDATE CASCADE). Identical to what `prisma migrate diff` produces from a database at the repo migration state. New columns versus the first version: `tabSwitchCount INT NOT NULL DEFAULT 0`, `warningState TEXT NOT NULL DEFAULT 'NONE'`, `warningShownAt TIMESTAMP NULL`, `warningAnsweredAt TIMESTAMP NULL`.

## 3. Rollback
`rollback.sql`: `DROP TABLE IF EXISTS "AssessmentTiming";`. Tested: table removed, existing records identical, schema after rollback equals the schema before, re-apply clean. Set the flag false before rolling back. Cost: timing/autosave/tab-switch data of in-flight attempts is lost; attempts remain.

## 4. Rehearsal and schema comparison (minova_test)
`npm run test:migration:timed` - 24/24: SQL equals the diff; only the new table is created; pre-existing records byte-identical; defaults (including `tabSwitchCount` 0 and `warningState` NONE), unique index, cascade FK; no drift; second deploy is a no-op; rollback and re-apply; the new Prisma client works against the NOT-yet-migrated database; pg_dump rehearsal.
Schema comparison (pg_dump --schema-only, normalised): dev == minova_test at repo state (0 differences); the amended migration adds only the `AssessmentTiming` table, its primary key, 3 indexes and 1 foreign key, and removes/changes 0 lines of the existing schema.

## 5. Regression results (all on minova_test)
| Suite | Result |
|---|---|
| tsc | clean |
| unit (core 20, aiCompare 38, reliability 36, pools 11, timing rules 56, syllabus validator 9) | all pass |
| existing integration, flag OFF | 68/68 |
| timed backend integration (flag ON, fake clock) | 142/142 |
| timed browser tests (real Chromium, fake clock; includes feature-OFF flow and reload-is-not-a-tab-switch) | 94/94 |
| existing frontend safety | 12/12 |
| real browser + real backend + real time (temporary script, not kept) | 26/26 |

## 6. Flag-disabled behaviour
With the flag off the code never touches `AssessmentTiming`: the whole existing integration suite passes on a database that has no such table (the dev situation), and the browser tests confirm the old UI (no dialog, no timer, no autosave, hiding the tab does nothing). Flag on with the table missing: new exams are refused (503 TIMER_UNAVAILABLE, student-friendly message), existing attempts are untouched.

## 7. Proposed dev sequence (needs your separate approval)
1. Fresh backup + restore check (the earlier backup predates later dev attempts). 2. Copy the migration into `prisma/migrations` and `prisma migrate deploy` (flag still off). 3. Deploy code, verify the existing assessment flow. 4. Only then set `TIMED_ASSESSMENT_ENABLED=true`, watch the logs. Rollback: flag false, then `rollback.sql`.

## Known limits
Page Visibility detects hidden tabs/minimised or locked windows only (not a second monitor, split screen or another device); a reload or navigation is deliberately not counted as a tab switch; real tab hiding cannot be produced in headless browsers, so automated tests simulate it and a manual check with a real second tab is still needed; the second leave is submitted about 0.3-1 s after it happens; any hide (call, screen lock, accidental alt-tab) counts; the sweeper is single-instance (request-time checks keep expiry correct).
