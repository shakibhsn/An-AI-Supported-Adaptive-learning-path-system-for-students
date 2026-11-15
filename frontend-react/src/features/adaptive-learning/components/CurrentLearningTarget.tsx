import { ArrowRight, Target } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCourses } from '@/features/courses';
import { useApiData } from '@/hooks/useApiData';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import { learnerApi } from '@/services/api/learnerApi';

export interface Focus { courseCode: string; courseName: string; topic: string; topicId: string; isRevision: boolean; currentMastery: number | null; reason: string }
interface PathResponse { items: { topicId: string; topic: { name: string } }[] }

function PathNode({ name, state }: { name: string; state: 'current' | 'next' }) {
  const current = state === 'current';
  return (
    <div className="flex min-w-0 shrink-0 flex-col items-center">
      <span className={cn(
        'max-w-[15rem] truncate rounded-xl border px-3.5 py-2 text-xs font-semibold sm:max-w-[18rem]',
        current ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-700',
      )} title={name}>{name}</span>
      <span className={cn(
        'mt-1.5 min-h-3 text-[10px] font-bold uppercase tracking-[0.12em]',
        current ? 'text-brand-700' : 'text-slate-600',
      )}>{current ? 'Current' : 'Up next'}</span>
    </div>
  );
}
const Arrow = ({ emphasized = false }: { emphasized?: boolean }) => (
  <ArrowRight className={cn('mt-2 h-4 w-4 shrink-0', emphasized ? 'text-brand-500' : 'text-slate-300')} aria-hidden="true" />
);

/** One Current Learning Target card: the next pending topic in the student's REAL active adaptive learning path, with the real reason, and the surrounding steps. */
export function FocusCard({ focus }: { focus: Focus }) {
  const { courses } = useCourses();
  const code = focus.courseCode.toLowerCase();
  const courseId = courses.find((c) => c.code.toLowerCase() === code)?.id;
  const path = useApiData(() => (courseId ? learnerApi.getLearningPath<PathResponse>(courseId).catch(() => null) : Promise.resolve(null)), [courseId]);
  const items = path.data?.items ?? [];
  const idx = items.findIndex((i) => i.topicId === focus.topicId);
  const next = idx >= 0 && idx < items.length - 1 ? items[idx + 1].topic.name : null;
  return (
    <Card className="overflow-hidden border-brand-100 bg-lavender/50 p-6 md:p-8" data-testid="focus-card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand-700"><Target className="h-3.5 w-3.5" aria-hidden="true" /> {focus.courseCode}{focus.isRevision ? ' · revision' : ''}</p>
          <h3 className="mt-1 text-xl font-bold tracking-tight text-slate-900 md:text-2xl">{focus.topic}</h3>
          {focus.currentMastery !== null ? <div className="mt-0.5 text-sm font-medium text-slate-700">{focus.currentMastery}% Mastery</div> : <div className="mt-0.5 text-sm font-medium text-slate-600">Not yet assessed</div>}
          <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-slate-600">{focus.reason}</p>
        </div>
        <Link to={`/materials?course=${code}&topic=${focus.topicId}`} className={cn(buttonVariants({ size: 'md' }), 'shrink-0')}>Study this topic <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" /></Link>
      </div>
      <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50/50 px-3 py-3 sm:px-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Your learning sequence</p>
          {idx >= 0 && <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">Step {idx + 1}{items.length ? ` of ${items.length}` : ''}</span>}
        </div>
        <div className="flex items-start gap-2 overflow-x-auto pb-1" aria-label="Your next steps in this learning path">
          <PathNode name={focus.topic} state="current" />
          {next ? <><Arrow emphasized /><PathNode name={next} state="next" /></> : <span className="mt-6 text-xs font-medium text-slate-500">{idx >= 0 ? 'Last topic in this path' : 'Next topic will appear here'}</span>}
        </div>
        {next && <p className="mt-2 text-[11px] text-slate-600">Finish <span className="font-semibold text-brand-800">{focus.topic}</span>, then continue to <span className="font-semibold text-brand-800">{next}</span>.</p>}
      </div>
    </Card>
  );
}

export default function CurrentLearningTarget() {
  const { data, error, loading, reload } = useApiData(() => learnerApi.getFocus<{ focuses: Focus[] }>(), []);
  return (
    <section aria-labelledby="targetTitle">
      <div className="mb-4">
        <h2 id="targetTitle" className="mb-1 text-lg font-bold text-slate-800">Current Learning Target</h2>
        <p className="text-xs text-slate-600">See what to study now and which topic comes next on your adaptive path.</p>
      </div>
      <div className="space-y-4" id="ovCurrentTarget">
        {loading && <CardSkeleton rows={3} label="Loading your current learning target…" />}
        {error && <ErrorState message={`Could not load your current learning target: ${error}`} onRetry={reload} />}
        {data && data.focuses.length === 0 && (
          <Card className="p-6 text-center md:p-8">
            <p className="mb-3 text-sm text-slate-600">Complete a diagnostic assessment to get your personalized learning target.</p>
            <Link to="/diagnostic" className={cn(buttonVariants({ size: 'sm' }))}>Start Diagnostic →</Link>
          </Card>
        )}
        {data?.focuses.map((f) => <FocusCard key={f.courseCode} focus={f} />)}
      </div>
    </section>
  );
}
