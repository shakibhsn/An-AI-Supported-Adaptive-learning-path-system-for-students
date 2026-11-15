# 30-student load test (2026-11-12)

Controlled simulation: 30 dedicated test accounts, isolated `minova_test` database, the REAL backend as a separate process with PRODUCTION rate limits (nothing raised) and a real PostgreSQL pool, real HTTP. Script: `backend/tests/load/thirtyStudents.minovaTest.ts`; raw results and full logs in this folder.

## What each student did (all 30 at the same time)
Login, dashboard data (me, courses, progress, summary, focus, activity), course / topic / materials / gaps / path navigation, a StudyGuard span (start, heartbeat, end), the diagnostic, practice, three tutor-chat messages, the Easy assessment (all 30 submit at the same instant, every submit sent TWICE at once), and a Final Test (start, six autosaves, all 30 submit at the same instant). 1,140 requests in about 15 seconds.

## Result: 23 / 23 checks pass (default configuration)
- **No lost submission, no double grading:** exactly one graded Easy assessment and one completed Final Test per student; each duplicate submit got a clean 200 / 409; one mastery row per student (mastery not blended twice).
- **Correct scores:** every assessment and Final Test scored 100% from the student's own answers; every autosaved answer was stored; no written answer landed on another student's attempt.
- **No cross-user leakage:** 120 probes (each student asking for another student's assessment, review, exam and result) all returned 404.
- **StudyGuard:** 30 page-started spans, all closed with a duration.
- **Errors:** 0 server errors (5xx), 0 network errors, 0 error-level server log lines, 0 rate-limit (429) responses at this load, database connections peaked at 10 and the watcher never failed a query.
- **Latency (95th percentile):** every endpoint except login is under 1 s (slowest: Final Test start, 0.8 s; assessment submit 0.7 s; exam submit 0.55 s; the other reads 0.15 to 0.4 s).

## One real bottleneck: simultaneous logins
Password checking is CPU-bound (bcrypt, cost 12, in a worker pool). When all 30 sign in within the same second the last one waits:

| `PASSWORD_WORKERS` | slowest of 30 simultaneous logins |
|---|---|
| 2 | 17.4 s |
| 4 (default on this 8-thread laptop) | 9.5 s |
| 7 (CPUs - 1) | 5.9 s |

All logins succeeded in every case; this is a wait, not a failure, and a real class rarely signs in within one second. Application code was not changed. **Recommendation:** set `PASSWORD_WORKERS` to the number of CPU cores minus one on the server (a documented setting, no code change); switching the library to a native bcrypt build would make hashing about 3 to 4 times faster but is a dependency change that needs your approval.

## Simulated AI only
The server's tutor and grading base URL pointed at a LOCAL fake provider (a plain HTTP server in the test process, 40 to 100 ms per answer, 28 grading requests received). The server process also ran with an outbound-network guard that answers the Open Library book lookup locally and refuses every other outside host: no outbound request was attempted (checked in the server log), so no real Groq, Gemini or other internet request was possible. **These are simulated-provider results. Real Groq and Gemini capacity, free-tier limits and latency have NOT been verified** and nothing here says anything about them.

## Found while testing
The tutor chat calls Open Library for recommended books. In the first run (before the guard) that outside lookup made the chat's 95th percentile 5.3 s; with it answered locally the chat is 0.35 s. In production, a slow Open Library response slows the tutor reply (the lookup is cached per query); worth keeping in mind, not changed.

## Not covered
Browser-level load (30 real browsers), a real provider under load, and network latency between a class and the server (everything ran on one machine, so client and server competed for CPU).
