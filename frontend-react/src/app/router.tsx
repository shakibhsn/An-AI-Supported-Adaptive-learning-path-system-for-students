import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppShell from '@/app/layouts/AppShell';
import NotFoundPage from '@/app/NotFoundPage';
import { RequireAuth, RoleGate, StaffGate } from '@/app/guards';
import ErrorBoundary from '@/components/feedback/ErrorBoundary';
import { LoadingState } from '@/components/ui/state';
// The two screens a user sees first are part of the main bundle; every other page is a separate chunk loaded on first visit.
import { LoginPage } from '@/features/auth';
import DashboardPage from '@/features/dashboard/pages/DashboardPage';

/** Lazy page from a module's default export, or from a named export (a module that exports several pages). */
const page = <M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M = 'default') => lazy(async () => ({ default: (await load())[name] as ComponentType<any> }));   // eslint-disable-line @typescript-eslint/no-explicit-any

const MaterialsPage = page(() => import('@/features/materials/pages/MaterialsPage'));
const MyCoursesPage = page(() => import('@/features/courses/pages/MyCoursesPage'));
const CoursePage = page(() => import('@/features/courses/pages/CoursePage'));
const CourseOverviewRedirect = page(() => import('@/features/courses/pages/CoursePage'), 'CourseOverviewRedirect');
const ProgressPage = page(() => import('@/features/progress/pages/ProgressPage'));
const ProfilePage = page(() => import('@/features/profile/pages/ProfilePage'));
const OnboardingWizardPage = page(() => import('@/features/onboarding/pages/OnboardingWizardPage'));
const OnboardingDiagnosticPage = page(() => import('@/features/onboarding/pages/OnboardingPages'), 'OnboardingDiagnosticPage');
const DiagnosticPage = page(() => import('@/features/diagnostic/pages/DiagnosticPage'));
const DiagnosticResultPage = page(() => import('@/features/diagnostic/pages/DiagnosticResultPage'));
const GapsPage = page(() => import('@/features/learning-gaps/pages/GapsPage'));
const StudyPlanPage = page(() => import('@/features/study-plan/pages/StudyPlanPage'));
const PracticePage = page(() => import('@/features/practice/pages/PracticePage'));
const FollowUpPage = page(() => import('@/features/practice/pages/FollowUpPage'));
const FollowUpResultPage = page(() => import('@/features/practice/pages/FollowUpResultPage'));
const AssessmentsHubPage = page(() => import('@/features/assessments/pages/AssessmentsHubPage'));
const TopicAssessmentPage = page(() => import('@/features/assessments/pages/TopicAssessmentPage'));
const FinalTestPage = page(() => import('@/features/final-test/pages/FinalTestPage'));
const TestingAssessmentPage = page(() => import('@/features/testing/pages/TestingAssessmentPage'));
// staff-only screens: students never download them
const DevConsolePage = page(() => import('@/features/admin/pages/DevConsolePage'));
const CourseExamRunner = page(() => import('@/features/admin/exam-runner/CourseExamRunner'));

/** Every screen gets its own Error Boundary (one broken screen never blanks the shell) and a loading state while its chunk downloads. */
function Screen({ children, loading = 'Loading…' }: { children: ReactNode; loading?: string }) {
  const { pathname } = useLocation();
  return <ErrorBoundary scope="page" resetKey={pathname}><Suspense fallback={<LoadingState label={loading} />}>{children}</Suspense></ErrorBoundary>;
}
const student = (el: ReactNode) => <Screen><RoleGate>{el}</RoleGate></Screen>;

/** The single route table of the app (every URL, its guard and its page). Direct URLs and refresh work for all of them (SPA fallback on the server). */
export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Screen><LoginPage /></Screen>} />
      <Route element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={student(<DashboardPage />)} />
        <Route path="materials" element={student(<MaterialsPage />)} />
        <Route path="courses" element={student(<MyCoursesPage />)} />
        <Route path="courses/:code" element={student(<CoursePage />)} />
        <Route path="course" element={student(<CourseOverviewRedirect />)} />
        <Route path="progress" element={student(<ProgressPage />)} />
        <Route path="profile" element={student(<ProfilePage />)} />
        {/* First-time setup: one wizard (course, topics, path, start). No diagnostic is required. The old step URLs still work and lead into the wizard. */}
        <Route path="onboarding" element={student(<OnboardingWizardPage />)} />
        <Route path="welcome" element={<Navigate to="/onboarding" replace />} />
        <Route path="onboarding/courses" element={<Navigate to="/onboarding" replace />} />
        <Route path="onboarding/diagnostic" element={student(<OnboardingDiagnosticPage />)} />
        <Route path="onboarding/ready" element={<Navigate to="/" replace />} />
        <Route path="diagnostic" element={student(<DiagnosticPage />)} />
        <Route path="diagnostic/:code" element={student(<DiagnosticPage />)} />
        <Route path="diagnostic/:code/result" element={student(<DiagnosticResultPage />)} />
        <Route path="gaps" element={student(<GapsPage />)} />
        <Route path="study-plan" element={student(<StudyPlanPage />)} />
        <Route path="practice/:topicId" element={student(<PracticePage />)} />
        <Route path="follow-up" element={student(<FollowUpPage />)} />
        <Route path="follow-up/:code" element={student(<FollowUpPage />)} />
        <Route path="follow-up/:code/result" element={student(<FollowUpResultPage />)} />
        <Route path="assessments" element={student(<AssessmentsHubPage />)} />
        <Route path="assessments/:topicId" element={student(<TopicAssessmentPage />)} />
        <Route path="final-test/:attemptId" element={student(<FinalTestPage />)} />
        <Route path="final-test/:attemptId/review" element={student(<FinalTestPage review />)} />
        <Route path="testing/assessment/:overrideId" element={student(<TestingAssessmentPage />)} />
        <Route path="dev" element={<Screen loading="Loading the Developer console…"><StaffGate><DevConsolePage /></StaffGate></Screen>} />
        <Route path="dev/exam/:mode/:attemptId" element={<Screen loading="Opening the exam…"><StaffGate><CourseExamRunner /></StaffGate></Screen>} />
        <Route path="*" element={<Screen><NotFoundPage /></Screen>} />
      </Route>
    </Routes>
  );
}
