import { useMemo, useState } from 'react';
import { useCoursesWithProgress } from '@/features/courses/hooks/useCoursesWithProgress';
import CourseCard from '@/components/shared/CourseCard';
import PageHeader, { Breadcrumb } from '@/components/shared/PageHeader';
import { Card } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state';
import type { Course, CourseProgress } from '@/types/api';

const STATUS_OPTIONS: [string, string][] = [['all', 'All statuses'], ['mastered', 'Mastered'], ['in_progress', 'In Progress'], ['needs_attention', 'Needs Attention'], ['not_assessed', 'Not Assessed']];

/** The status bucket used by the filter (same bands as the classic app). */
export function statusKey(progress: CourseProgress | undefined): string {
  const assessed = progress?.topicsAssessed ?? 0;
  if (assessed === 0) return 'not_assessed';
  const avg = progress?.averageMastery == null ? 0 : Math.round(progress.averageMastery);
  if (avg >= 80) return 'mastered';
  if (avg >= 40) return 'in_progress';
  return 'needs_attention';
}

/**
 * My Courses (Classic): every course the student can study, with real status, searchable and filterable.
 */
export default function MyCoursesPage() {
  const { courses, progById, gapsById, loading, error, reload } = useCoursesWithProgress();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const filtered = useMemo(() => courses.filter((c: Course) => {
    const q = query.trim().toLowerCase();
    return (!q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)) && (status === 'all' || statusKey(progById[c.id]) === status);
  }), [courses, progById, query, status]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Breadcrumb current="My Courses" />
      <PageHeader title="My Courses" description="The courses you are studying, with your real status for each. Add another course from the list below whenever you are ready." />
      <Card className="flex flex-col gap-3 p-4 sm:flex-row">
        <input id="myCoursesSearch" type="search" aria-label="Search courses" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search courses by name or code…"
          className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm placeholder:text-slate-500 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200" />
        <select id="myCoursesStatusFilter" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200">
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Card>
      {loading && <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"><CardSkeleton rows={4} label="Loading your courses…" /><CardSkeleton rows={4} className="hidden sm:block" /><CardSkeleton rows={4} className="hidden lg:block" /></div>}
      {error && <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />}
      <div id="myCoursesGrid" className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((c) => <CourseCard key={c.id} course={c} progress={progById[c.id]} weak={gapsById[c.id]} headingLevel="h2" />)}
      </div>
      {!loading && !error && courses.length > 0 && filtered.length === 0 && <p id="myCoursesEmpty" className="py-8 text-center text-sm text-slate-600">No courses match your search/filter.</p>}

    </div>
  );
}
