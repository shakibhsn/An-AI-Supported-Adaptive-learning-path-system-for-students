import { type ApiData } from '@/hooks/useApiData';
import ProgressRing from '@/components/shared/ProgressRing';
import  { STATUS_BAR, STATUS_TEXT } from '@/components/shared/MasteryMapGrid';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { TopicProgress } from '@/types/api';
import { AsyncSection, SectionCard } from '@/components/shared/SectionCard';

export function Stats({ s, code, done, total }: { s: ApiData<{ progress: TopicProgress[] }>; code: string; done: number; total: number }) {
  return (
    <AsyncSection state={s} what="progress">
      {({ progress }) => {
        if (progress.length === 0) return <EmptyState>No diagnostic data yet for this course. Take the diagnostic quiz first.</EmptyState>;
        const avg = Math.round(progress.reduce((n, t) => n + t.currentMastery, 0) / progress.length);
        const mastered = progress.filter((t) => t.status === 'Mastered').length;
        const weakest = [...progress].sort((a, b) => a.currentMastery - b.currentMastery)[0];
        return (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" id="progressStats">
              <Card className="flex items-center gap-4 p-5"><ProgressRing value={total ? (done / total) * 100 : 0} size={64} stroke={7} label={`${code.toUpperCase()} topics completed`} center={<span className="text-[13px]">{done}/{total}</span>} /><div><div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Topics Completed</div><div className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900">{done} / {total}</div><div className="text-xs text-slate-600">Final Tests passed</div></div></Card>
              <Card className="p-5"><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Current Target Gap</div><div className="text-lg font-bold leading-snug text-red-700">{weakest.topic} ({weakest.currentMastery}%)</div><div className="mt-1 text-xs text-slate-600">Next diagnostic focus</div></Card>
              <Card className="p-5"><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Topics Mastered</div><div className="text-2xl font-bold tracking-tight text-slate-900">{mastered} / {progress.length}</div><div className="mt-1 text-xs text-slate-600">Assessed topics at 80% or more</div></Card>
              <Card className="p-5"><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{code.toUpperCase()} Overall Mastery</div><div className="text-2xl font-bold tracking-tight text-slate-900">{avg}%</div><div className="mt-1 text-xs text-slate-600">Average of assessed topics</div></Card>
            </div>
            <SectionCard title={`${code.toUpperCase()} Topic Proficiency Details`}>
              <div className="space-y-3" id="progressDetails">
                {progress.map((t) => (
                  <div key={t.topic}>
                    <div className="mb-1 flex justify-between gap-3 text-xs font-semibold">
                      <span className={t.improvement ? 'font-bold text-brand-700' : ''}>{t.topic}{t.improvement ? ' (Remediated!)' : ''}</span>
                      <span className={cn('font-bold', STATUS_TEXT[t.status] || 'text-red-700')}>{t.currentMastery}% {t.status}{t.previousMastery !== null ? ` (▲ from ${t.previousMastery}%)` : ''}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100"><div className={cn('h-2 rounded-full', STATUS_BAR[t.status] || 'bg-red-600')} style={{ width: `${t.currentMastery}%` }} /></div>
                  </div>
                ))}
              </div>
            </SectionCard>
          </>
        );
      }}
    </AsyncSection>
  );
}
