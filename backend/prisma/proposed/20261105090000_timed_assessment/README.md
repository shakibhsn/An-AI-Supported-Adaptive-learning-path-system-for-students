# Timed assessment - PROPOSED migration (NOT applied anywhere except rehearsal on minova_test)

Adds one table, `AssessmentTiming` (1:1 optional with `AssessmentAttempt`). No existing table, column, index or row changes.
Why a side table: the regenerated Prisma client keeps working against a database that has not been migrated yet
(old queries never reference the new table), and the feature stays dark behind `TIMED_ASSESSMENT_ENABLED` (default off).

Order for dev/production (needs separate approval): backup -> `prisma migrate deploy` -> deploy code -> set TIMED_ASSESSMENT_ENABLED=true.
Rollback: `rollback.sql` (drops the table only). Rehearsal: `npm run test:migration:timed`.
