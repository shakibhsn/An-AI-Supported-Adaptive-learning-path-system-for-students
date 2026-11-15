# LearnSight React: production readiness (Final Stage D) and cutover plan (Final Stage E, NOT executed)

Date: 2026-11-12. Nothing in this document has been switched on. The classic frontend remains the default; the cutover below waits for the owner's explicit approval.

## 1. Readiness checks

| Area | Status | Evidence |
|---|---|---|
| Build | OK | `npm run build` (Vite 7, no source maps). Student bundle 505 KB (146 KB gzip) + CSS 41 KB (8 KB gzip); the Developer console (66 KB) and the practice-run exam (16 KB) are separate chunks loaded only for Developer / Admin accounts |
| Type safety | OK | `npm run typecheck` (TypeScript 5.9 strict): no errors |
| Unit tests | OK | `npm test`: 14 / 14 |
| Browser verification | OK | 10 suites, real Chromium at 1280 / 820 / 390 px against the real Express app and `minova_test`; light and dark contrast (WCAG AA) on every screen; no uncaught page errors |
| Secrets | OK | no key in the source or the build (checked for Google, Groq, OpenAI and xAI key formats: 0 matches); the only env variables the browser reads are `VITE_API_BASE` and `VITE_LEGACY_URL`, neither secret |
| AI providers | unchanged | Groq for the tutor, adaptive learning and Easy / Medium / Hard grading; Gemini only for Final Test grading (built, off). No suite contacted a provider: server-side calls go to fake hosts in a fetch stub that throws for any other host |
| Backend | unchanged | no file under `backend/src`, `backend/prisma` or `frontend/` changed after the Phase 1 freeze (2026-11-11); Phase 2 only added test files |
| Session / auth | same contract | JWT in the same localStorage key; expired session returns to sign-in; staff routed to the console, students kept out of it; the server authorises every call |
| Accessibility | checked | labelled controls, radio groups for options, dialogs with focus trap and focus return (the tab-switch question cannot be dismissed), live regions for save status and timers, AA contrast both themes |
| Integrity rules | server-side, unchanged | deadlines, saves, tab-switch rule, review gating and grading are decided by the backend; the React page only reports and displays |

## 2. Known limits (carry over to the cutover decision)

1. Coding questions in the Final Test cannot be answered in React (they exist only with `CODE_EXEC_PROVIDER=fake` in a development or test build; production serves none).
2. The Final Test was browser-tested in React on the `legacy` question source (MCQ + written) and with teacher review on the `bank` source (Batch 6 suite). A full student run on the production `bank` source with real published content should be part of the cutover rehearsal.
3. Gemini Final Test grading has not been exercised (switched off; needs your approval and verification). Its "being graded" view follows the server's contract.
4. Playwright's request routing does not deliver keepalive requests during a page unload, so the StudyGuard span closed by a refresh could not be observed in the suites (heartbeats still record the time; a real browser delivers it).
5. One run of the Batch 5b suite ended without a summary line (log not kept); three runs before and after it passed 77 / 77. Treated as an unexplained single incident, worth watching.

## 3. Cutover architecture (Stage E preparation; NOT activated)

**Option A, implemented and OFF by default** (`backend/src/app.ts`, about 15 lines, one block before the existing classic block): with BOTH `SERVE_FRONTEND=true` and `FRONTEND_MODE=react` (and the build present) the backend serves `frontend-react/dist` at "/", falls back to its `index.html` for every non-API GET (client-side routes), serves hashed `/assets` with a one-year immutable cache (a missing asset is a 404), and keeps the classic page at `/classic` (same origin, same login token, same logo assets). `/api` and `/health` are never shadowed; CORS is unchanged (same-origin POSTs are accepted, foreign origins still refused). Without `FRONTEND_MODE` nothing changes: the classic page is served exactly as before (verified in separate server processes); with the mode set but no build, it falls back to the classic page. **Rollback = unset `FRONTEND_MODE` and restart** (no database or API change is involved). Verified by `reactCutoverReal.minovaTest.ts` (37 / 37, real HTTP).

**Option B (separate static host + reverse proxy):** needs no backend change, but adds a second moving part (nginx or a CDN, SPA fallback, a proxy for `/api`, cache rules, a second place to roll back) and a second origin to secure unless the proxy keeps one origin. It makes sense only if the frontend must be deployed independently of the backend.

**Recommendation: Option A.** One process and one origin (no CORS change, one tunnel works as today), fully reversible by one variable, the classic page one click away at `/classic`, and the switch is covered by a test. Option B stays available if deployment needs ever separate the two.

**Steps after your approval:** (1) `npm run build` in `frontend-react`, record the checksum of `dist`; (2) rehearsal on a copy of the environment: Phase 1 regression + every React suite + one supervised student run of a real Final Test on the production `bank` source; (3) set `FRONTEND_MODE=react` next to `SERVE_FRONTEND=true`, restart; (4) smoke test as a student, a Developer and an Admin; (5) rollback: unset the variable and restart.

Not done and not to be done without approval: setting `FRONTEND_MODE`, replacing the default frontend, removing the classic routing, deleting `frontend/`, the Phase 1 deliverables or any backup.
