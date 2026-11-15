import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { courseTheme } from '@/config/courseTheme';
import { topicsLabel } from '@/lib/format';
import { useCourses } from '@/features/courses/CoursesContext';
import { useApiData } from '@/hooks/useApiData';
import { useCoursesWithProgress } from '@/features/courses/hooks/useCoursesWithProgress';
import { AdaptiveCard } from '@/features/adaptive-learning';
import { FocusCard, type Focus } from '@/features/adaptive-learning';
import CourseTabs from '@/components/shared/CourseTabs';
import { courseStatus } from '@/components/shared/CourseCard';
import { Badge } from '@/components/ui/badge';
import StatusBadge from '@/components/shared/StatusBadge';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { MasteryMap, Topic } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';

// each course keeps its accent on the header's left edge (literal class names so the build includes them)

/** The Course page (classic "Course Page"): header, quick links, the course's Current Learning Target, Adaptive Learning, and every topic with its real status. */
export default function CoursePage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { courses, loading: coursesLoading, error: coursesError, reload } = useCourses();
  const course = courses.find((c) => c.code.toLowerCase() === code.toLowerCase()) || null;
  const { progById } = useCoursesWithProgress();
  const prog = course ? progById[course.id] : undefined;

  const topics = useApiData(() => (course ? learnerApi.getTopics<Topic[]>(course.id) : Promise.resolve([])), [course?.id]);
  const map = useApiData(() => (course ? learnerApi.getMasteryMap<MasteryMap>(course.id) : Promise.resolve(null)), [course?.id]);
  const focus = useApiData(() => learnerApi.getFocus<{ focuses: Focus[] }>(), []);

  if (coursesLoading) return <LoadingState label="Loading course…" />;
  if (coursesError) return <ErrorState message={`Could not load this course: ${coursesError}`} onRetry={reload} />;
  if (courses.length === 0) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  if (!course) {
    return (
      <div className="space-y-4">
        <ErrorState message={`The course "${code}" does not exist. Choose one of your courses.`} />
        <CourseTabs courses={courses} activeId={undefined} onSelect={(c) => navigate(`/courses/${c.code.toLowerCase()}`)} label="Courses" />
      </div>
    );
  }

  const assessed = prog?.topicsAssessed ?? 0;
  const avg = prog?.averageMastery == null ? null : Math.round(prog.averageMastery);
  const status = courseStatus(avg, assessed);
  const myFocus = focus.data?.focuses.find((f) => f.courseCode.toLowerCase() === course.code.toLowerCase());
  const byTopic = new Map((map.data?.topics ?? []).map((t) => [t.topicId, t]));
  const lower = course.code.toLowerCase();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-600"><Link to="/" className="hover:underline">Dashboard</Link><span aria-hidden="true">›</span><span className="font-semibold text-slate-800">{course.code.toUpperCase()} Course Page</span></nav>
        <CourseTabs courses={courses} activeId={course.id} onSelect={(c) => navigate(`/courses/${c.code.toLowerCase()}`)} />
      </div>

      <Card className={cn('flex flex-col items-start justify-between gap-6 border-l-4 p-6 md:flex-row md:items-center md:p-8', courseTheme(course.code).borderL)}>
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge>CSE Department • Core Course</Badge>
            <Badge variant={status.variant}>Topics Completed: {topicsLabel(prog?.topicsCompleted, prog?.topicsTotal)}</Badge>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">{course.name}</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">{course.description || ''}</p>
        </div>
        {assessed === 0 && (
          <Link to={`/diagnostic/${lower}`} className={cn(buttonVariants({ size: 'lg' }), 'shrink-0')}>Take Diagnostic Assessment (10 Qs) →</Link>
        )}
      </Card>

      <div className="flex flex-wrap gap-2.5">
        <Link to={`/gaps?course=${lower}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Learning Path &amp; Gaps</Link>
        <Link to={`/materials?course=${lower}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Learning Materials</Link>
        <Link to={`/assessments?course=${lower}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Assessments</Link>
        <Link to={`/progress?course=${lower}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Progress</Link>
      </div>

      {myFocus && <FocusCard focus={myFocus} />}
      <AdaptiveCard key={course.id} courseId={course.id} courseCode={course.code} />

      <Card className="p-6">
        <h2 className="mb-1 text-base font-bold text-slate-900">Topics ({topics.data?.length ?? 0})</h2>
        <p className="mb-4 text-xs text-slate-600">Real mastery and status from your stored assessment data.</p>
        {(topics.loading || map.loading) && <LoadingState />}
        {topics.error && <ErrorState message={`Could not load the topics: ${topics.error}`} onRetry={topics.reload} />}
        {map.error && <ErrorState message={`Could not load the mastery data: ${map.error}`} onRetry={map.reload} />}
        {!topics.loading && !topics.error && (topics.data?.length ?? 0) === 0 && <p className="text-sm text-slate-600">No topics found for this course.</p>}
        <ul className="space-y-2" id="courseTopicList">
          {(topics.data ?? []).map((t) => {
            const m = byTopic.get(t.id);
            const isCurrent = myFocus?.topicId === t.id;
            const notAssessed = !m || m.status === 'Not Started';
            return (
              <li key={t.id} className={cn('flex items-center justify-between gap-3 rounded-xl border p-3.5', isCurrent ? 'border-brand-300 bg-brand-50/50' : 'border-slate-100 bg-white')}>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900">{t.name}</div>
                  <div className="text-xs text-slate-600">{m && m.score !== null ? `${m.score}% mastery` : 'No diagnostic data yet'}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {isCurrent ? <Badge variant="solid">Current</Badge> : notAssessed ? <Badge variant="neutral">Not Assessed</Badge> : <StatusBadge status={m!.status} />}
                  <Link to={`/materials?course=${lower}&topic=${t.id}`} className="text-xs font-bold text-brand-700 hover:underline">Study →<span className="sr-only"> {t.name}</span></Link>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

/** /course goes to the first course (the classic "Course Overview" entry). */
export function CourseOverviewRedirect() {
  const { courses, loading } = useCourses();
  if (loading) return <LoadingState label="Loading course…" />;
  if (courses.length === 0) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  return <Navigate to={`/courses/${courses[0].code.toLowerCase()}`} replace />;
}
