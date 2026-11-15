import { Link } from 'react-router-dom';
import { useApiData } from '@/hooks/useApiData';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state';
import { learnerApi } from '@/services/api/learnerApi';

export interface ActivityItem { type: string; label: string; subLabel: string | null; timestamp: string }

/** Recent Learning Activity (the Classic card): the last few REAL completed records (materials, practice, assessments, diagnostics, tracked viewing), newest first, each with a green tick. */
export default function RecentActivity() {
  const { data, error, loading, reload } = useApiData(() => learnerApi.getActivity<{ items: ActivityItem[] }>(5), []);
  return (
    <section className="hub-card rounded-2xl p-6" aria-labelledby="recentActivityTitle">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="recentActivityTitle" className="text-base font-bold text-slate-900">Recent Learning Activity</h2>
        <Link to="/profile" className="shrink-0 text-xs font-bold text-brand-600 hover:underline">View All Activity →</Link>
      </div>
      <div id="ovRecentActivity" className="space-y-3">
        {loading && <CardSkeleton rows={3} label="Loading recent activity…" className="border-0 p-0 shadow-none" />}
        {error && <ErrorState message={`Could not load recent activity: ${error}`} onRetry={reload} />}
        {data && data.items.length === 0 && <p className="text-sm text-slate-600">No activity yet - complete a material, practice set, or assessment to see it here.</p>}
        {data?.items.map((it, i) => (
          <div key={`${it.timestamp}-${i}`} className="flex items-start gap-2.5">
            <span className="mt-0.5 shrink-0 text-sm font-bold text-emerald-700" aria-hidden="true">✓</span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-800">{it.label}</div>
              {it.subLabel && <div className="text-xs text-slate-500">{it.subLabel}</div>}
            </div>
            <div className="shrink-0 whitespace-nowrap text-[10px] text-slate-500">{new Date(it.timestamp).toLocaleDateString()}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
