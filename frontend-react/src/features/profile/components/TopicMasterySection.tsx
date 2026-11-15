import { Link } from 'react-router-dom';
import { useCourses } from '@/features/courses';
import { useApiData } from '@/hooks/useApiData';
import { StatusDot } from '@/components/shared/MasteryMapGrid';
import StatusBadge from '@/components/shared/StatusBadge';
import type { MasteryMap } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';
import { AsyncSection, SectionCard } from '@/components/shared/SectionCard';

export function TopicMasterySection() {
  const { courses } = useCourses();
  const key = courses.map((c) => c.id).join(',');
  const s = useApiData(() => Promise.all(courses.map(async (c) => ({ code: c.code, map: await learnerApi.getMasteryMap<MasteryMap>(c.id) }))), [key]);
  return (
    <SectionCard spacerWhenNoSub title="Topic Mastery" sub="Real status per topic from stored assessment data. A 100% mastery score does not count as course completion until you pass that topic's Final Test." action={<Link to="/progress" className="text-xs font-bold text-brand-700 hover:underline">View Full Mastery Map →</Link>}>
      <AsyncSection state={s} what="topic mastery">
        {(all) => {
          const rows = all.flatMap(({ code, map }) => map.topics.filter((t) => t.status !== 'Not Started').map((t) => ({ code, ...t })));
          if (rows.length === 0) return <p className="text-sm text-slate-600">No topics assessed yet - complete a diagnostic or assessment to see mastery here.</p>;
          return (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" id="profileTopicMastery">
              {rows.map((t) => (
                <li key={`${t.code}-${t.topicId}`} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-3">
                  <StatusDot status={t.status} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-bold text-slate-900">{t.code.toUpperCase()} — {t.topic}</span><span className="shrink-0 text-xs font-semibold text-slate-600">{t.score}%</span></div>
                    <StatusBadge status={t.status} className="mt-1 px-2 py-0 text-[10px]" />
                  </div>
                </li>
              ))}
            </ul>
          );
        }}
      </AsyncSection>
    </SectionCard>
  );
}
