# LearnSight isolated staging: runbook

Purpose: let the owner review the redesigned React frontend (and test it on real phones) **without touching production**. Authorized scope: a separate backend process, a separate port, `minova_test` only, dedicated test accounts, empty AI provider keys, no real Groq/Gemini call, no production student data, no production database change. Production keeps `FRONTEND_MODE` unset and the classic frontend as the default.

## What staging is
| | Staging | Production (unchanged) |
|---|---|---|
| Process | its own detached `node` process (pid in `backend/staging/run/server.pid`) | the normal backend |
| Port | `4300` (override with `STAGING_PORT`; never `4000`) | 4000 |
| Database | `minova_test` only (guarded three times: `.env.test`, `current_database()`, refusal if it equals the dev database) | the real database |
| Frontend | React at `/`, classic at `/classic` (`FRONTEND_MODE=react` exists only inside this process) | classic, `FRONTEND_MODE` unset |
| AI | `XAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` empty; AI base URLs point at a closed local port; every key/secret/token/password variable from `backend/.env` is blanked in the child; Gemini quota and verification files redirected into `staging/run` | real keys stay in `.env`, untouched |
| Outside network | `staging/stagingNetwork.cjs`: Open Library (keyless book search, not AI) is allowed so Recommended Books work; every other outside host is refused and logged as `outbound_blocked` | normal |
| Data | seeded test content and `@staging.test` accounts only | real students |
| Final Test | `FINAL_TEST_SOURCE=legacy` with seeded TEST questions (the production bank path needs the two-reviewer workflow, which the automated suites already cover) | `bank` |

The production `.env` is only **read**. Nothing in staging writes to it.

## Start (about 1 minute)
Run from `backend/`:
1. Make sure no automated suite is running (they truncate `minova_test`).
2. `npx tsx staging/seedStaging.ts` : empties `minova_test` and seeds courses, topics, materials, questions and the test accounts. Writes `staging/run/CREDENTIALS.local.json` (local only).
3. `npx tsx staging/startStaging.ts` : starts the process, waits for `/health`, prints the URLs (this computer, and the same-Wi-Fi address for phones).
4. `npx tsx staging/verifyStaging.ts` : isolation and smoke verification (must end with `0 failed`).

Open `http://localhost:4300/` on this computer. For a phone: join the same Wi-Fi as this computer, open the printed `http://<this-computer-ip>:4300/`. Windows may ask whether to allow Node.js through the firewall: allow **Private networks only**. This is plain HTTP on the local network (no tunnel, nothing is exposed to the internet). If you prefer not to open the firewall, test on this computer with the browser's device emulation instead and report that as emulation.

Test accounts are listed in `staging/run/CREDENTIALS.local.json` (one shared random test password). They are: `android.tester@staging.test` and `tablet.tester@staging.test` (progress in DSA, Final Test unlocked for Linked List), `iphone.tester@staging.test` and `student3@staging.test` (brand new: first-time setup), `dev@staging.test` (Developer) and `admin@staging.test` (Admin).

## Stop
`npx tsx staging/stopStaging.ts` stops only the recorded pid. The classic/production app is not involved.

## Cleanup
`npx tsx staging/stopStaging.ts && npx tsx staging/cleanupStaging.ts` : stops, empties `minova_test` (same guard as the suites) and deletes `backend/staging/run`.

## Rules while staging is up
- Do not run the browser suites or the Phase 1 regression: they empty `minova_test` (staging data disappears; seed again). The reverse is also true and was observed on 2026-11-13: the staging server's background grading workers pick up a test's queued answers and make grading tests fail. Every test that uses `minova_test` now REFUSES to start while the staging process in `staging/run/server.pid` is alive (guard in `tests/integration/testEnv.ts`). Stop staging before running tests.
- Treat the data as disposable: accounts, attempts and scores are test data only.
- Never put a real student's details into staging.
- If `verifyStaging.ts` ever reports a failure, stop staging and tell the maintainer.

## Evidence it is isolated (re-checked by `verifyStaging.ts`)
`/health` on the staging port; React at `/`, classic at `/classic`; only `@staging.test` users in the database; the production `.env` database differs from `minova_test`; `FRONTEND_MODE` absent from `backend/.env` and `.env.example`; a student is refused on the Developer API and a Developer is served; a brand-new student starts with no progress; the tutor chat is answered without a provider and the server log has no `outbound_blocked` line and no AI provider host.
