# Timed assessment - PROPOSED migration (NOT applied anywhere except rehearsal on minova_test)

Adds one table, `AssessmentTiming` (1:1 optional with `AssessmentAttempt`), 21 columns. No existing table, column, index or row changes.

Columns beyond the timer/autosave state: `tabSwitchCount`, `warningState` (NONE | PENDING | ACCEPTED | DECLINED), `warningShownAt`, `warningAnsweredAt`
(the persisted tab-switch policy state, so a refresh or reconnect can never reset the warning or the switch count).

Why a side table: the regenerated Prisma client keeps working against a database that has not been migrated yet
(old queries never reference the new table), and the feature stays dark behind `TIMED_ASSESSMENT_ENABLED` (default off).
If the flag is on but the table is missing, new exams are refused with a clear log message (never started untimed).

This file was amended in place (the four tab-switch columns were added to the same CREATE TABLE) because the migration had
never been applied to dev or production; a second migration would only have added an ALTER on a table that did not exist yet.

Order for dev/production (needs separate approval): backup -> `prisma migrate deploy` -> deploy code -> set TIMED_ASSESSMENT_ENABLED=true.
Rollback: `rollback.sql` (drops the table only). Rehearsal: `npm run test:migration:timed`.
