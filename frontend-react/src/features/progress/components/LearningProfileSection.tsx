import { fmtMinutes } from '@/lib/format';
import { type ApiData } from '@/hooks/useApiData';
import { cn } from '@/lib/utils';
import type { LearningProfile } from '@/types/api';
import { AsyncSection, SectionCard } from '@/components/shared/SectionCard';

export function LearningProfileSection({ s }: { s: ApiData<LearningProfile> }) {
  const tags = (list: string[], cls: string) => list.length ? list.map((t) => <span key={t} className={cn('mb-1 mr-1 inline-block rounded-full border px-2 py-0.5 text-[11px] font-bold', cls)}>{t}</span>) : <span className="text-xs text-slate-600">None yet</span>;
  return (
    <SectionCard title="Learning Profile" sub="Built from your actual usage - not a one-time survey answer.">
      <AsyncSection state={s} what="your learning profile">
        {(p) => (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-bold text-slate-600">Strong Topics</div>{tags(p.strongTopics, 'border-emerald-200 bg-emerald-50 text-emerald-800')}
              <div className="mb-1 mt-3 text-xs font-bold text-slate-600">Developing</div>{tags(p.developingTopics, 'border-amber-200 bg-amber-50 text-amber-800')}
              <div className="mb-1 mt-3 text-xs font-bold text-slate-600">Needs Improvement</div>{tags(p.needsImprovementTopics, 'border-red-200 bg-red-50 text-red-700')}
            </div>
            <dl className="space-y-2 text-xs">
              {([['Today', fmtMinutes(p.activity.todaySeconds)], ['This Week', fmtMinutes(p.activity.weekSeconds)], ['Overall', fmtMinutes(p.activity.overallSeconds)]] as const).map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-600">{k}</dt><dd className="font-bold text-slate-800">{v}</dd></div>)}
              <div className="flex justify-between border-t border-slate-100 pt-2"><dt className="text-slate-600">Practice Accuracy</dt><dd className="font-bold text-slate-800">{p.practiceAccuracy === null ? 'No practice yet' : `${p.practiceAccuracy}%`}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Preferred Resource</dt><dd className="font-bold text-slate-800">{p.preferredResourceType || 'Not enough data'}</dd></div>
              <p className="mt-1 text-[11px] italic text-slate-600">{p.preferredResourceBasis}</p>
            </dl>
          </div>
        )}
      </AsyncSection>
    </SectionCard>
  );
}
