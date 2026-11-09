# Public demo through ngrok - exact setup (PREPARED; nothing here has been applied)

## How it works
The Developer and every student open the SAME public address. The backend serves the one-page frontend at `/` and the API under `/api` on that address, so there is one origin: no CORS, no second tunnel, no change to the page's address detection (outside localhost it already calls `<origin>/api`). Logins are bearer tokens kept per browser (never cookies), every permission is checked on the server, and nothing about authorization is stored client-side.

## Required server settings (backend/.env) - needs your approval, then a backend restart
| Variable | Value | Why |
|---|---|---|
| `SERVE_FRONTEND` | `true` | serves `index.html` at `/` and accepts same-origin requests from the public address |
| `TRUST_PROXY` | `1` | ngrok forwards the real client address; without it every visitor looks like ONE address and the per-IP limits (20 logins per 15 min, 200 requests per minute) throttle the whole class (verified by the test) |
Leave everything else as is. `FRONTEND_ORIGIN` is not needed in this mode.

## Run
1. Backend running on port 4000 (as now).
2. `ngrok http 4000` -> a public `https://<name>.ngrok-free.app` address.
3. Developer opens that address in browser A and logs in; students open it on their own devices/browsers. (The page adds the `ngrok-skip-browser-warning` header automatically so ngrok's free-plan interstitial does not break API calls.)
4. **One login per browser profile.** The token is stored per browser origin, so two accounts in the same browser profile would overwrite each other. Use different browsers/devices, or a private window for the second account.

## Developer workflow (existing Developer console -> Testing sessions)
1. Search the directory by Student ID, name or email; tick the student(s) (selection survives new searches; paged lists).
2. Tick topics, levels (Easy/Medium/Hard) and/or the Course Final Exam; choose how long access lasts; write a reason.
3. "Review and confirm": check each student's name, Student ID and email, the scope, expiry and grant count; tick the confirmation; press "Grant testing access".
4. The result table shows, per student: granted / already active / failed with the reason. Granted students leave the selection.
5. Monitor: counts by state (Not started, Testing now, Grading, Completed, Expired, Revoked), filters (state, level, assessment type, student), each grant's attempts and results, Student history, Revoke.
6. The student logs in with their own account, sees "Testing session: ... Not counted", and takes it. Official mastery, progression, achievements, eligibility and analytics are never touched.

## Verified here (on the test database) and not verified
Verified by `tests/v2/ngrokStyleE2e.minovaTest.ts`: real logins, a non-localhost public host name, the API serving the page, TRUST_PROXY behind a proxy, three simultaneous browser sessions (Developer + two students) that never overwrite each other, concurrent attempts, cross-student access refused (404), foreign origins still refused, no AI call.
NOT verified: an actual ngrok tunnel (cannot be started in the test environment), HTTPS, and the free plan's interstitial behaviour.
