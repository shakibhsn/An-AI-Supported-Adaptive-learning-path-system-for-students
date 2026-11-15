import { Link } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import BrandSpotlightCard from '@/components/shared/BrandSpotlightCard';
import { topicsLabel, topicsPercent } from '@/lib/format';
import { courseTheme } from '@/config/courseTheme';
import { cn } from '@/lib/utils';
import type { Course, CourseProgress } from '@/types/api';

/** The course status label (same bands as Classic); it describes the diagnostic status, it is not a percentage metric. `cls` is the Classic pill style. */
export function courseStatus(avg: number | null, assessed: number): { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger'; cls: string } {
  if (assessed === 0) return { label: 'Not started', variant: 'neutral', cls: 'border border-slate-200 bg-slate-100 text-slate-600' };
  const a = avg ?? 0;
  if (a >= 80) return { label: 'On Track', variant: 'success', cls: 'badge-mastered' };
  if (a >= 60) return { label: 'Developing', variant: 'warning', cls: 'badge-developing' };
  if (a >= 40) return { label: 'Needs Improvement', variant: 'warning', cls: 'badge-weak' };
  return { label: 'Needs Attention', variant: 'danger', cls: 'badge-critical' };
}

/** Course card shared by the dashboard preview and the My Courses page (the Classic card), so both read the same real data and look identical. `onAdd` turns it into an "available course" card. */
export default function CourseCard({ course, progress, weak, onAdd, headingLevel = 'h3' }: { course: Course; progress?: CourseProgress; weak?: string[] | null; onAdd?: () => void; headingLevel?: 'h2' | 'h3' }) {
  const Heading = headingLevel;   // h3 under a section heading (dashboard), h2 directly under the page's h1 (My Courses): no skipped level
  const assessed = progress?.topicsAssessed ?? 0;
  const avg = progress?.averageMastery == null ? null : Math.round(progress.averageMastery);
  const status = courseStatus(avg, assessed);
  const weakLine = assessed === 0 ? 'No diagnostic data yet' : (weak && weak.length > 0 ? `Weak: ${weak.slice(0, 3).join(', ')}` : 'All assessed topics on track');
  const pct = topicsPercent(progress?.topicsCompleted, progress?.topicsTotal);
  const code = course.code.toLowerCase();
  const theme = courseTheme(course.code);
  return (
    <BrandSpotlightCard className="flex flex-col justify-between p-6 transition hover:shadow-lg" data-course-code={code}>
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className={cn('text-xs font-semibold', theme.text)}>{course.code.toUpperCase()}</span>
          {!onAdd && <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', status.cls)}>{status.label}</span>}
        </div>
        <Heading className="mb-2 text-xl font-bold text-slate-900">{course.code.toUpperCase()} — {course.name}</Heading>
        <p className="mb-4 line-clamp-2 text-xs leading-relaxed text-slate-500">{course.description || ''}</p>
        {!onAdd && (
          <div className={cn('mb-4 rounded-xl border p-3.5', theme.tint)}>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
              <span className="font-bold text-slate-700">Topics Completed</span>
              <span className={cn('text-sm font-extrabold', theme.textStrong)}>{topicsLabel(progress?.topicsCompleted, progress?.topicsTotal)}</span>
            </div>
            <p className="mb-2 text-[11px] text-slate-600">Counts topics with a passed Final Test. Mastery scores are shown separately in your progress.</p>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={`${course.code} topics completed`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className={cn('h-2.5 rounded-full', theme.bar)} style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 flex justify-between gap-2 text-[11px] text-slate-500">
              <span className="min-w-0">{weakLine}</span>
              <span className="shrink-0 font-semibold">{assessed} topic{assessed === 1 ? '' : 's'} assessed</span>
            </div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2">
        {onAdd ? (
          <Button size="sm" className="flex-1" onClick={onAdd}><Plus className="h-4 w-4" aria-hidden="true" /> Add to my courses</Button>
        ) : (
          <>
            <Button asChild className="min-w-0 flex-1 py-2.5" size="sm"><Link to={`/courses/${code}`}>View Course <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link></Button>
          </>
        )}
      </div>
    </BrandSpotlightCard>
  );
}
