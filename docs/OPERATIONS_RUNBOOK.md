# LearnSight operations runbook (pilot)

Written 2026-11-14 for the person who runs the server during the student pilot. It adds to, and does not replace, `docs/topic-exam/BACKUP_AND_RECOVERY_READINESS.md` (which describes the existing backup tool and the recovery of the Final Test features).

## 1. Starting, stopping and restarting

| What | How |
|---|---|
| Start (development / supervised pilot) | `cd backend && npm run dev` (this is how the server runs today; `tsx watch` restarts it when a file changes) |
| Start (production-style) | `cd backend && npm run build && npm start` (runs `dist/src/server.js`) |
| Stop normally | Ctrl+C in its terminal, or send `SIGTERM`. The server stops taking new requests, lets requests that are running finish (up to `SHUTDOWN_TIMEOUT_MS`, default 15 s), stops the background sweepers and workers, closes the database and exits 0. |
| After a crash | The server logs `process.uncaught_exception` / `process.unhandled_rejection` (no secrets), does the same orderly stop and exits **1**. It does not keep running in an unknown state. Start it again. |
| What happens to students | An assessment that was being graded when the process stopped is handed back automatically after the stale-claim window and is graded again; saved answers are in the database. A student whose request was cut sees the page's normal "try again". |
| Port already in use | The server prints `Could not start the server on port N: the port is already in use` and exits 1. |

**Process supervisor: PM2 is installed and configured (2026-11-17) but the live server is not switched over yet.** `ecosystem.config.cjs` at the project root runs the backend with auto-restart, a crash-loop limit and graceful stop; it was verified on a test port. The full commands, the cut-over steps and the rollback are in **`docs/PM2_RUNBOOK.md`**. Until you do the cut-over (a ~1-minute step between lab sessions), the live server is still the `npm run dev` terminal process and someone must watch it during a lab session. PM2 does not start itself at Windows boot (see the PM2 runbook, section 5).

The AI queue and budgets live **inside this one Node process** (no cluster is used). If several worker processes are ever started, divide `GROQ_RPM_LIMIT` / `GROQ_TPM_LIMIT` between them: there is no counter shared across processes.

## 2. AI capacity settings (all optional; see `backend/.env.example`)

| Variable | Meaning |
|---|---|
| `GROQ_RPM_LIMIT` | Provider requests per minute for the whole server. **Every attempt counts, retries included.** Set it to your key's real limit minus a small margin. Default 28. 0 = off. |
| `GROQ_TPM_LIMIT` | Tokens per minute (input + output). Unset = not configured: the app then learns the limit from the provider's own `x-ratelimit-limit-tokens` header and assumes nothing. **Read your real limit in the Groq Console (Settings -> Limits) and set it.** The 8,000 TPM measured on 2026-11-03 is historical and is not assumed. |
| `GROQ_MAX_CONCURRENT`, `GROQ_MAX_QUEUE`, `GROQ_QUEUE_WAIT_MS` | Calls in flight (6), waiting (20), and how long one may wait (10 s). Grading is served first, then chat, then plans, then background analysis; a long-waiting request is promoted so it is never starved. |
| `GROQ_GRADING_SHARE` | Share of the request and token budgets grading may use (0.75), so chat keeps working. |
| `REGRADE_COOLDOWN_MS` | Pause between two "Re-check marking" requests for one attempt (20 s). |
| `STUDYGUARD_TOLERANCE_SECONDS` | Network slack added to the server-measured time of a study span (5 s). |
| `SHUTDOWN_TIMEOUT_MS` | Longest wait for running requests at shutdown (15 s). |
| `CSP`, `CSP_REPORT_ONLY`, `CSP_EXTRA_CONNECT/IMG/FRAME` | Content-Security-Policy of the React page (`CSP=off` disables, `CSP_REPORT_ONLY=true` only reports). |

What a student sees when capacity runs out: a written answer that could not be AI-marked is saved as **provisional** (no pass, no unlock, no mastery change) with a "Re-check marking" button; chat shows its existing temporary-unavailable reply; the Adaptive Learning card and the study plan only ask the AI when the student presses a button. Nothing is ever marked with an invented grade.

## 3. Backup, retention, restore, verification

The tool already exists: `backend/scripts/backupAndVerifyDev.ts` (read-only `pg_dump`, never overwrites a file, restore-checks into a brand-new scratch database, never touches the live one). Commands are in `docs/topic-exam/BACKUP_AND_RECOVERY_READINESS.md` section 2.

**No scheduled backup exists.** A verified backup was taken on 2026-11-17 with the owner's approval, immediately before the session-revocation migration:
`E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-pilot-migration-pm2__2026-11-16T18-06-42-514Z.dump` (697,002 bytes, read-only; SHA-256 `681076c8186c112de0ff5d7c56d76f56b9f754fce7879806a51ec5f9fc10921d`, with `.sha256` and `.report.json` beside it). The restore check passed: 45 tables, 4,501 rows, schema and content checksums identical. (The file name carries the UTC time, which is the evening of the 16th local time.) No existing backup was overwritten or deleted.

Recommended practice for the pilot:
1. **When:** immediately before each lab session, before applying any migration, and after the last session of the day. A backup older than the last student activity is stale.
2. **Retention:** keep every pre-migration dump until the pilot ends; keep daily dumps for 14 days and one per week for the term. Never delete the newest verified one. Dumps are small (under 1 MB at pilot size).
3. **Copy off the PC** to an encrypted drive (the dumps contain names, emails and password hashes).
4. **Verification:** a backup counts only after its SHA-256 matches the sidecar and the scratch restore reports PASS (table list, row counts, content checksums).
5. **Restore:** never over the live database: restore into a NEW database, verify (counts, latest migration, one test login), then change only the database name in `DATABASE_URL` and restart. The old database stays as evidence. Recovery checklist: stop backend -> create new database -> `pg_restore` -> verify -> point `.env` at it -> start -> log what was lost (everything after the dump time) -> tell the instructor.
6. **Scheduling** (optional, needs the owner): Windows Task Scheduler running the `--confirm` command above once a day.

## 4. Session-revocation migration: APPLIED to the live database on 2026-11-17

`backend/prisma/migrations/20261114120000_token_revocation/migration.sql` added one small table, `UserTokenVersion`, to the live `studyguard` database with `npx prisma migrate deploy`, after the verified backup above. It changed no existing table or row. Evidence: tables 46 → 47; users 158 → 158, assessment attempts 66 → 66, mastery rows 346 → 346; the only existing table whose row count changed was `_prisma_migrations` (the record of the migration itself); `UserTokenVersion` has 0 rows. The migration was first rehearsed on the restored copy and the full login / logout / revocation behaviour was verified there against the 158 real user rows (12/12 checks: `npx tsx scripts/verifyRevocationOnCopy.ts <restore-check database>`). On the live server only non-invasive checks were made (a bogus login answers 401; a validly signed token for an unknown user passes the new check and gets 404, not an error), so no real student was signed out.

**Effect now:** logging out revokes every older token of that student (all devices). Tokens issued before the migration keep working until that student logs out. Changing a password does **not** revoke sessions yet. The running server noticed the table within ~30 seconds without a restart.

**Rollback** (only if ever needed): `backend/prisma/proposed/v2/token_revocation_rollback.sql` drops the table (nobody is logged out; logout returns to discarding the token on the device), then `DELETE FROM "_prisma_migrations" WHERE migration_name = '20261114120000_token_revocation'` so a future `migrate deploy` can re-apply it. Restoring the backup above is the full-undo path (restore into a new database, never over the live one).

## 4a. Student-onboarding migration: APPLIED to the live database on 2026-11-17 (owner's request)

`backend/prisma/migrations/20261117100000_student_onboarding/migration.sql` added four empty tables (`StudentOnboarding`, `StudentCourseEnrollment`, `StudentCoursePreference`, `StudentSelfReportedTopic`) with `npx prisma migrate deploy`, immediately after a verified backup:
`E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-onboarding-migration__2026-11-17T13-33-38-148Z.dump` (698,597 bytes, read-only; SHA-256 `8801bfc250db5e8e484b81bd384262c4cfb3068acf2318267128a75310cf2790`; restore check PASS, content identical).
Evidence: tables 47 → 51; every existing table kept its row count (users 158, assessment attempts 66, mastery rows 346) except `_prisma_migrations` 14 → 15. Live checks were read-only (a token for a made-up user ID: `GET /api/onboarding/state` → `available: true`; `POST /api/onboarding/complete` with an unknown course → 404 `COURSE_UNAVAILABLE`, nothing written). The running server noticed the tables within ~30 seconds without a restart.

**Effect now:** a student with no onboarding record AND no learning activity at all is taken to `/onboarding` (course → self-reported topics → initial path; no diagnostic, no AI). Students who already have activity are never forced into it. Onboarding makes no Groq or Gemini call.

**Rollback** (only if ever needed): `backend/prisma/proposed/v2/student_onboarding_rollback.sql` drops the four tables (the app returns to the previous behaviour automatically within ~30 seconds), then `DELETE FROM "_prisma_migrations" WHERE migration_name = '20261117100000_student_onboarding'`. Initial learning paths already created stay as ordinary `LearningPath` rows. Full undo: restore the backup above into a new database, never over the live one.

## 4b. Legacy per-topic exam: "Re-check marking" (added 2026-11-17)

If the AI cannot mark a written answer when a student submits the per-topic exam, the attempt is saved as `pending_regrade`: answers kept, no percentage, no pass, no achievement, no mastery, and **it does not use one of the student's attempts**. The student presses **Re-check marking** (`POST /api/exam-attempts/:id/regrade`) when the AI is back; confirmed marks are kept, only the unmarked answers are marked again, and the attempt completes officially exactly once (an already-completed attempt just returns its result). While an attempt is pending the student cannot start another one. This path is separate from the Final Test teacher-review queue. Tests: `npm run test:exam-regrade` (27 checks).

## 5. Known limits still open

- Frontend `react-router-dom` (moderate) and `vitest`/`tinypool` (critical, development-only, never shipped or served) need major-version upgrades; do them as a separate, tested change.
- API responses are not compressed (only the built JS/CSS are); a reverse proxy or tunnel may do that.
- The current Groq quota and model availability are **not verified**; nothing in this repository can determine them without a real call.
