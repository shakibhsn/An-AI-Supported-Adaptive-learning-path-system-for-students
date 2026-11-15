# Backup and recovery readiness

2026-11-11 (local time; the machine runs at UTC+6). **No backup was taken and nothing was restored.** A fresh backup of `studyguard` needs the owner's approval (approval rule 5). This document says exactly what would happen, and what recovery would look like.

## 1. Where things stand

| Item | State |
|---|---|
| Database the app uses | `studyguard` on localhost (from `backend/.env`; the credentials are never printed). The tests use `minova_test`. |
| Migrations | 13 applied, none pending; latest `20261114090000_testing_topic_final` |
| Backups that exist | 6 custom-format dumps in `E:/trimester 12/fydp 2/db-backups/studyguard/` (2026-11-06 to 2026-11-08), each with a `.sha256` and a `.report.json` sidecar |
| Latest verified recovery point | `studyguard__pre-m6__2026-11-08T14-33-06-806Z.dump`, a read-only file. Its SHA-256 matches its sidecar. It was restore-checked into `minova_restore_check_20261108_143306` (45 tables, 4,220 rows, content checksums identical). That scratch database must be kept. |
| **Is it current?** | **No.** It predates the app use since 2026-11-08: the 20 testing grants of 2026-11-10, the testing attempts and the audit entries are not in it. Restoring it would lose those. |
| Preflight for a fresh backup | **Passed today** (connects to nothing, reads and writes nothing). PostgreSQL 17 tools found; the environment file is unambiguous; target `studyguard__pre-final-test-pilot__<UTC timestamp>.dump`; restore-check into a NEW database `minova_restore_check_<YYYYMMDD>_<HHMMSS>` (which must not exist) |
| Free disk space on E: | 72 GB (the dumps are under 1 MB each) |
| Schedule | **None.** Backups are taken by hand before each risky step. |
| Encryption | **None** on this PC. The dumps contain student names, emails and password hashes. |
| Off-machine copy | Not made |

## 2. The fresh backup (NOT run; needs approval)

```bash
cd backend
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --preflight --label=pre-final-test-pilot   # touches nothing (done today: OK)
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm   --label=pre-final-test-pilot   # backup + restore-check
```

What `--confirm` does:
1. `pg_dump` of `studyguard` inside a read-only snapshot. The app can keep running; nothing in `studyguard` changes.
2. Writes the dump and its SHA-256 and report sidecars. It never overwrites an existing file, and the dump is made read-only.
3. Creates a **brand-new** scratch database `minova_restore_check_<timestamp>`, restores into it, and compares table lists, row counts and content checksums with the source.
4. Reports PASS / FAIL. It never drops anything, and **it never restores over `studyguard`**.

- **Expected impact:** one new dump (under 1 MB) and one new scratch database. No change to `studyguard`.
- **Risk:** very low. It is read-only on the source, and the new database is isolated.
- **Afterwards (owner):** copy the dump and its `.sha256` to an encrypted drive off this PC.

**When to take it:** immediately before the first approved question import, and again immediately before the first real pilot session. A backup older than the last real student activity is a stale recovery point.

## 3. Recovery procedures (each needs approval when the time comes)

### 3.1 Database recovery (never in place)
1. Stop the backend.
2. Create a NEW database, e.g. `studyguard_recovered_<date>`, and `pg_restore` the chosen dump into it. **Never restore over `studyguard`**: it stays as evidence.
3. Verify the new database: table and row counts, the latest migration, and one test login.
4. Point the app at the new database: change only the database name in `DATABASE_URL` in `backend/.env` (a production environment change, approval rule 9). Restart the backend.
5. Record what was lost: everything after the dump's timestamp.

Rollback of the recovery: point `DATABASE_URL` back at `studyguard` and restart.

### 3.2 Application configuration recovery
- `.env` is not in version control. Keep a copy of the current, working `backend/.env` in the same encrypted place as the dumps. `backend/.env.example` documents every setting without secrets.
- The flags that decide Final Test behaviour: `FINAL_TEST_SOURCE` (default `bank`; keep it), `FINAL_TEST_GRADING_PROVIDER` (unset = the previous grading path; `review_only` = the safe "AI off" mode; `gemini` = semantic grading, not activated), `COURSE_EXAM_V2_ENABLED` (currently `true`; it also carries the testing-grant routes), and the Gemini settings.

### 3.3 Gemini grading rollback
Unset `FINAL_TEST_GRADING_PROVIDER` (or set `review_only`) and restart. Answers still queued at that moment move to teacher review (tested). Nothing is lost and nothing is keyword-graded. Completed attempts keep their results. Attempts waiting for a teacher stay there until resolved.

### 3.4 Question publication rollback
- **After an import (nothing published):** archive the imported questions in the Developer console. They stay in the history; students never saw them.
- **After publishing a topic:** archive (or unpublish) that topic's versions. New attempts then see the topic as having no eligible questions ("not enough eligible questions"). Attempts already started keep their frozen snapshot, by design.
- Never delete question or verification rows: they are the audit trail.

### 3.5 Code rollback
All work since commit `99c0341` is uncommitted. Tracked files: `git checkout -- <file>`. New files: delete them. The list is in `git status`.

## 4. Limitations

- There is no automatic backup schedule and no point-in-time recovery (WAL archiving is not configured). Recovery is only to the last manual dump.
- The dumps are not encrypted at rest, and no off-machine copy exists yet.
- The backup and restore-check have been exercised on this PC (2026-11-08). A full switch-over of the app to a restored database (section 3.1, step 4) has not been rehearsed end to end.
- Sessions use signed tokens: after a recovery, students stay signed in only if the token secret in `.env` is unchanged.
