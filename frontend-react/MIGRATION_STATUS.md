# LearnSight React migration: status and exact continuation list

> **Modular refactor (2026-11-13):** feature-based structure with public APIs per feature, a service layer for every HTTP call, lazy routes and Error Boundaries; see `docs/ARCHITECTURE.md`, `docs/FEATURE_MAP.md`, `deliverables/phase2/REFACTOR_REPORT.md` and checkpoint 10. `npm run arch` enforces the rules.
>
> **Stage E (2026-11-13):** isolated staging, two hardening fixes, an API-client root-cause fix (interrupted response bodies), WebKit and touch-emulation passes and a focused first-time-setup layout are done; see `deliverables/phase2/STAGE_E_REPORT.md` and checkpoint 8. Real-device testing is pending the owner. Cutover is still NOT done.
>
> **Stage D (2026-11-13):** the full visual redesign is done and verified. See `deliverables/phase2/STAGE_D_FINAL_REPORT.md` and checkpoint 7. Suite counts in the table below date from checkpoint 6 and are superseded by that report. Cutover is still NOT done and needs explicit approval.

Checkpoint 6, 2026-11-12. All six batches are done (every classic screen is migrated) and Final Stages A to D are written up (FINAL_VERIFICATION_REPORT.md, PARITY_AUDIT.md, PRODUCTION_READINESS.md). The Phase 1 frontend (`../frontend`, frozen as `../deliverables/phase1/`) is the approved reference and stays the default. Nothing was switched to React; the cutover (Final Stage E) waits for the owner's explicit approval.

## Verified at this checkpoint (all run, none assumed)

| Check | Result |
|---|---|
| `npm run typecheck` (TypeScript 5.9, strict) | no errors |
| `npm test` (vitest: StudyGuard tracker, display helpers, YouTube embed rules) | 14 / 14 |
| `npm run build` (Vite 7) | OK |
| Browser suite `reactPhase2Browser` (login, sign up, session, role gate, dashboard, materials, Current Topic, assistant) | 94 / 94 |
| Browser suite `reactBatch1Browser` (dashboard gaps, player + StudyGuard, books, `?material=`, assistant context, shell, dark mode) | 96 / 96 |
| Browser suite `reactBatch2Browser` (My Courses, Course, Progress, Profile) | 157 / 157 |
| Browser suite `reactBatch3Browser` (first-time setup, diagnostic, results, gaps, AI study plan, AI pick, assistant rule) | 83 / 83 |
| Browser suite `reactBatch4Browser` (adaptive practice, exactly-once saving incl. a failed save, adaptation to EASY, follow-up, before / after) | 62 / 62 |
| Browser suite `reactBatch5aBrowser` (Assessments hub, levels and unlock rules, resume, quiz, grading incl. AI-marked and keyword-fallback answers, result, review) | 66 / 66 |
| Browser suite `reactBatch5bBrowser` (Topic Final Test: card states, rules, autosave, refresh, first and second tab leave, submit, not passed / passed, review gating, deadline, waiting for a teacher) | 77 / 77 |
| Browser suite `reactBatch5cBrowser` (Developer-granted testing sessions: hub, level, Final Test, isolation from official data) | 38 / 38 |
| Browser suite `reactBatch6Browser` (Developer console: routing, overview, question bank lifecycle with two reviewers, readiness, configuration, Teacher Review of a real Final Test, grading queue, testing access with identity confirmation / monitor / revoke / extend / history, practice run, audit) | 75 / 75 |
| All suites: real Chromium at 1280, 820 and 390 px, the real Express backend, the isolated `minova_test` database. In the browser the AI endpoints, Open Library and the YouTube API are mocked; on the server, written-answer grading runs the real code against a FAKE Groq host (a fetch stub; any other host throws), so no provider is contacted and Gemini is never reached | |
| Phase 1 `frontend/index.html` and its 533 sibling files unchanged; Phase 1 ZIP checksum OK; legacy backup checksums OK | verified at each checkpoint |

## Screen map

| Phase 1 screen | State in React |
|---|---|
| s01 Login / sign up | **Migrated** |
| s02 Student Overview | **Migrated:** introduction card, three-course preview with weak-topic line and status, Learning Summary, Current Learning Target, Recent Learning Activity, onboarding notice |
| s09 Learning Materials | **Migrated:** course tabs, Current Topic selector, language filter, completion, activity logging, grouped resources, embedded YouTube player with StudyGuard, recommended books, `?material=` highlight / focus / "no longer available" message. "AI pick" badge from the AI Study Plan. "Practice <topic>" opens the migrated adaptive practice |
| Floating AI Assistant | **Migrated** (header chip and floating button, context follows the weak topic, the chosen topic and quick prompts; hidden during the diagnostic, practice, follow-up, assessments and the Final Test, as in the classic app) |
| StudyGuard | **Migrated** (tracker + embedded-player span, tab-visibility and playback pause, unload flush; QUIZ span on the diagnostic, the follow-up and Easy / Medium / Hard, PRACTICE span on practice; the Final Test starts no span, exactly as the classic app) |
| s20 My Courses | **Migrated** (search, status filter, empty state, shared card) |
| s03 Course page | **Migrated** (header with accent, quick links incl. Assessments and Learning Path & Gaps in-app, Current Learning Target, Adaptive Learning with every state, topic list) |
| s13 Progress hub | **Migrated** (stats, proficiency, mastery map, improvement, path history, learning profile, insights, on-demand AI analysis) |
| s14 Profile | **Migrated** (account, edit name, change password, summary, course progress, topic mastery, focus, insights, learning time, improvement, day-grouped activity, logout) |
| Dark mode | **Migrated** (same storage key as the classic app; contrast checked in both modes on every migrated screen) |
| s15 to s18 Onboarding | **Migrated** (`/welcome`, `/onboarding/courses`, `/onboarding/diagnostic`, `/onboarding/ready`) |
| screen_diag Diagnostic, s06 results, s07 gaps, s08 AI Study Plan | **Migrated** (Batch 3; see the Batch 3 suite) |
| screen_practice, s11 follow-up, s12 before / after | **Migrated** (Batch 4; see the Batch 4 suite) |
| s19 Assessments hub | **Migrated** (`/assessments?course=`): diagnostic (take / retake), every topic's best Easy / Medium / Hard, follow-up, Developer-granted testing sessions of the course. The course-wide Course Final Exam card is NOT shown to students, exactly as in the classic app (its student card is switched off there: every topic has its own Final Test) |
| screen_assess Easy / Medium / Hard | **Migrated** (`/assessments/:topicId?course=`): levels with the server's thresholds (Easy 80% unlocks Medium, Medium 85% unlocks Hard), resume of an attempt in progress with the same questions, the quiz (MCQ and written answers), one submit only, result (below threshold / unlocked), subtopic breakdown, the read-only answer review (status, correct answer, explanation, marks, AI feedback, keyword-fallback label, key points, unverified worked solution, mastery before -> after, next step), "Review last attempt", the finished attempt in the address. Improvement: unsent answers are kept on the device during an attempt (the backend saves nothing until submit, so a refresh used to lose them). The classic timed-assessment code path is not ported: the backend hard-codes Topic Assessments as untimed (`timedAssessmentEnabled()` returns false), so it can never run |
| Topic Final Test (the Full Topic Exam) | **Migrated** (card on the topic page + `/final-test/:attemptId`): locked with prerequisites / unlocked with the planned questions, minutes and attempts / start / resume / pending / blocked (passed, no attempts, cooldown) / last result; rules dialog with acknowledgement; the exam with the SERVER's timer, autosave (MCQ at once, text after 0.7 s, newer revision wins, retries), clear answer, chips, refresh resumes the same attempt and is not a tab switch, first tab leave -> the "continue?" question that cannot be dismissed (saves blocked meanwhile and re-sent afterwards), second leave -> submitted at once, deadline -> waits for the server's own result, submit confirmation; result (not scored / not passed with tips, attempts and review gate / passed with the achievement), "waiting for a teacher" and "being graded" views with the queue and re-checks, per-question AI feedback, recommendations with material links, the gated review with instructor-verified / unverified labels |
| Testing sessions (student side) | **Migrated**: hub cards, "Unlocked for testing - not counted" on the granted level, the Final Test testing box, the testing assessment (`/testing/assessment/:overrideId`, result "for information only"), and the Final Test testing session on the real exam engine with its banner. Verified to change nothing official |
| sDev Developer console | **Migrated** (`/dev`, Batch 6): Developer / Admin accounts land there and the student screens send them there (as in the classic app); 10 sections: overview, coverage and readiness, question bank (create, edit a draft in place or save a new version, preview with code blocks, details, review history, version history, verify with the checklist, admin exception, verify solution, outline, publish, unpublish, archive), verification queue, course exam configuration with the server report, grading and AI status with settle / re-grade, Final Test Teacher Review, practice run on the course-exam engine (`/dev/exam/practice/:id`), testing access (directory, exact scope, identity confirmation, batch grant, monitor, revoke, extend, student history, quick grant and per-grant history), audit trail. The classic `window.prompt` dialogs are inline forms. Loaded on demand (students never download it). The topic-page Developer exam tools are not ported: the classic app never shows them to a Developer (see PARITY_AUDIT.md) |

## Known gaps and limits (all stated, none hidden)

- **Coding questions in the Final Test** are not answerable in React. They exist only when `CODE_EXEC_PROVIDER=fake` in a development or test build (production resolves to `none`, so no coding question is ever served there); the exam shows a plain notice for such a question. This is the only reachable classic feature not migrated (PARITY_AUDIT.md).
- **Final Test question source:** the Batch 5b suite runs the Final Test on the `legacy` practice-question pool so it can cover multiple-choice and written questions; the production `bank` source (written questions from the Developer question bank) uses the same screens and is covered end to end by the existing `finalTestBrowser.minovaTest.ts` against the classic page. A React run on the bank source is part of Final Stage C.
- **Gemini Final Test grading** (`FINAL_TEST_GRADING_PROVIDER=gemini`) was not exercised: it is built but switched off and needs your approval and verification. The "being graded" queue view is implemented from the server's contract; the "waiting for a teacher" view (review_only) is tested.
- **StudyGuard unload flush through the test harness:** Playwright's request routing (which every suite uses for `/api`) does not deliver keepalive requests sent during a page unload (measured: 0 of 2 routed vs 2 of 2 sent straight to a server), so the span closed by a refresh cannot be observed in these suites; its time is still recorded by the 20-second heartbeats. The real browser delivers it.
- Phase 1's dark mode still has some leftover purple surface colours from before the orange palette (not fixed: Phase 1 is frozen). React uses an orange dark theme, so the two differ slightly in dark mode.
- The Adaptive Learning card calls the real `/ai/advisor` endpoint in production use; the tests answer it with a mock, so the real provider response shape was verified against the backend controller and the Phase 1 renderer, not against a live provider.
- Shared pieces: one question navigator and answer list (`components/shared/Quiz.tsx`) for the diagnostic, practice, follow-up and Final Test; one Easy / Medium / Hard screen (`features/assessments/AssessmentQuiz.tsx`) for official and testing attempts; one review card for the assessment and Final Test reviews; one accessible dialog (`components/ui/dialog.tsx`).

## Next

All batches are done. Final Stages: A parity audit (`PARITY_AUDIT.md`), D production readiness and the cutover plan (`PRODUCTION_READINESS.md`), C the full Phase 1 regression re-run after Phase 2, B the visual review. E, the cutover, waits for the owner's explicit approval.

## Rules to keep while migrating

- One screen at a time: port, add a browser test against the real backend, keep the Phase 1 test for the same screen passing, then link it from the shell.
- Never edit `../frontend`, `../deliverables/phase1/` or `../backups/`.
- Reuse the shared pieces (`lib/api`, `AuthContext`, `CoursesContext`, `components/ui`, `components/shared`, the theme tokens). No one-off colours; primary orange fills carry dark text.
- No API-contract change without a backward-compatible plan; no key in the browser.
