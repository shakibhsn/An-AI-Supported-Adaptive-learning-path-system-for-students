import { useEffect, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { consumeJustSignedIn } from '@/services/auth/signInFlag';
import { onboardingSkipped, useOnboardingState } from '@/features/onboarding';
import { useAuth } from '@/features/auth';
import { useApiData } from '@/hooks/useApiData';
import { useCoursesWithProgress } from '@/features/courses';
import { CurrentLearningTarget } from '@/features/adaptive-learning';
import { RecentActivity } from '@/features/progress';
import CourseCard from '@/components/shared/CourseCard';
import { firstNameOf, fmtMinutes, greetingFor, initialsOf } from '@/lib/format';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state';
import type { ProfileSummary } from '@/types/api';
import { cn } from '@/lib/utils';
import { learnerApi } from '@/services/api/learnerApi';
import { appConfig } from '@/config/app';
import AnimatedNumber from '@/components/shared/AnimatedNumber';

const PREVIEW_LIMIT = 3;                    // the dashboard shows a short preview; the full list is the My Courses page

/** The dashboard introduction (Classic): greeting and the student's profile in one card, with the university identity underneath. */
function Intro() {
  const { user } = useAuth();
  const greeting = `${greetingFor(new Date())}, ${firstNameOf(user?.name)}`;
  return (
    <section id="dashIntro" aria-labelledby="dashGreeting" className="hub-card overflow-hidden rounded-2xl">
      <div className="h-1 w-full bg-gradient-to-r from-ls-gold via-brand-500 to-ls-deep" aria-hidden="true" />
      <div className="flex flex-col justify-between gap-6 p-6 md:p-8 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <span className="inline-block rounded-full border border-brand-100 bg-brand-50 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-brand-700">{appConfig.term}</span>
          <h1 id="dashGreeting" className="mt-3 break-words text-2xl font-bold text-slate-900 md:text-3xl">{greeting}</h1>
          <p className="mt-1 text-sm text-slate-500">Here&apos;s an overview of your learning journey.</p>
          <p className="mt-3 text-xs font-semibold text-slate-500"><span className="font-extrabold text-brand-700">{appConfig.brand.name}</span> &middot; {appConfig.brand.tagline}</p>
        </div>
        <div className="flex w-full flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 lg:w-auto lg:min-w-[22rem] lg:max-w-md">
          <div className="flex min-w-0 items-center gap-4">
            <div id="ovProfileInitials" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-700 text-lg font-extrabold text-white shadow-sm" aria-hidden="true">{initialsOf(user?.name)}</div>
            <div className="min-w-0">
              <div id="ovProfileName" className="truncate text-base font-bold text-slate-900">{user?.name || user?.email || 'Student'}</div>
              <div className="text-xs font-medium text-slate-500">Student</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500"><span>Student ID: {user?.studentId || '—'}</span><span aria-hidden="true">·</span><span className="max-w-full truncate">{user?.email || '—'}</span></div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 xs:grid-cols-2">
            <Link to="/progress" className="btn-secondary rounded-xl px-3.5 py-2.5 text-center text-xs ls-focus-ring">View Full Progress</Link>
            <Link to="/profile" className="btn-secondary rounded-xl px-3.5 py-2.5 text-center text-xs ls-focus-ring">View Full Profile →</Link>
          </div>
        </div>
      </div>
      <div className="flex flex-col justify-between gap-1 border-t border-slate-100 bg-slate-50/60 px-6 py-3 text-xs sm:flex-row sm:items-center md:px-8">
        <span className="font-extrabold tracking-[0.14em] text-slate-700">{appConfig.institution.name.toUpperCase()}</span>
        <span className="font-medium text-slate-500">{appConfig.institution.department}</span>
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const { courses, progById, gapsById, loading, error, reload } = useCoursesWithProgress();
  const summary = useApiData(() => learnerApi.getSummary<ProfileSummary>(), []);
  const anyAssessed = Object.values(progById).some((p) => p.topicsAssessed > 0);
  const { user } = useAuth();
  const onboarding = useOnboardingState();
  const ob = onboarding.data;
  // First-time setup (course, topics, initial path): needed when the SERVER says so - the student has no onboarding record and no learning activity at all (an existing
  // student is never forced into it). Until it is done the student is taken to it; "Skip for now" lasts for this tab only.
  const needsSetup = !!ob && ob.available && ob.needsOnboarding;
  // Server without the onboarding tables (not migrated yet): the previous behaviour - a note for a student with no diagnostic anywhere, and no forced redirect.
  const legacyNew = !loading && !error && courses.length > 0 && !anyAssessed && !!onboarding.data && !onboarding.data.available;
  const newStudent = needsSetup || legacyNew;
  const navigate = useNavigate();
  useEffect(() => {
    if (onboarding.loading || onboarding.error) return;
    consumeJustSignedIn();                                  // (kept: clears the one-shot sign-in flag)
    if (needsSetup && !onboardingSkipped(user?.id)) navigate('/onboarding', { replace: true });
  }, [onboarding.loading, onboarding.error, needsSetup, navigate, user?.id]);

  const s = summary.data;
  const tiles: { label: string; value: ReactNode }[] = s ? [
    { label: 'Topics Completed', value: <><AnimatedNumber value={s.topicsCompleted || 0} /> / {s.topicsTotal || 0} Topics</> },
    { label: 'Learning Time', value: fmtMinutes(s.learningTimeSeconds) },
    { label: 'Topics Mastered', value: <AnimatedNumber value={s.topicsMastered} /> },
    { label: 'Assessments Completed', value: <AnimatedNumber value={s.assessmentsCompleted} /> },
  ] : [];

  return (
    <div className="space-y-6">
      <Intro />

      {newStudent && (
        <Card className="flex flex-col items-start justify-between gap-4 border-brand-200 bg-brand-50/60 p-5 sm:flex-row sm:items-center" role="note" id="onboardingNotice">
          <div><h2 className="text-base font-bold text-slate-900">Welcome to LearnSight</h2><p className="mt-1 text-sm text-slate-600">{needsSetup ? 'Choose your course and the topics you want to improve to get a personalised learning path. It only takes a minute and no test is needed.' : 'Take a short diagnostic to get your personalised learning path. Until then your dashboard has nothing to show.'}</p></div>
          <Link to={needsSetup ? '/onboarding' : '/diagnostic'} className={cn(buttonVariants({ size: 'md' }), 'shrink-0')}>{needsSetup ? 'Set up my learning path →' : 'Get Started →'}</Link>
        </Card>
      )}

      <section aria-labelledby="myCoursesTitle">
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 id="myCoursesTitle" className="text-lg font-bold text-slate-800">My Courses</h2>
          <Link to="/courses" className="shrink-0 text-xs font-bold text-brand-600 transition hover:text-brand-800">View All Courses &rarr;</Link>
        </div>
        <p className="mb-4 text-xs text-slate-600">A quick look at a few of your courses - see the full list on the My Courses page.</p>
        {loading && <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"><CardSkeleton rows={4} label="Loading your courses…" /><CardSkeleton rows={4} className="hidden sm:block" /></div>}
        {error && <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />}
        {!loading && !error && courses.length === 0 && <EmptyState>No courses are available for your account yet.</EmptyState>}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" id="dashCourseGrid">
          {courses.slice(0, PREVIEW_LIMIT).map((c) => <CourseCard key={c.id} course={c} progress={progById[c.id]} weak={gapsById[c.id]} />)}
        </div>
      </section>

      <section aria-labelledby="summaryTitle" className="hub-card rounded-2xl p-6">
        <h2 id="summaryTitle" className="mb-4 text-base font-bold text-slate-900">Learning Summary</h2>
        {summary.loading && <CardSkeleton rows={2} label="Loading your learning summary…" className="border-0 p-0 shadow-none" />}
        {summary.error && <ErrorState message={`Could not load your learning summary: ${summary.error}`} onRetry={summary.reload} />}
        {s && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" id="ovLearningSummary">
            {tiles.map((i) => (
              <div key={i.label} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{i.label}</div>
                <div className="mt-1 text-xl font-extrabold text-slate-900">{i.value}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <CurrentLearningTarget />
      <RecentActivity />
    </div>
  );
}
