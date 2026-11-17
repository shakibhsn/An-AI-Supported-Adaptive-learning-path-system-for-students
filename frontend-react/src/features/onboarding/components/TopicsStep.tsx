import { Button } from '@/components/ui/button';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { OnboardingMode, TopicRow } from '@/types/api';

const OPTIONS: { mode: Exclude<OnboardingMode, 'specific'>; title: string; text: string }[] = [
  { mode: 'not_sure', title: "I'm not sure yet", text: 'We will suggest a beginner-friendly starting sequence from the course structure.' },
  { mode: 'basics', title: 'I want to start from basics', text: 'Begin with the foundational topics of the course.' },
  { mode: 'whole_course', title: 'I want to improve the whole course', text: 'A broader path through every topic, in prerequisite order.' },
];

/** Step 2: the student's OWN view of what is difficult ("Self-Reported Weak Topics"), or a starting preference. No test is taken. */
export default function TopicsStep({ topics, loading, error, reload, courseName, mode, topicIds, onToggleTopic, onMode, onBack, onNext }: {
  topics: TopicRow[]; loading: boolean; error: string | null; reload: () => void; courseName: string; mode: OnboardingMode; topicIds: string[];
  onToggleTopic: (id: string) => void; onMode: (m: Exclude<OnboardingMode, 'specific'>) => void; onBack: () => void; onNext: () => void;
}) {
  const none = mode === 'specific' && topicIds.length === 0;
  return (
    <div data-testid="onb-step-topics">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl" id="onbHeading" tabIndex={-1}>Which topics do you find difficult or want to improve?</h1>
      <p className="mb-1 mt-1 text-sm text-slate-600">{courseName}. Choose as many or as few as you like.</p>
      <p className="mb-5 text-xs text-slate-600">These are your <strong>Self-Reported Weak Topics</strong>. They help us create an <strong>initial</strong> learning plan; they are your own view, not a test result. No assessment is required, and the plan improves as you study.</p>

      {loading && <CardSkeleton rows={3} label="Loading topics…" className="border-0 p-0 shadow-none" />}
      {error && <ErrorState message={`Could not load topics: ${error}`} onRetry={reload} />}
      {!loading && !error && topics.length === 0 && <EmptyState>This course has no topics yet, so a learning path cannot be built. Please go back and choose another course.</EmptyState>}

      <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Topics you find difficult" id="onbTopics">
        {topics.map((t) => {
          const on = mode === 'specific' && topicIds.includes(t.id);
          return (
            <label key={t.id} data-topic-name={t.name} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition focus-within:ring-2 focus-within:ring-brand-300', on ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white hover:bg-slate-50')}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500" checked={on} onChange={() => onToggleTopic(t.id)} />
              <span className="min-w-0"><span className="block break-words text-sm font-semibold text-slate-900">{t.name}</span>{t.description ? <span className="mt-0.5 line-clamp-2 block break-words text-xs text-slate-600">{t.description}</span> : null}</span>
            </label>
          );
        })}
      </fieldset>

      <div className="mb-2 mt-6 text-xs font-bold uppercase tracking-wider text-slate-600">Or choose a starting option</div>
      <div role="radiogroup" aria-label="Starting option" className="grid grid-cols-1 gap-2" id="onbOptions">
        {OPTIONS.map((o) => {
          const on = mode === o.mode;
          return (
            <label key={o.mode} data-option={o.mode} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition focus-within:ring-2 focus-within:ring-brand-300', on ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white hover:bg-slate-50')}>
              <input type="radio" name="onb-option" className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500" checked={on} onChange={() => onMode(o.mode)} />
              <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{o.title}</span><span className="mt-0.5 block text-xs text-slate-600">{o.text}</span></span>
            </label>
          );
        })}
      </div>
      {none && <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700" id="onbNoneNote" role="note">Nothing selected: we will start you with beginner-friendly topics of this course.</p>}

      <div className="mt-6 flex gap-3">
        <Button variant="outline" size="lg" id="onbBack" onClick={onBack}>← Back</Button>
        <Button size="lg" className="flex-1" id="onbContinue" disabled={loading || !!error || topics.length === 0} onClick={onNext}>Continue →</Button>
      </div>
    </div>
  );
}
