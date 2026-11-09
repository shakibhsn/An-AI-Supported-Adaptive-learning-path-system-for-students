# Full Topic Exam - dev migration: plan and verification report

Status: **PREPARED, NOT APPLIED.** Nothing in this report has been run against the dev database `studyguard` except read-only
queries and a read-only `pg_dump`. Production is never touched. Applying anything to dev needs the owner's separate explicit approval.

## 1. The exact SQL

`backend/prisma/proposed/20261107090000_topic_exam/migration.sql` (19 statements; also reproduced in the chat report).
It is **not** inside `prisma/migrations`, so `prisma migrate deploy` cannot apply it by accident.

## 2. Every schema change and its purpose

| Object | Kind | Purpose |
|---|---|---|
| `UserRole` | new table | Database-backed account role (`STUDENT` default, `DEVELOPER`, `ADMIN`). Needed by the Phase 5 developer tools; no row means STUDENT. Cascade-deleted with its user. |
| `TopicExamSettings` | new table | Per-topic exam eligibility (`examEligible`, `isActive`, `studentVisible`). Admin-editable. Cascade-deleted with its topic. |
| `ExamConfig` | new table | Per-topic exam rules (duration, pass %, question mix, attempts, cooldown, review mode, messages). No row means the code defaults. |
| `ExamAttempt` | new table | One attempt: frozen question snapshot (with answer keys, server-only), autosaved answers, server deadline, tab-switch state, result, `isDevTest` flag. `ON DELETE RESTRICT` to user and topic so history cannot be deleted by accident. |
| `TopicExamResult` | new table | Best real result and achievement per student and topic. The only table progression reads. Unique per (user, topic). |
| `ContentReview` | new table | VERIFIED / UNVERIFIED / DRAFT status of questions and solutions, kept separately. Unique per (type, key). |
| 6 indexes, 7 foreign keys | new | Uniqueness rules and referential integrity listed above. |

**Not changed:** `User`, `Topic`, `Course`, `AssessmentAttempt`, `TopicMastery`, `LearningMaterial` and every other existing table.
No column was added to an existing table (so an un-migrated database and old code keep working).
Prisma's own comparison (read-only) shows that after this migration the only remaining difference between the dev database and
`schema.prisma` is `AssessmentTiming`, the retired timed-assessment side table that was never applied to dev. See section 9.

## 3. Eligibility seeding logic (`backend/scripts/seedTopicExamSettings.ts`, rules in `src/services/topicExamSeed.service.ts`)

Data-driven from each course's `syllabus.json`; **no topic name appears in code**.

```
isActive       = manifest.isActive !== false
examEligible   = isActive AND tier == CORE AND pathRules.includeInAdaptivePaths !== false
studentVisible = isActive AND (tier != EXTENSION OR manifest.visibleExtension == true)
a topic with no manifest entry -> defaults (eligible, active, visible) and the report says so
```

- The script is a **dry run by default**; it is **create-only** (an existing settings row, e.g. an admin's edit, is never overwritten) and idempotent.
- It writes only `TopicExamSettings` rows. It can apply without extra ceremony only to `minova_test` and isolated `minova_restore_check_*` / `minova_exam_migration_check_*` databases; for any other database (including `studyguard`) it refuses unless `--approved-for-db=<name>` is passed. It refuses `--apply` when the table does not exist.
- Unit-tested (`tests/examSeedRules.test.ts`, 12 checks).

### Seed result (on the isolated restored copy of dev; dev itself was not touched)

57 topics -> **48 eligible, 9 not eligible**:

| Topic | Eligible | Active | Student-visible | Why |
|---|---|---|---|---|
| DSA / Hashing | no | yes | **yes** | EXTENSION topic that stays visible but outside adaptive paths: it keeps appearing for students and has no exam |
| SPL / Call Stack, Dynamic Memory, Deallocation | no | no | no | inactive EXTENSION topics |
| CA / Digital Logic and Boolean Concepts | no | no | no | inactive EXTENSION topic |
| DBMS / Concurrency Control | no | no | no | inactive EXTENSION topic |
| SPL / Arrays & Pointers, Storage Classes; CA / I/O Organization | no | no | no | inactive OPTIONAL (UGC-only) topics |
| the other 48 | yes | yes | yes | active CORE topics |

Running the seed a second time created 0 rows (idempotent).

**Decision needed from the owner.** The earlier instruction was "all 57 topics eligible except Hashing". The manifests also mark
the 8 topics above as inactive/hidden. The seed follows the manifests (48 eligible). If the owner prefers literally 56 eligible,
the 8 rows would be set to eligible instead; this is a one-line data difference, not a code change.

### How excluded, inactive, hidden and non-eligible topics behave
- No exam card is shown for them, and starting one is refused (`NOT_ELIGIBLE`).
- They do not block anything: the exam unlock is evaluated per topic from that topic's own Easy / Medium / Hard attempts, so another topic's state never matters.
- Hashing remains a normal visible topic; only its exam is absent. Its Topic Assessments are untouched.
- The settings change **only the exam**. They do not hide a topic elsewhere in the app (topic visibility itself is a separate, still-unapplied syllabus migration).
- An admin can change any of this later by editing `TopicExamSettings`; the seed will not overwrite those edits.

## 4. Fresh dev backup (read-only)
- File: `E:\trimester 12\fydp 2\db-backups\studyguard\studyguard__before-topic-exam-migration__2026-11-06T05-40-47-364Z.dump`
- 549 kB, set read-only, 19 table-data entries, SHA-256 written next to it (`.sha256`). The folder is separate from other backups; the name states database, purpose and time. No existing backup was overwritten.

## 5. Restore verification (isolated restore-check database `minova_restore_check_20261106_054047`)
18 tables / 4,095 rows: **0 tables with a different row count; columns, indexes, constraints and migration history identical.**
The restore was into a brand-new database. The source was only read, inside READ ONLY transactions.

## 6. Before / after schema comparison (applied to the restored COPY only)

| | Before | After | Change |
|---|---|---|---|
| Tables | 18 | 24 | +6 (all new) |
| Indexes | 48 | 60 | +12 (6 primary keys + 6 new indexes) |
| Constraints (as counted by information_schema) | 192 | 256 | +64 (new tables' keys, foreign keys and NOT NULL checks) |
| Columns | 159 | 231 | +72, **all in the 6 new tables** |
| Row counts of existing tables | - | identical | 0 changes |
| Existing columns | - | identical | 0 changes |

Applying the 19 statements took 129 ms. After the migration and the seed, read-only application checks on the copy returned 200 for assessment state, materials, profile and practice, and the exam state endpoint returned 200 (locked, with the three prerequisites listed).

## 7. Rollback
- Script: `backend/prisma/proposed/20261107090000_topic_exam/rollback.sql` drops only the six new tables, children first.
- Tested on the copy: after rollback no new table remained, and every existing table, column, index, constraint and row count was identical to before the migration.
- **Limitations (shown on the copy):**
  1. It destroys everything in the six tables. It is lossless only while no real exam data exists. After students have taken the exam it would delete their attempts, results and achievements.
  2. It does not undo effects outside those tables: a passed exam has already blended into `TopicMastery` and regenerated a learning path; those rows stay.
  3. Dropping `UserRole` removes developer roles.
  4. It is not transactional across statements in this form; run it only with a fresh backup in hand.
  - After real use, prefer **switching the exam off** (set `ExamConfig.enabled = false` / `TopicExamSettings.examEligible = false`) and keep the tables; and take a table-level `pg_dump -t` of the six tables before any rollback.

## 7b. Proposed dev runbook (NOT to be run until separately approved)
1. Confirm the dev backup taken immediately before (re-run the hardened backup script once it is approved).
2. Copy the migration folder to `prisma/migrations/20261107090000_topic_exam` and run `prisma migrate deploy` (applies only this migration).
3. Run `seedTopicExamSettings.ts --approved-for-db=studyguard --apply` **before** exposing the exam (otherwise every topic, including Hashing, is eligible by default).
4. Read-only verification (same checks as section 6) and a dev smoke test of the exam state endpoint.
5. Rollback path: switch off via settings; or the procedure in section 7.

## 8. Verification summary
| Check | Result |
|---|---|
| Dev unchanged during the whole run (tables, columns, row counts) | yes |
| Backup readable, read-only file, checksum | yes |
| Restore identical to source | yes |
| Migration applies cleanly to the copy | yes (19 statements) |
| Existing data and columns untouched | yes |
| Seed: Hashing excluded but visible; 8 inactive topics hidden; idempotent | yes |
| Rollback restores the pre-migration schema on the copy | yes |
| Migration rehearsal on `minova_test` (`npm run test:migration:exam`) | 17/17 |
| Full exam suites on `minova_test` | exam 115/115, exam UI 60/60, untimed 17/17 |

## 9. Open point: `AssessmentTiming`
`schema.prisma` still declares the `AssessmentTiming` model (retired timed Topic Assessment). It exists in `minova_test`, not in dev,
and nothing reads it. Leaving it makes Prisma report a permanent difference for dev. Suggested (separate, approved) cleanup: remove the model
from `schema.prisma` and retire its proposed migration.

## 10. Addendum after the owner's review (2026-11-06)
- **Reviewed SQL, byte-for-byte:** `migration.sql` SHA-256 `5b66b379323e8d0651bf9618c8afeaa5964c4871673e342ac4b8cf22b9e51ab4`; `rollback.sql` SHA-256 `83c09c333afb46cc760561b4769b29101341526dcc1dddf1c2156127a92049fa`. If either file changes before execution these hashes will no longer match and the plan must be re-reviewed.
- **Eligibility reconciliation:** see `ELIGIBILITY_RECONCILIATION.md` (generated from live data with the real rule function). 57 topics -> 48 eligible, 9 excluded; all consistency checks pass. 25 of the 48 eligible topics carry free-text `pendingVerification` notes about syllabus sourcing; these do not affect `isActive`/tier/path flags, but the owner should confirm that is acceptable.
- **Shared database:** the Copy version's `.env` also targets `studyguard`. The migration is additive, so the Copy's older code is unaffected, but both checkouts see the new tables.
- **Backup procedure:** the runbook's step 1 will use the hardened `backupAndVerifyDev.ts` (consistent snapshot, see its header) once the owner approves running it. The backup in section 4 above was produced by an equivalent one-off script.
- **Scratch databases:** see `SCRATCH_DATABASE_INVENTORY.md`. None is needed for the rollback; the rollback source is the read-only dump plus `rollback.sql`.

## 11. Addendum: literal eligibility and the seed preconditions (2026-11-06)
- The six `syllabus.json` files now carry a literal `"exam": { "eligible", "reason" }` for all 57 existing topics (48 true, 9 false). These are uncommitted working-tree changes (228 added lines, none removed). The validator enforces them, and `seedTopicExamSettings.ts` stops (exit 3, nothing written) on any conflict with the topic's own facts or on an eligible topic without a literal field.
- Neither previously documented caveat changes the eligibility outcome (see `CAVEATS_AND_SEED_PREVIEW.md`): the 48 and the 9 are identical before and after.
- The dev backup procedure now has a `--preflight` mode that prints the validated target and destination without any connection or file access.
