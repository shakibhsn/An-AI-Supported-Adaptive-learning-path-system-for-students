# Action F - v2 activation plan (PREPARED; nothing executed)

Facts read-only on 2026-11-07. No secret was printed; the Groq key was only checked for presence (one value is set).

## 1. Flag
- Name: `COURSE_EXAM_V2_ENABLED`. Default and current: off (the variable is not in `backend/.env`). Only the exact text `true` turns it on (`runtime.ts`).
- Effect when on: `routes/index.ts` mounts `courseExamV2.routes` (student exam, testing sessions, `/dev/*` content routes) and `server.ts` starts the grading timer (`GRADING_TICK_MS`, default 5 s; it also needs all 17 tables, present in `studyguard`). If the tables were missing, routes answer 503.
- Student impact: the Assessments page makes one extra request per view (`/course-exams/<CODE>/state`). Because no course is configured/enabled yet, students see NO new card (only a testing-session card if a Developer grants one). The per-topic exam cards are hidden only for a course whose Course Final Exam is configured AND enabled (not the case). A Developer sees the "not enabled yet" note and the Developer tools.

## 2. Groq integration (existing; do not re-set up)
- Provider path: `llm.service.ts`, `LLM_PROVIDER=xai`, base URL `https://api.groq.com/openai/v1`, model `openai/gpt-oss-120b`. The key is read from the server environment variable `XAI_API_KEY` (name is historical; it is the Groq key), set (value never read).
- Shared protections used by v2 grading: concurrency gate (`GROQ_MAX_CONCURRENT`, default 6, queue 20, wait 10 s), circuit breaker (`GROQ_BREAKER_*`, 5 failures / 30 s), 30 s attempt timeout. `rubric_grade` has no hidden retries: the DB queue owns retries (default 5 attempts, exponential backoff 2 s to 120 s with jitter, Retry-After honoured), then human review.
- Not hardcoded: no provider limit is hardcoded. All grading limits are env settings with low defaults.

## 3. Limits: configurable vs missing
| Limit | Setting | Default now | Enforced? |
|---|---|---|---|
| RPM | `GRADING_RPM_BUDGET` | 15 | Yes, rolling 60 s window; also lowered automatically on 429 and from provider headers |
| TPM | `GRADING_TPM_BUDGET` (+ `GRADING_EST_TOKENS_PER_CALL`, default 1100) | 6000 | Yes, rolling window, reservation then true-up with real token usage; lowered from headers |
| RPD | `GRADING_DAILY_REQUEST_BUDGET` | unset = NO daily cap | Yes when set (counts today's UTC `CALL` events in the database, survives restarts) |
| TPD | `GRADING_DAILY_TOKEN_BUDGET` | unset | **NO.** The value is parsed but nothing enforces it, and call events do not store token counts. |
Concurrency: `GRADING_WORKER_CONCURRENCY` (default 2) is capped at `GROQ_MAX_CONCURRENT - 2`.
Missing-limit risk: per-minute use is always bounded (defaults 15 RPM / 6000 TPM). Without a daily setting the daily total is only bounded by those rates (worst case about 21,600 calls/day if jobs are queued all day; real use is far lower: grading runs only when students submit). Also: interactive features (chat, personalise, short-answer eval) use the same key and count against the same provider RPD/TPD, but are not counted in the grading budgets, so grading budgets must be set well below the provider limits.

## 4. Proposed configuration (to fill when you send the limits)
| Limit | Actual Groq limit | Proposed application setting |
|---|---:|---:|
| RPM | awaiting | `GRADING_RPM_BUDGET` = about 50% of RPM (leave the rest to interactive features) |
| TPM | awaiting | `GRADING_TPM_BUDGET` = about 50% of TPM |
| RPD | awaiting | `GRADING_DAILY_REQUEST_BUDGET` = about 50% of RPD |
| TPD | awaiting | `GRADING_DAILY_TOKEN_BUDGET` = about 50% of TPD - **needs the small code change below to take effect** |
Also set: `COURSE_EXAM_V2_ENABLED=true`. Leave `VERIFIER_EXCEPTION_ENABLED`, `DEV_TOOLS_ENABLED`, `STAFF_SIGNUP_EMAILS` unset. Keep `GRADING_WORKER_CONCURRENCY=2`.

## 5. Code change needed for TPD (not made; needs approval)
Scope: `gradingWorker.service.ts` only (+ test). (a) record `tokens` in the `CALL` event's JSON detail (no schema change); (b) in `runOnce`, when `dailyTokenBudget` is set, sum today's recorded tokens (plus the estimate for jobs about to start) and stop claiming jobs when the budget would be exceeded, exactly like the existing request budget; (c) in-memory test of the cap. About 15 lines. Without it, TPD is protected only indirectly by TPM and the daily request cap.

## 6. Restart procedure and rollback
- Process manager: none is configured in the repo (no PM2/Docker/Procfile). The running backend (port 4000) is `npm run dev` (`tsx watch src/server.ts`) started from this session; production would be `npm run build` then `npm start`. `tsx watch` does not re-read `.env`, so a stop and start is required.
- Student impact: JWT logins are stateless (sessions survive); exam deadlines and autosaved answers are in the database. Requests in flight during the 5-10 s restart fail once; the exam pages retry with back-off. Choose a quiet time; before restarting, check last-15-minute activity (read-only).
- Before the change: copy `backend/.env` to a private backup outside the repo (never printed or committed).
- Verify after restart: `/health` = 200; log line `v2.worker_started` (not `v2.tables_missing`); an unauthenticated `/api/dev/...` call = 401/404; Developer login shows "Developer tools - Course exam and question bank"; a student account sees no Developer tools and gets 404 on `/api/dev/*`; a student can open Assessments and start/finish an Easy attempt as before.
- Rollback: restore the backed-up `.env` (flag off, old budgets) and restart. The 17 tables and any data stay; with the flag off all v2 routes answer 404 again and the grading timer stops. No database change is involved in F.

## 7. Developer Panel verification procedure (after approval)
1. Log in as `devtest@uiu.ac.bd`; open a course -> Assessments; confirm the Developer tools block and the readiness tab (all counts 0 until content exists).
2. Question bank tab (empty), Practice run tab (explains it needs published questions), Testing overrides tab (form loads, topics listed), Audit trail tab (shows the ROLE_ASSIGN entry).
3. Log in as a student: no Developer tools, no new card; `/api/dev/audit` = 404.
4. Groq: no real request is made during activation. The grading worker only calls Groq when a student submits a written course-exam/testing answer; there are none. A first supervised grading run is a separate approval.

## 8. Files that would change
`backend/.env` (server configuration, outside git) for the flag and budgets. Optional code: `backend/src/services/v2/gradingWorker.service.ts` and its test (TPD enforcement). No migration, no frontend change.

---
# Update after the TPD work (2026-11-07)
## Final configuration (verified Groq limits for openai/gpt-oss-120b: RPM 30, RPD 1,000, TPM 8,000, TPD 200,000)
`COURSE_EXAM_V2_ENABLED=true`, `GRADING_RPM_BUDGET=15`, `GRADING_TPM_BUDGET=4000`, `GRADING_DAILY_REQUEST_BUDGET=500`, `GRADING_DAILY_TOKEN_BUDGET=100000`, `GRADING_WORKER_CONCURRENCY=2`. `GRADING_EST_TOKENS_PER_CALL` stays at its default (1100) until the first supervised run measures real usage. `VERIFIER_EXCEPTION_ENABLED`, `DEV_TOOLS_ENABLED`, `STAFF_SIGNUP_EMAILS` stay unset. Nothing about the Groq key, URL or model changes.

## Tooling (prepared; the apply/restart steps are NOT executed)
- `node scripts/activateV2Config.cjs` - DRY RUN by default. Read-only pre-activation checks (tables 17/17, Developer present, recent activity) and the exact `.env` change. `--apply --approved-activation` backs `.env` up OUTSIDE the repo (`env-backups/`, read-only copy), then sets exactly the six variables. `--restore="<backup>" --approved-activation` is the rollback. It never restarts anything and never prints other `.env` content.
- Pre-activation check run today (read-only): `studyguard`, 17/17 tables, 12 finished migrations, one DEVELOPER (`devtest@uiu.ac.bd`), 0 new assessment attempts and 0 learning-activity rows in the last 60 minutes (43 old abandoned attempts are "in progress" and unaffected). A restart now would interrupt nobody.
- `tests/v2/activationRehearsal.minovaTest.ts` boots the real server with exactly this block against `minova_test` (fake AI key, mock host): 14/14 (worker starts, routes mounted, role-less student 404, Developer 200, no AI call).

## Capacity reality for the pilot (estimates from the 1,100-token default; to be replaced by measured usage)
| Constraint | Budget | What it allows |
|---|---|---|
| TPD 100,000 | about 90 grading calls per day | a full course exam (40 written answers, about 44,000 tokens) about 2 per day |
| RPD 500 | 500 calls per day | about 12 course exams per day |
| TPM 4,000 | about 3 calls per minute | one course exam about 13 minutes |
The TPD budget is the binding limit: at most about two complete course-exam gradings per UTC day. When it is used up, queued answers wait for the next UTC day (or an instructor reviews them), and the student now sees that message instead of a stuck progress bar.
Shared-key warning: Easy/Medium/Hard assessments score written answers through the interactive path (`short_answer_eval`), NOT through the grading queue, so they are not counted in the grading budgets but DO consume the same provider limits (estimate 5,000 tokens per attempt with about 6 written answers). A Stage A pilot of 10 students x 3 levels could use about 150,000 of the provider's 200,000 daily tokens by itself. Spread the pilot over several days, or request a higher Groq tier, before Stage B.
