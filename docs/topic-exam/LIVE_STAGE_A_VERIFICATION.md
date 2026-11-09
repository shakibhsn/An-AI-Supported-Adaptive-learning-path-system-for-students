# Live Stage A verification (v2 is ACTIVE on studyguard since 2026-11-07 16:38 UTC)

UI correction (2026-11-07, later): a Developer/Admin now gets their own **Developer console** (own screen, header badge, navigation; the student navigation is hidden) and the old per-topic "Full Topic Exam" card is retired from the Student Panel. There is ONE "<COURSE> Course Final Exam" section per configured course, directly below its topic list.

Server status: backend restarted with the six approved settings; health 200; `v2.worker_started` (concurrency 2); v2 routes answer 401 without login; no key in the log. The checks below need real logins that only the account owners can perform (the assistant never logs in as anyone or reads passwords). The frontend is a static file: **reload the page (Ctrl+F5)** to pick up the new interface; the backend needs one restart to return the new `role` field from `/auth/me`.

## Owner steps (about 10 minutes)
**A. Developer (`devtest@uiu.ac.bd`)**
1. Open http://localhost:3000 and log in. You should land on the **Developer console** (header badge "Developer console", left navigation: Overview, Coverage and readiness, Question bank, Verification queue, Courses topics and exam, Grading and AI status, Practice run, Testing sessions, Audit logs; no student navigation).
2. Overview shows four status cards (question bank, course final exam, grading and AI, testing sessions) and recent audit entries. Click each of the nine items once; none should show an error message.
3. Testing sessions: choose "Topic assessment", enter a real pilot student's email, pick a topic and level Easy, write a reason (10+ characters), press "Grant testing session". Confirm "Testing session granted" and the row (you cannot grant to yourself).
**B. Pilot student (their own login, a different account)**
4. Log in -> course -> Assessments. Topics show only Easy / Medium / Hard (no per-topic Final Exam). Confirm the card "Testing session: Easy assessment - <topic>" saying it does not unlock any level. (A "<COURSE> Course Final Exam" section appears below the topics only for a course whose exam is configured and enabled.)
5. Start the testing session; the banner says "this attempt is not counted". Submit; the result says testing / "Not counted".
6. Open the topic: Medium and Hard must still be locked.
**C. Another student (third, role-less account)**
7. Assessments: no Developer interface, no testing-session card. (Typing #sDev in the address returns to the student dashboard.)
**D. Developer again**
8. Testing sessions -> the grant shows 1 of N used; History lists the attempt and the grant event. Optionally Revoke.

## Then run the read-only verifier
`cd backend && node scripts/verifyLivePilot.cjs --baseline="<scratchpad>/baseline_before_activation.json" --log="<backend log file>" --student=<pilot student email>`

## Rollback
`node scripts/activateV2Config.cjs --restore="E:\trimester 12\fydp 2\env-backups\env__2026-11-07T16-38-32-414Z.bak" --approved-activation`, then restart the backend. For the UI change, restore `frontend/index.html` from the scratchpad copy `index.html.before-dev-console` if ever needed.
