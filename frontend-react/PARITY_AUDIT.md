# LearnSight React: parity audit (Final Stage A)

Date: 2026-11-12. Reference: the frozen Phase 1 frontend `../frontend/index.html` (21 screens). Method: (1) every classic screen mapped to its React route and the browser suite that verifies it; (2) an automated comparison of every backend endpoint the classic page calls against every endpoint the React app calls (path parameters normalised); (3) each difference traced to the classic code's own gating.

## 1. Screens (21 of 21 migrated)

| Classic screen | React route | Verified by |
|---|---|---|
| s01 Login / sign up | `/login` | reactPhase2Browser |
| s02 Student Overview | `/` | reactPhase2Browser, reactBatch1Browser |
| s03 Course page | `/courses/:code`, `/course` | reactBatch2Browser |
| s20 My Courses | `/courses` | reactBatch2Browser |
| s09 Learning Materials | `/materials` | reactPhase2Browser, reactBatch1Browser |
| s13 Progress hub | `/progress` | reactBatch2Browser |
| s14 Profile | `/profile` | reactBatch2Browser |
| s15 to s18 Onboarding | `/welcome`, `/onboarding/courses`, `/onboarding/diagnostic`, `/onboarding/ready` | reactBatch3Browser |
| screen_diag Diagnostic | `/diagnostic/:code` | reactBatch3Browser |
| s06 Diagnostic results | `/diagnostic/:code/result` | reactBatch3Browser |
| s07 Learning Gaps | `/gaps` | reactBatch3Browser |
| s08 AI Study Plan | `/study-plan` | reactBatch3Browser |
| screen_practice Adaptive practice | `/practice/:topicId` | reactBatch4Browser |
| s11 Follow-up quiz | `/follow-up/:code` | reactBatch4Browser |
| s12 Before / after | `/follow-up/:code/result` | reactBatch4Browser |
| s19 Assessments hub | `/assessments` | reactBatch5aBrowser, reactBatch5cBrowser |
| screen_assess Easy / Medium / Hard + review | `/assessments/:topicId` | reactBatch5aBrowser |
| screen_assess Topic Final Test (card, exam, result, pending, review) | `/assessments/:topicId` card, `/final-test/:attemptId`, `/final-test/:attemptId/review` | reactBatch5bBrowser |
| Testing sessions (student side) | hub, topic page, `/testing/assessment/:overrideId` | reactBatch5cBrowser |
| sDev Developer console (10 sections) + practice run | `/dev`, `/dev/exam/:mode/:attemptId` | reactBatch6Browser |
| Floating AI Assistant, StudyGuard, dark mode | everywhere | reactPhase2Browser, reactBatch1Browser and every later suite |

## 2. Endpoints

The classic page calls 94 distinct endpoint shapes, React calls 81 (React needs fewer because a few classic calls were duplicates or polling variants). Every classic endpoint not called by React:

| Classic endpoint(s) | Why React does not call it | Reachable in the classic app? |
|---|---|---|
| `/grading/jobs/:id/review`, `/grading/jobs/:id/requeue`, `/question-bank/versions` | Called by React too; the path is built from a variable (`/grading/jobs/${id}/${kind}`), so the text comparison misses it | yes, and migrated |
| `/assessment-attempts/:id`, `.../answer`, `.../tab-warning`, `.../visibility` | The TIMED Easy / Medium / Hard path. The backend hard-codes Topic Assessments as untimed (`timedAssessmentEnabled()` returns false; the environment variable is ignored by design), so this code never runs | **no** |
| `/dev/exam/topics/:id/preview`, `.../override`, `.../attempts`, `/dev/exam/attempts/:id/autofill`, `.../expire-now` | Developer test tools inside a student's topic page. The classic app routes every Developer / Admin account to the Developer console only (`cxRoute`), so a Developer never sees a topic page; the panel exists for the retired `__LEGACY_STUDENT_UI__` test flag | **no** |
| `/course-exams/:code/attempts`, `/testing-sessions/:id/attempts` | The official Course Final Exam start and a COURSE_EXAM testing session start. The classic app switched the student card off (`window.__COURSE_EXAM_CARD__` is never set: "every topic has its own Final Test") and hides COURSE_EXAM sessions | **no** (the Developer practice run of the same engine IS migrated) |
| `/exam-attempts/:id/code/run`, `.../code/submit`, `.../code/:questionId` | Coding questions in the Final Test | only with `CODE_EXEC_PROVIDER=fake` in a development or test build; production resolves to `none` and never serves a coding question |

**Result:** the only reachable classic feature not migrated is answering a coding question in a development / test build. In React such a question shows a plain notice and scores 0 unless submitted in the classic app.

## 3. Behaviour that intentionally differs (improvements, all tested)

- Every finished attempt (diagnostic, assessment, Final Test, testing session) has its own address, so a refresh keeps the screen; the classic single-page app went back to the dashboard.
- Unsent Easy / Medium / Hard answers are kept on the device during an attempt (the backend saves nothing until submit).
- Practice: "Complete Practice Session" waits until every answer is saved and says so if one could not be.
- The follow-up header shows the real question count (the classic page said "5 Questions Total" for every course); the before / after badges follow the real averages and "Gap Successfully Remediated" is only shown when every topic is mastered.
- The Final Test sends answers that were blocked while the "continue?" question was open again afterwards; the classic page did not.
- The AI study plan is kept for the session with a "Regenerate" button (the classic app asked the AI again on every visit).
- The diagnostic's "Mark for Review" shows a visible flag (the classic app showed an alert); the classic page's static "Remaining 14:20" text (not a real timer) is not reproduced.
- Prompts (`window.prompt`) and alerts in the classic Developer console are inline forms and messages.

## 4. Rules preserved (checked in the suites against the database)

Easy 80% unlocks Medium, Medium 85% unlocks Hard; the Final Test pass mark, attempts, cooldown, review gating, tab-switch rule (first leave asks, second submits) and server deadline are the backend's; StudyGuard spans as in the classic app (QUIZ / PRACTICE / MATERIAL_VIEW; none for the Final Test); the assistant is hidden during every quiz, exam and setup; testing sessions change nothing official; Groq for the tutor, adaptive learning and Easy / Medium / Hard grading, Gemini only for Final Test grading (built, switched off, never called in any suite); no key in the browser.
