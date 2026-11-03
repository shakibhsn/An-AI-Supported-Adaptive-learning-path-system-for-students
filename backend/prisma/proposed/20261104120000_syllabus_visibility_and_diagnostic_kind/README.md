# Proposed migration: syllabus visibility, ordering and supplementary-diagnostic kind

**Status: PROPOSED. Not in `prisma/migrations/`, not applied to the dev/production database.**
It lives here so that `prisma migrate deploy` can never pick it up by accident. Rehearsed only on `minova_test` (`npm run test:migration`). When approved, moving it into `prisma/migrations/` and updating `schema.prisma` is a mechanical step (the rehearsal script builds that exact layout).

## The six changes (exactly what `prisma migrate diff` produces for the schema change)

| # | Change | Type / default | Why it exists | What happens to existing rows |
|---|---|---|---|---|
| 1 | `Topic.syllabusTier` | `TEXT NOT NULL DEFAULT 'CORE'` | Records whether a topic is `CORE` (named in the weekly outline), `OPTIONAL` (UGC text only), `EXTENSION` (project content not in the PDF) or `UNVERIFIED`. Drives path/average rules and the Hashing "visible extension" decision. | Every topic becomes `CORE` (today's behaviour). Tiers are assigned later by a separate, reviewed data step. |
| 2 | `Topic.isActive` | `BOOLEAN NOT NULL DEFAULT true` | `false` hides a topic from the normal student learning view. Never deletes anything: mastery, attempts, paths and history stay and the topic can be re-enabled. | Every topic stays visible. |
| 3 | `Topic.sortOrder` | `INTEGER NULL` (no default) | Official weekly sequence, **display only** (the adaptive engine's ordering is not changed). | `NULL` = "no explicit order", i.e. today's behaviour. |
| 4 | `Topic.unit` | `TEXT NULL` (no default) | The outline's own wording for the topic, e.g. `Weeks 9-11`. Label only. | `NULL`. |
| 5 | `DiagnosticAttempt.kind` | `TEXT NOT NULL DEFAULT 'FULL'` | Separates the new-topics-only **supplementary** diagnostic (`SUPPLEMENTARY`) from the normal one so its results are stored apart and cannot be confused with, or overwrite, existing mastery. | Every past attempt is `FULL`. |
| 6 | Index `Topic(courseId, isActive, sortOrder)` | composite b-tree | Student topic lists will filter by course and visibility and sort by `sortOrder`. | Additive; the existing `Topic(courseId)` index is kept. |

Values are validated in the application, not by database constraints, to keep the migration trivially reversible and future-proof (tiers can be extended without another migration).

## Safety properties
- **Additive only:** no column is dropped, renamed, retyped or rewritten; no foreign key changes; no data is rewritten.
- **Cheap:** PostgreSQL 11+ adds a column with a constant default as a metadata change (no table rewrite); the index is built on a small table.
- **Backward compatible:** the *current* Prisma client keeps working against the migrated database (verified in the rehearsal), so the database can be migrated before any code that uses the columns is deployed.
- **Reversible:** `rollback.sql` removes exactly these objects (it discards values written to the new columns after the migration).

## Operator checklist (production, only after separate approval)
1. `pg_dump -Fc` the database; restore-test the dump into a scratch database.
2. Record before-counts of `TopicMastery`, `AssessmentAttempt`, `LearningPath`, `LearningPathItem`, `PracticeQuestionAttempt`, `DiagnosticAttempt`.
3. Apply `migration.sql` (or `prisma migrate deploy` after moving the folder).
4. Re-count; confirm identical; confirm `isActive` is true and `syllabusTier` is `CORE` for every topic.
5. Only then deploy code that reads the new columns, and only then assign tiers/orders.
