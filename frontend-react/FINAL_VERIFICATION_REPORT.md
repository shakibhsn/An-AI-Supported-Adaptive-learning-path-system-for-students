# LearnSight React: final verification before cutover (2026-11-12)

Production cutover is NOT approved and NOT done. The classic frontend is still the default. Everything below was run; nothing is assumed.

## Stage C: regression and re-runs

| Check | Result |
|---|---|
| Phase 1 regression (89 entries, same names and order as the Phase 1 run), first run after Phase 2 | **89 / 89 pass, 0 skipped, 3,429 assertions** (identical to Phase 1, suite by suite) |
| Same regression re-run on the FINAL code (after the backend switch and the UI fixes) | **88 / 89 pass, 0 skipped, 3,428 assertions; 1 failure: `v2:tailwind-offline` (49 passed, 1 failed)** |
| The failure | "the embedded CSS is up to date with the classes in index.html". Cause: `frontend/index.html` was edited after the Phase 1 freeze (logo image and wordmark styling, new `frontend/assets/`, mtime 21:39 today), not by this work (my runs never write to `frontend/`). The frozen Phase 1 copy in `deliverables/phase1/` is intact. Fix, for you to run when you approve the logo change: `npm run build:css` in `frontend/`. I did not touch `frontend/` (it is frozen) |
| Mutation check (23 deliberate defects) and migration check (90 assertions) | 23 / 23 caught; 90 / 90 |
| Backend and React typecheck, vitest | no errors; 14 / 14 |
| React browser suites on the final lazy-loaded build | Phase 2 94, Batch 1 96, Batch 2 157, Batch 3 83, Batch 4 62, Batch 5a 66, Batch 5b 77, Batch 5c 38, Batch 6 75 = **748 / 748** |
| New: Stage B visual sweep | **968 / 968** |
| New: cutover verification over real HTTP | **37 / 37** |
| Final Test suite (5b) | passed 77 / 77 in every run (7 runs today); complete logs of the final run are in `deliverables/phase2/stageC/logs/`. The one earlier run that ended without a summary line was not reproduced; its log was not kept |
| Lazy loading | no regression: all suites above ran on the lazy build; students never download the Developer console |

Logs: `deliverables/phase2/stageC/` (regression table, one full log per suite).

## Stage B: visual review (all screens)

32 screen states (the 21 classic screens and their quiz, result, review and error states, 10 Developer sections, the exam runner, 404) x desktop / tablet / mobile x light / dark = 192 renders, each checked for horizontal overflow, WCAG AA text contrast, layout shift, an accessible name on every control, a page heading, links that point at real routes, uncaught and console errors; I also looked at screenshots of the dashboard, assessments, Final Test result (mobile), progress (tablet), question bank (dark) and the testing console (mobile, dark). Genuine problems found and fixed:

1. Progress page: layout shift 0.27 to 0.42 on tablet and mobile, because its sections arrived one after another. It now shows one loading block and then every section at once.
2. Five screens had no page heading (Materials, diagnostic quiz, practice, follow-up, Easy / Medium / Hard quiz); each now has one for screen readers.
3. Earlier in Batches 4 to 6 (same method): dark-mode contrast gaps in status, testing-session and console colours.

Observations kept as in the classic app (not changed): "Current Target Gap" on Progress names the weakest topic even when every topic is mastered; the Ask AI button floats over content at the bottom of long pages.

## Remaining limitations

- **Coding questions in the Final Test** cannot be answered in React. They exist only when `CODE_EXEC_PROVIDER=fake` in a development or test build; production resolves to `none` and never serves one. In React such a question shows a plain notice and scores 0. This is the only reachable classic feature not migrated (see `PARITY_AUDIT.md`).
- Gemini Final Test grading is built but switched off and was never called; its "being graded" view follows the server's contract and was not exercised against a real provider.
- The Final Test was browser-tested on the `legacy` question source, and teacher review on the `bank` source; a supervised student run on real published content belongs in the cutover rehearsal.

## StudyGuard findings (real browser over a real socket)

The earlier suites route `/api` through Playwright, which drops keepalive requests sent during a page unload. The new suite serves the built app from the real Express app and talks to it over genuine HTTP. Result: practice and diagnostic spans start; navigating inside the app, a reload, leaving the page and closing the tab all close the span with its real duration; a reload starts exactly one new span; no span is left open. The earlier limitation was a test-harness artefact, not an app defect.

## Permissions and isolation

Server: the Developer API refuses a student (403 / 404), serves a Developer and an Admin; the audit trail is Admin-and-Developer only; the admin-only verifier exception is refused to a Developer; a student cannot grant testing access; another student cannot use someone else's testing session. Browser: Developer and Admin land on the console; a student who opens /dev is sent to the dashboard. Testing attempts: in the 5c suite no official assessment attempt, exam attempt, mastery change or Final Test result is created, and Medium and the Final Test stay locked.

## AI integration

Server-side, written-answer grading ran the real code against a fake Groq host inside a fetch stub that throws for any other host; Gemini was never called (0 calls in every suite); the browser tests mock the AI endpoints; no key appears in the source or the build (strict key-format scan: 0 matches); the browser reads only `VITE_API_BASE` and `VITE_LEGACY_URL`. The recommended-books lookup (Open Library, an outside catalogue, not an AI provider) is mocked in the suites.

## Option A versus B

See `PRODUCTION_READINESS.md` section 3. Recommendation: Option A. It is implemented, OFF by default, verified in separate server processes, and rolled back by unsetting one variable; the classic page stays at `/classic`.

## Rollback

Before cutover nothing needs rolling back. After cutover: unset `FRONTEND_MODE` and restart the backend; the classic page is then served at "/" again. No database or API change is involved. Phase 1 (`deliverables/phase1/`), the legacy backup (`backups/frontend-legacy-2026-11-11/`) and checkpoints 1 to 5 are preserved untouched.

## Remaining risks

1. `frontend/index.html` differs from the frozen Phase 1 copy (logo edit, CSS not rebuilt): decide whether Phase 1 should be re-frozen after `npm run build:css`.
2. Real-content Final Test run on the production source, not yet done.
3. Gemini grading unverified (needs your approval).
4. Free-tier and rate limits of the AI providers under a real class load were not tested (no provider is contacted in any suite).
5. Visual review used generated data and screenshots on one browser engine (Chromium).
