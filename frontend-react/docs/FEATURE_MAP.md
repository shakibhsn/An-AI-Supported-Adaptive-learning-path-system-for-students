# LearnSight React: feature map (21 screens)

Screen numbers are the classic (Phase 1) screen ids. Paths are relative to `frontend-react/src`. "Uses" lists the important cross-module dependencies (always through a public API or `services/`).

| # | Screen | Route(s) | Page module | Feature folder | Uses |
|---|---|---|---|---|---|
| 1 | s01 Login / sign up | `/login` | `features/auth/pages/LoginPage.tsx` | auth | `authApi`, `services/auth/signInFlag`, `config/app` |
| 2 | s02 Student Overview (dashboard) | `/` | `features/dashboard/pages/DashboardPage.tsx` | dashboard | courses (`useCoursesWithProgress`), adaptive-learning (`CurrentLearningTarget`), progress (`RecentActivity`), `learnerApi` |
| 3 | s03 Course page | `/courses/:code`, `/course` (redirect) | `features/courses/pages/CoursePage.tsx` | courses | adaptive-learning (`AdaptiveCard`, `CurrentLearningTarget`), `learnerApi` |
| 4 | Diagnostic quiz | `/diagnostic`, `/diagnostic/:code` | `features/diagnostic/pages/DiagnosticPage.tsx` | diagnostic | `diagnosticApi`, learning-session, ai-assistant (hide during quiz), StudyGuard |
| 5 | s06 Diagnostic results | `/diagnostic/:code/result` | `features/diagnostic/pages/DiagnosticResultPage.tsx` | diagnostic | learning-session, `learnerApi.generateLearningPath` |
| 6 | s07 Learning gaps | `/gaps` | `features/learning-gaps/pages/GapsPage.tsx` | learning-gaps | `learnerApi.getGaps` |
| 7 | s08 AI Study Plan | `/study-plan` | `features/study-plan/pages/StudyPlanPage.tsx` | study-plan | `studyPlanApi`, `learnerApi`, learning-session |
| 8 | s09 Learning Materials | `/materials` | `features/materials/pages/MaterialsPage.tsx` | materials | `materialsApi`, YouTube player + StudyGuard, Current Topic selector (`TopicCombobox`), books, ai-assistant target |
| 9 | Adaptive practice | `/practice/:topicId` | `features/practice/pages/PracticePage.tsx` | practice | `practiceApi`, ai-assistant, StudyGuard |
| 10 | s11 Follow-up quiz | `/follow-up`, `/follow-up/:code` | `features/practice/pages/FollowUpPage.tsx` | practice | `practiceApi`, learning-session |
| 11 | s12 Before / after | `/follow-up/:code/result` | `features/practice/pages/FollowUpResultPage.tsx` | practice | learning-session |
| 12 | s13 Progress hub | `/progress` | `features/progress/pages/ProgressPage.tsx` | progress | `learnerApi`, `progressApi` (AI insight), shared `MasteryMapGrid`, `InsightsAndImprovement` |
| 13 | s14 Profile | `/profile` | `features/profile/pages/ProfilePage.tsx` | profile | auth (`authApi`, `useAuth`), courses, adaptive-learning, progress (`RecentActivity`), `learnerApi` |
| 14 | s15 Welcome | `/welcome` | `features/onboarding/pages/OnboardingPages.tsx` (`WelcomePage`) | onboarding | first-time setup (step indicator) |
| 15 | s16 Choose courses | `/onboarding/courses` | same file (`ChooseCoursesPage`) | onboarding | courses (`addCoursesFor`) |
| 16 | s17 Onboarding diagnostic | `/onboarding/diagnostic` | same file (`OnboardingDiagnosticPage`) | onboarding | diagnostic (`DiagnosticIntroCard`), learning-session |
| 17 | s18 Ready | `/onboarding/ready` | same file (`OnboardingReadyPage`) | onboarding | learning-session |
| 18 | s19 Assessments hub | `/assessments` | `features/assessments/pages/AssessmentsHubPage.tsx` | assessments | `assessmentApi`, `learnerApi`, testing (`HubTestingCards`) |
| 19 | s20 My Courses | `/courses` | `features/courses/pages/MyCoursesPage.tsx` | courses | shared `CourseCard` (React Bits spotlight) |
| 20 | Topic assessments + Topic Final Test | `/assessments/:topicId`; `/final-test/:attemptId`, `/final-test/:attemptId/review`; `/testing/assessment/:overrideId` | `features/assessments/pages/TopicAssessmentPage.tsx`; `features/final-test/pages/FinalTestPage.tsx`; `features/testing/pages/TestingAssessmentPage.tsx` | assessments, final-test, testing | `assessmentApi`; final-test (`FinalTestCard` below the levels, `useFinalTestEngine`: timer, autosave, tab rule, submit; `FinalTestResultView`; review reuses assessments' `AssessmentReviewView`); `testingApi` (testing attempts never count) |
| 21 | sDev Developer / Admin console | `/dev?section=`, `/dev/exam/:mode/:attemptId` | `features/admin/pages/DevConsolePage.tsx`; `features/admin/exam-runner/CourseExamRunner.tsx` | admin | sections: `overview/`, `readiness/`, `question-bank/` (`QuestionBankSection`), `config/`, `grading/`, `teacher-review/`, `testing-access/`, `audit/`; `admin/services/adminApi` |

Cross-screen modules: `app/layouts/AppShell.tsx` (Classic header with navigation capsule and mobile panel), `features/ai-assistant` (floating AI Assistant on every student screen except setup and running quizzes/exams), `services/studyguard` (study-time tracking), `app/NotFoundPage.tsx` (any unknown URL).

## Feature folders
| Folder | Owns |
|---|---|
| `auth` | session provider, login / register, password and profile endpoints |
| `dashboard` | the overview page composition |
| `courses` | course list provider, "my courses" (started or added; no auto-enrolment), course and My Courses pages |
| `adaptive-learning` | Current Learning Target, Adaptive Learning card, advisor endpoint |
| `learning-session` | results of this browser session (diagnostic, follow-up) shared by several pages |
| `diagnostic`, `learning-gaps`, `study-plan`, `practice`, `materials`, `progress`, `profile`, `onboarding` | their screens and endpoints |
| `assessments` | levels, quiz, review view |
| `final-test` | Final Test card, engine hook, runner UI, result, page, endpoints |
| `testing` | Developer-granted testing sessions on the student side |
| `ai-assistant` | assistant context, floating assistant, quick prompts, chat endpoint |
| `admin` | the Developer / Admin console (one sub-folder per section) |
