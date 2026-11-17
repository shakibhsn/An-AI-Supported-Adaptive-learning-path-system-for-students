import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { ApiError } from '@/services/api/client';
import { useCourses } from '@/features/courses';
import { InitialPathCard } from '@/features/onboarding';
import { useApiData } from '@/hooks/useApiData';
import CourseTabs from '@/components/shared/CourseTabs';
import StatusBadge from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import type { GapsFull } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';

/** Learning Gap Analysis: the course's weak topics ranked by the real diagnostic mastery scores, worst first. */
export default function GapsPage() {
  const { courses, loading, error, reload } = useCourses();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || courses[0] || null;
  // a course without a diagnostic answers 400: shown as "take the diagnostic first", not as a failure
  const gaps = useApiData(async () => {
    if (!course) return null;
    try { return await learnerApi.getGaps<GapsFull>(course.id); }
    catch (e) { if (e instanceof ApiError && e.status === 400) return 'NO_DIAGNOSTIC' as const; throw e; }
  }, [course?.id]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (!course) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  const upper = course.code.toUpperCase(); const lower = course.code.toLowerCase();
  const data = gaps.data && gaps.data !== 'NO_DIAGNOSTIC' ? gaps.data : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-600"><Link to="/" className="hover:underline">Dashboard</Link><span aria-hidden="true">›</span><span className="font-semibold text-slate-800">{upper} Learning Gap Analysis</span></nav>
        <CourseTabs courses={courses} activeId={course.id} suffix=" Gaps" label="Course gaps" onSelect={(c) => navigate(`/gaps?course=${c.code.toLowerCase()}`)} />
      </div>
      <Card className="p-6 md:p-8" id="gapsBody">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-700"><AlertTriangle className="h-6 w-6" aria-hidden="true" /></div>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <Badge className="rounded-full px-2.5 text-xs font-bold uppercase tracking-wide">{upper} Academic Diagnosis</Badge>
          {data && <Badge variant="danger" id="gapsCountBadge" className="rounded-full px-2.5 text-xs font-bold">{data.ranked.length} Gap{data.ranked.length === 1 ? '' : 's'} Identified</Badge>}
        </div>
        <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">Identified Academic Learning Gaps</h1>
        <p className="mb-6 mt-1 text-sm text-slate-500">Topics below are ranked by your real diagnostic mastery scores, worst first.</p>
        <div className="mb-6 space-y-4" id="gapsList">
          {gaps.loading && <LoadingState />}
          {gaps.error && <ErrorState message={`Could not load learning gaps: ${gaps.error}`} onRetry={gaps.reload} />}
          {gaps.data === 'NO_DIAGNOSTIC' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
              <p className="text-sm text-slate-700">No diagnostic results found for {upper}. A diagnostic is optional: it makes your recommendations more precise, and you can keep studying without it.</p>
              <Link to={`/diagnostic/${lower}`} className={buttonVariants({ size: 'sm' }) + ' mt-3'}>Take the {upper} diagnostic →</Link>
            </div>
          )}
          {gaps.data === 'NO_DIAGNOSTIC' && <InitialPathCard courseId={course.id} courseCode={course.code} />}
          {data && data.ranked.length === 0 && <p className="text-sm text-slate-600">No weak topics identified - great work!</p>}
          {data?.ranked.map((t, i) => (
            <div key={t.topic} className="rounded-xl border border-red-200 bg-red-50/30 p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2"><span className="rounded bg-red-600 px-2 py-0.5 text-xs font-bold text-white">Priority #{i + 1}</span><h2 className="text-base font-bold text-slate-900">{t.topic} ({t.score}% Mastery)</h2></div>
                <StatusBadge status={t.status} />
              </div>
              <p className="mb-2 text-xs text-slate-500">Based on your diagnostic answers, this topic scored {t.score}% - the LearnSight Adaptive Learning Engine will prioritize it (and any of its prerequisites) ahead of topics you have already mastered.</p>
            </div>
          ))}
        </div>
        <div className="flex flex-col items-stretch justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <Link to={`/diagnostic/${lower}/result`} className="text-xs font-bold text-slate-700 hover:underline">← Back to Results</Link>
          <Link to={`/study-plan?course=${lower}`} className={buttonVariants({ size: 'lg' })}>Generate AI Study Plan →</Link>
        </div>
      </Card>
    </div>
  );
}
