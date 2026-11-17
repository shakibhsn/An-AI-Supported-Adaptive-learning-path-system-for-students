import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { OnboardingPath } from '@/types/api';

const REASON: Record<string, { label: string; cls: string }> = {
  self_reported: { label: 'You selected this', cls: 'border-brand-200 bg-brand-50 text-brand-800' },
  prerequisite: { label: 'Prerequisite', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
  foundation: { label: 'Foundation topic', cls: 'border-sky-200 bg-sky-50 text-sky-800' },
  course_structure: { label: 'Course order', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
};

/** The ordered topics of an initial path. Shows why each topic is there; shows NO mastery score (self-reported is not assessed). */
export default function PathList({ path, startTopicId }: { path: Pick<OnboardingPath, 'items' | 'recommendedStartTopicId'>; startTopicId?: string | null }) {
  const start = startTopicId ?? path.recommendedStartTopicId;
  return (
    <ol className="space-y-2" id="onbPathList" aria-label="Your learning path, in order">
      {path.items.map((i) => {
        const r = REASON[i.reason] ?? REASON.course_structure; const isStart = i.topicId === start;
        return (
          <li key={i.topicId} data-topic-name={i.name} className={cn('flex items-center gap-3 rounded-xl border p-3', isStart ? 'border-brand-400 bg-brand-50/60' : 'border-slate-200 bg-white')}>
            <span className={cn('flex h-7 min-w-7 items-center justify-center rounded-full text-xs font-bold', isStart ? 'bg-brand-500 text-ink' : 'bg-slate-100 text-slate-700')}>{i.sequenceOrder}</span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold text-slate-900">{i.name}{i.isRevision ? ' (revision)' : ''}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <Badge className={cn('rounded-full border px-2 text-[10px] font-semibold', r.cls)}>{r.label}</Badge>
                {isStart && <Badge className="rounded-full border border-brand-300 bg-brand-100 px-2 text-[10px] font-bold text-brand-900">Start here</Badge>}
                <span className="text-[11px] text-slate-600">about {i.estimatedMinutes} min</span>
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
