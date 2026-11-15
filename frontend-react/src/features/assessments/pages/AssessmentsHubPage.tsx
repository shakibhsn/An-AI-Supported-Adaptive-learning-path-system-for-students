import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useCourses } from '@/features/courses';
import PageHeader from '@/components/shared/PageHeader';
import CourseTabs from '@/components/shared/CourseTabs';
import { HubTestingCards, useTestingSessions } from '@/features/testing';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { AssessmentState, CourseProgress, TopicRow } from '@/types/api';
import { assessmentApi } from '@/features/assessments/services/assessmentApi';
import { learnerApi } from '@/services/api/learnerApi';

interface HubData { diagnosed: boolean; rows: { topic: TopicRow; state: AssessmentState | null }[] }

const chip = (label: string, val: number | null | undefined) => (
  <span key={label} className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', val != null ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600')}>
    {label}{val != null ? `: ${val}%` : ''}
  </span>
);

/**
 * Assessments (the classic s19) for one course: the diagnostic, every topic's Easy / Medium / Hard best result with a link to that topic's levels,
 * and the follow-up verification quiz. All numbers come from the real progress and assessment-state endpoints.
 */
export default function AssessmentsHubPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { courses, loading, error, reload } = useCourses();
  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || courses[0] || null;
  const [data, setData] = useState<HubData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const testing = useTestingSessions();

  async function load(courseId: string) {
    setData(null); setLoadError(null);
    try {
      const [progressAll, topics] = await Promise.all([learnerApi.getProgress<CourseProgress[]>(), learnerApi.getTopics<TopicRow[]>(courseId)]);
      const prog = progressAll.find((p) => p.courseId === courseId);
      const rows = await Promise.all(topics.map(async (t) => {
        try { return { topic: t, state: await assessmentApi.getState<AssessmentState>(t.id) }; } catch { return { topic: t, state: null }; }
      }));
      setData({ diagnosed: (prog?.topicsAssessed ?? 0) > 0, rows });
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'Unknown error'); }
  }
  useEffect(() => { if (course) void load(course.id); }, [course?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (!course) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  const code = course.code.toLowerCase();

  return (
    <div className="mx-auto max-w-4xl space-y-6" data-testid="assessments-hub">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-600"><Link to="/" className="hover:underline">Dashboard</Link><span aria-hidden="true">›</span><span className="font-semibold text-slate-800">Assessments</span></nav>
        <CourseTabs courses={courses} activeId={course.id} label="Assessment course" onSelect={(c) => navigate(`/assessments?course=${c.code.toLowerCase()}`)} />
      </div>
      <PageHeader title="Assessments" description="Diagnostic, topic-level, and follow-up checks - measuring what you've learned, separate from learning materials." />

      {loadError && <ErrorState message={`Could not load assessments: ${loadError}`} onRetry={() => void load(course.id)} />}
      {!data && !loadError && <LoadingState label="Loading…" />}
      {data && (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">Diagnostic Assessment</h2>
              <p className="mt-0.5 text-xs text-slate-600">{data.diagnosed ? 'Completed - retake anytime to refresh your baseline.' : '10 questions, ~5-8 min. Establishes your starting mastery per topic.'}</p>
            </div>
            <Link to={`/diagnostic/${code}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>{data.diagnosed ? 'Retake Diagnostic →' : 'Take Diagnostic →'}</Link>
          </Card>

          <Card className="p-6">
            <h2 className="mb-1 text-base font-bold text-slate-900">Topic Assessments</h2>
            <p className="mb-4 text-xs text-slate-600">Each topic: Easy → Medium → Hard, level-locked. Pass a tier to unlock the next.</p>
            <ul className="space-y-2" id="topicAssessList">
              {data.rows.length === 0 && <li className="text-sm text-slate-600">No topics found.</li>}
              {data.rows.map(({ topic, state }) => {
                const d = state?.difficulties;
                return (
                  <li key={topic.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-white p-3.5" data-topic-row={topic.name}>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900">{topic.name}</div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{chip('Easy', d?.EASY.bestPercentage)}{chip('Medium', d?.MEDIUM.bestPercentage)}{chip('Hard', d?.HARD.bestPercentage)}</div>
                    </div>
                    <Link to={`/assessments/${encodeURIComponent(topic.id)}?course=${code}`} className="shrink-0 text-xs font-bold text-brand-700 hover:underline">Open Assessment →</Link>
                  </li>
                );
              })}
            </ul>
          </Card>

          <HubTestingCards sessions={testing} courseCode={code} />

          <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">Follow-up Assessment</h2>
              <p className="mt-0.5 text-xs text-slate-600">A short check on topics you&apos;ve practiced, to verify real improvement.</p>
            </div>
            <Link to={`/follow-up/${code}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Start Follow-up →</Link>
          </Card>
        </>
      )}
    </div>
  );
}
