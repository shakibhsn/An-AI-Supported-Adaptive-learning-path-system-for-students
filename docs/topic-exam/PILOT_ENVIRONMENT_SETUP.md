# Pilot environment setup (instructions only - nothing here has been executed)

Do these after the migrations are applied to the pilot database (see `FINAL_MIGRATION_EXECUTION_PLAN_V2.md`). No step needs a secret to be pasted into a file in the repository or into chat.

## 1. Developer account
1. The person registers a normal account in the app (Sign Up). Strong unique password. The account for `dev@bscse.uiu.ac.bd` does not exist today.
2. Dry run (default, writes nothing): `cd backend && npx tsx scripts/bootstrapDeveloper.ts --email=dev@bscse.uiu.ac.bd --confirm-db=studyguard` -> expected decision `CREATE_ROLE`.
3. After your approval: add `--approved-for-db=studyguard --apply`. It writes one `UserRole` row (idempotent) and nothing else.
4. Verify: log in; Assessments shows "Developer tools - Course exam and question bank"; a student login does not (and `/api/dev/*` answers 404 for students).
5. Keep two Developers for the pilot (an author cannot verify their own question). Admin only if the verifier exception is ever needed (off by default; keep off).
Security checks already enforced and tested: role read from the database on every request (token claims are ignored), 404 for non-privileged callers, self-grant refused, grants need a reason and an expiry, every action audited (append-only).

## 2. Server environment (`backend/.env` on the server, or the service manager's environment)
Set these names (values are yours; never commit them):
- `COURSE_EXAM_V2_ENABLED=true` - mounts the v2 routes and starts the grading worker (only if all 17 tables exist; otherwise routes answer 503).
- Groq: keep the existing provider variables unchanged (the key is already handled by the existing integration; do not paste it anywhere else). Grading uses the same key through the shared gate.
- Budgets from your Groq Console limits (Settings -> Limits), set to about 50-70% of the limits: `GRADING_RPM_BUDGET`, `GRADING_TPM_BUDGET`, optionally `GRADING_DAILY_REQUEST_BUDGET`; keep `GRADING_WORKER_CONCURRENCY` low (2) and `GRADING_EST_TOKENS_PER_CALL=1100` until measured. Until you provide the four limits the defaults (15 RPM / 6000 TPM) apply and anything the model cannot grade goes to the human review queue.
- Leave `VERIFIER_EXCEPTION_ENABLED` unset/false and `DEV_TOOLS_ENABLED=false`.
- Pilot-friendly rate limits are already per student (`V2_RATE_MUTATE` 60/min, `V2_RATE_SAVE` 120/min); change only if needed.
Restart the API; check the startup log for `v2.worker_started`. If it says `v2.tables_missing`, the migrations are not in the database the API uses.

## 3. Course topic lists (six courses)
Source: `COURSE_EXAM_TOPIC_CONFIG_PROPOSAL.md` (real topic ids; CA 10, DBMS 10, DSA 8, OOP 10, OS 9, SPL 10). As Developer: Assessments -> Developer tools -> Course exam configuration -> select all topics -> Save, per course. Leave the exam disabled for real students during the testing-session stage. Checks: the saved list shows every topic; readiness shows the counts; an empty list keeps the exam locked.

## 4. Pilot question bank (course-exam sessions, Stage B)
Package: `backend/content-drafts/bank-import-package/<COURSE>.json` + `BANK_IMPORT_PACKAGE_COVERAGE.md` (all 684 questions mapped to real topic and legacy question ids; simulated selection with the default 24+16 exam, 2x depth: 0 shortages in 200 runs for all six courses). Loader (needs your approval, the v2 tables and an existing Developer author): dry run `npx tsx scripts/importBankPackage.ts --author-email=<dev> --confirm-db=studyguard`, write with `--apply --approved-for-db=studyguard`. Everything lands UNVERIFIED / DRAFT / outline UNKNOWN; nothing is served to students until a human verifies, confirms the outline and publishes. For a pilot before instructor review, the Developer lists up to 20 of the drafts in a course-exam testing grant (labelled UNVERIFIED).

## 5. Smoke test of the pilot environment (as Developer, then a pilot student)
1. Developer grants an Easy testing session (topic, level, reason, 3-day expiry) to a pilot student.
2. Student logs in, sees "Testing session ... Not counted", completes it; result is labelled testing; Medium/Hard remain locked.
3. Developer opens History: attempt, result, grant events. Revoke; confirm a new start is refused.
4. Compare official counts before/after (script in the pilot checklist): unchanged.
