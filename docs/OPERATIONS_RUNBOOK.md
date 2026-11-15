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

**There is no process supervisor on this machine** (no pm2, systemd or Docker config exists in the project). Nothing was installed. Because a crash now ends in a clean exit 1, any of these will restart it automatically; pick one only after checking it fits the PC:
- *pm2* (`npm i -g pm2`, `pm2 start "npm start" --name learnsight --cwd backend`, `pm2 save`): simplest. Needs the owner's approval to install.
- *Windows Task Scheduler* "restart on failure" action, or a Windows service wrapper such as NSSM.
- *Docker* `restart: unless-stopped`, if the project is ever containerised.
Until then: someone must watch the terminal during a lab session.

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

**No scheduled backup exists. None was taken or restored during this remediation** (a backup of the live database needs the owner's go-ahead).

Recommended practice for the pilot:
1. **When:** immediately before each lab session, before applying any migration, and after the last session of the day. A backup older than the last student activity is stale.
2. **Retention:** keep every pre-migration dump until the pilot ends; keep daily dumps for 14 days and one per week for the term. Never delete the newest verified one. Dumps are small (under 1 MB at pilot size).
3. **Copy off the PC** to an encrypted drive (the dumps contain names, emails and password hashes).
4. **Verification:** a backup counts only after its SHA-256 matches the sidecar and the scratch restore reports PASS (table list, row counts, content checksums).
5. **Restore:** never over the live database: restore into a NEW database, verify (counts, latest migration, one test login), then change only the database name in `DATABASE_URL` and restart. The old database stays as evidence. Recovery checklist: stop backend -> create new database -> `pg_restore` -> verify -> point `.env` at it -> start -> log what was lost (everything after the dump time) -> tell the instructor.
6. **Scheduling** (optional, needs the owner): Windows Task Scheduler running the `--confirm` command above once a day.

## 4. Applying the session-revocation migration (owner step, not yet applied)

`backend/prisma/migrations/20261114120000_token_revocation/migration.sql` adds one small table, `UserTokenVersion`. It changes no existing table or row, needs no downtime, and until it exists the server behaves exactly as before (the code checks for the table). With it, **logout revokes every older token of that student** (all devices).
1. Take a backup (section 3).
2. Run the SQL file against the live database (for example `psql "$DATABASE_URL" -f prisma/migrations/20261114120000_token_revocation/migration.sql`, or `npx prisma migrate deploy`).
3. Within about 30 seconds the running server notices the table (no restart needed). Check: log in, log out, then re-use the old token: it must answer 401.
4. Rollback: `prisma/proposed/v2/token_revocation_rollback.sql` (drops the table; nobody is logged out; logout goes back to discarding the token on the device).
Tokens issued before the migration keep working until that student logs out. Changing a password does **not** revoke sessions yet.

## 5. Known limits still open

- Frontend `react-router-dom` (moderate) and `vitest`/`tinypool` (critical, development-only, never shipped or served) need major-version upgrades; do them as a separate, tested change.
- API responses are not compressed (only the built JS/CSS are); a reverse proxy or tunnel may do that.
- The current Groq quota and model availability are **not verified**; nothing in this repository can determine them without a real call.
