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
  const weakCount = weak?.length ?? 0;
  const weakLine = assessed === 0 ? 'No diagnostic data yet' : (weak && weak.length > 0 ? `Weak: ${weak.slice(0, 3).join(', ')}${weakCount > 3 ? ` +${weakCount - 3} more` : ''}` : 'All assessed topics on track');
  const pct = topicsPercent(progress?.topicsCompleted, progress?.topicsTotal);
  const code = course.code.toLowerCase();
  const theme = courseTheme(course.code);
  return (
    // Equal-height cards (the grid stretches them); the title/description sit at the top and the progress panel + button are pinned to the bottom, so
    // the panels and buttons line up across a row even when one title wraps to two lines and another to one.
    <BrandSpotlightCard className="flex h-full flex-col p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-6" data-course-code={code}>
      <div className="flex flex-1 flex-col">
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className={cn('text-xs font-bold uppercase tracking-wider', theme.text)}>{course.code.toUpperCase()}</span>
          {!onAdd && <span className={cn('inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none', status.cls)}>{status.label}</span>}
        </div>
        <Heading className="mb-2 break-words text-lg font-bold leading-snug tracking-tight text-slate-900 sm:text-xl">{course.code.toUpperCase()} — {course.name}</Heading>
        <p className="mb-5 line-clamp-2 break-words text-[13px] leading-5 text-slate-600">{course.description || ''}</p>
        {!onAdd && (
          <div className={cn('mt-auto rounded-xl border p-4', theme.tint)}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-bold text-slate-700">Topics Completed</span>
              <span className={cn('whitespace-nowrap text-base font-extrabold leading-none tabular-nums', theme.textStrong)}>{topicsLabel(progress?.topicsCompleted, progress?.topicsTotal)}</span>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={`${course.code} topics completed`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className={cn('h-2 rounded-full transition-[width] duration-500 motion-reduce:transition-none', theme.bar)} style={{ width: `${pct}%` }} />
              </div>
              <span className="w-9 shrink-0 text-right text-[11px] font-bold tabular-nums text-slate-600" aria-hidden="true">{pct}%</span>
            </div>
            <p className="mt-2.5 text-[11px] leading-snug text-slate-600">Counts topics with a passed Final Test. Mastery scores are shown separately in your progress.</p>
            <div className="mt-3 flex items-start justify-between gap-3 border-t border-slate-200 pt-3 text-xs text-slate-600">
              <span className="line-clamp-2 min-h-8 min-w-0 flex-1 break-words leading-4" title={weakLine}>{weakLine}</span>
              <span className="shrink-0 whitespace-nowrap rounded-md border border-slate-200 bg-slate-100 px-2 py-1 text-[11px] font-semibold leading-none text-slate-700">{assessed} topic{assessed === 1 ? '' : 's'} assessed</span>
            </div>
          </div>
        )}
      </div>
      <div className={cn('flex flex-wrap gap-2', onAdd ? 'mt-4' : 'mt-5')}>
        {onAdd ? (
          <Button size="sm" className="h-10 flex-1 text-sm font-semibold" onClick={onAdd}><Plus className="h-4 w-4" aria-hidden="true" /> Add to my courses</Button>
        ) : (
          <Button asChild className="group h-10 min-w-0 flex-1 gap-2 text-sm font-semibold" size="sm">
            <Link to={`/courses/${code}`}>View Course <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" aria-hidden="true" /></Link>
          </Button>
        )}
      </div>
    </BrandSpotlightCard>
  );
}
