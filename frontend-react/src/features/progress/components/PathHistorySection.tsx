import { Check, Sparkles } from 'lucide-react';
import { type ApiData } from '@/hooks/useApiData';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { PathHistory } from '@/types/api';
import { AsyncSection, SectionCard } from '@/components/shared/SectionCard';

export function PathHistorySection({ s }: { s: ApiData<PathHistory> }) {
  const sub = s.data ? (s.data.hasPrevious ? (s.data.message || 'Your learning path has not changed since it was last generated.') : 'This is your first generated path for this course - it will update automatically as your mastery changes.') : 'How your adaptive path has changed as your mastery updated.';
  return (
    <SectionCard title="Learning Path History" sub={sub}>
      <AsyncSection state={s} what="path history">
        {(d) => {
          if (!d.hasPrevious) {
            return d.current.length ? (
              <ol className="space-y-1.5">{d.current.map((i) => <li key={i.sequenceOrder} className="flex items-center gap-2 py-1 text-sm text-slate-700"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600">{i.sequenceOrder}</span>{i.topic}{i.isRevision && <span className="text-[10px] text-slate-600">(revision)</span>}</li>)}</ol>
            ) : <p className="text-sm text-slate-600">No active learning path yet - generate one from the AI Study Plan screen.</p>;
          }
          const completed = d.comparison.filter((c) => c.status === 'completed');
          const current = d.comparison.filter((c) => c.status === 'carried_over' || c.status === 'new').sort((a, b) => (a.sequenceOrder ?? 0) - (b.sequenceOrder ?? 0));
          if (completed.length + current.length === 0) return <p className="text-sm text-slate-600">Your path is fully up to date.</p>;
          return (
            <ul className="space-y-1.5">
              {completed.map((c) => <li key={`d-${c.topic}`} className="flex items-center gap-2 py-1 text-sm"><Check className="h-4 w-4 text-emerald-700" aria-hidden="true" /><span className="text-slate-600 line-through">{c.topic}</span><Badge variant="success">Mastered - dropped from path</Badge></li>)}
              {current.map((c) => <li key={`c-${c.topic}`} className="flex items-center gap-2 py-1 text-sm"><Sparkles className={cn('h-3.5 w-3.5', c.status === 'new' ? 'text-amber-700' : 'text-brand-700')} aria-hidden="true" /><span className="font-medium text-slate-800">{c.topic}</span>{c.status === 'new' && <Badge>New</Badge>}</li>)}
            </ul>
          );
        }}
      </AsyncSection>
    </SectionCard>
  );
}
