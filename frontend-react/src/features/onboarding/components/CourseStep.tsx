import { Button } from '@/components/ui/button';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import { courseTheme } from '@/config/courseTheme';
import type { Course } from '@/types/api';

/** Step 1: choose the course the initial learning path is for. Nothing is chosen for the student and no other course is enrolled. */
export default function CourseStep({ courses, loading, error, reload, courseId, enrolledIds, onPick, onNext }: {
  courses: Course[]; loading: boolean; error: string | null; reload: () => void; courseId: string | null; enrolledIds: string[]; onPick: (id: string) => void; onNext: () => void;
}) {
  return (
    <div data-testid="onb-step-course">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl" id="onbHeading" tabIndex={-1}>Which course do you want to study first?</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">Pick one course to start with. You can set up other courses later from My Courses, and change this choice at any time.</p>
      {loading && <CardSkeleton rows={3} label="Loading courses…" className="border-0 p-0 shadow-none" />}
      {error && <ErrorState message={`Could not load courses: ${error}`} onRetry={reload} />}
      {!loading && !error && courses.length === 0 && <EmptyState>No courses are available yet.</EmptyState>}
      <div role="radiogroup" aria-label="Course" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {courses.map((c) => {
          const on = courseId === c.id; const theme = courseTheme(c.code);
          return (
            <label key={c.id} data-course-code={c.code.toLowerCase()} className={cn('flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition focus-within:ring-2 focus-within:ring-brand-300', on ? 'border-brand-500 bg-brand-50 shadow-sm' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50')}>
              <span className="flex items-center justify-between gap-2">
                <span className={cn('text-xs font-bold uppercase tracking-wider', theme.text)}>{c.code}</span>
                <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border-2', on ? 'border-brand-500 bg-brand-500 text-ink' : 'border-slate-300')} aria-hidden="true">{on && <span className="text-[10px] font-bold">✓</span>}</span>
              </span>
              <span className="break-words text-sm font-bold leading-snug text-slate-900">{c.name}</span>
              {c.description ? <span className="line-clamp-3 break-words text-xs leading-relaxed text-slate-600">{c.description}</span> : null}
              {enrolledIds.includes(c.id) && <span className="text-[11px] font-semibold text-emerald-800">Already in your courses</span>}
              <input type="radio" name="onb-course" className="sr-only" checked={on} onChange={() => onPick(c.id)} aria-label={`${c.code} ${c.name}`} />
            </label>
          );
        })}
      </div>
      <Button size="lg" className="mt-6 w-full" id="onbContinue" disabled={!courseId} onClick={onNext}>Continue →</Button>
      {!courseId && courses.length > 0 && <p className="mt-2 text-center text-xs text-slate-600">Choose a course to continue.</p>}
    </div>
  );
}
