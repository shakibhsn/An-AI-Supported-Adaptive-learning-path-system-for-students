import { cn } from '@/lib/utils';
import type { MasteryMapTopic } from '@/types/api';

/** Colour for a mastery status: bars and dots (the same bands as the classic app; "Not Started" is neutral). */
export const STATUS_BAR: Record<string, string> = {
  Mastered: 'bg-emerald-500', Developing: 'bg-amber-500', 'Needs Improvement': 'bg-orange-500', 'Weak/Critical': 'bg-red-600', 'Not Started': 'bg-slate-300',
};
export const STATUS_TEXT: Record<string, string> = {
  Mastered: 'text-emerald-700', Developing: 'text-amber-700', 'Needs Improvement': 'text-orange-700', 'Weak/Critical': 'text-red-700',
};
export function StatusDot({ status }: { status: string }) {
  return <span className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', STATUS_BAR[status] || 'bg-slate-300')} aria-hidden="true" />;
}

/** Topic Mastery Map: real status per topic from the student's stored assessment data. */
export default function MasteryMapGrid({ topics }: { topics: MasteryMapTopic[] }) {
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" id="masteryMapGrid">
      {topics.map((t) => (
        <li key={t.topicId} title={t.reason || ''} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-3">
          <StatusDot status={t.status} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-bold text-slate-900">{t.topic}</span>
              <span className="shrink-0 text-xs font-semibold text-slate-600">{t.score === null ? '—' : `${t.score}%`}<span className="sr-only"> {t.status}</span></span>
            </div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100"><div className={cn('h-1.5 rounded-full', STATUS_BAR[t.status] || 'bg-slate-300')} style={{ width: `${t.score || 0}%` }} /></div>
          </div>
        </li>
      ))}
    </ul>
  );
}
