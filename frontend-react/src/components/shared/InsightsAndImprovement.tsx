import { cn } from '@/lib/utils';
import type { AssessmentImprovement, Insight } from '@/types/api';

const INSIGHT_TONE: Record<string, string> = {
  improvement: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  weak_area: 'border-amber-200 bg-amber-50 text-amber-800',
  activity: 'border-brand-200 bg-brand-50 text-brand-700',
};

/** Deterministic, data-only observations (no AI call); each text already comes phrased from the backend. */
export function InsightsList({ insights }: { insights: Insight[] }) {
  return (
    <ul className="space-y-2">
      {insights.map((i, n) => (
        <li key={`${i.type}-${n}`} className={cn('flex items-start gap-2.5 rounded-xl border p-2.5', INSIGHT_TONE[i.type] || 'border-slate-200 bg-slate-50 text-slate-700')}>
          <span className="text-sm font-semibold">{i.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** First vs. most recent completed assessment per topic (real attempts only). `verbose` uses the Profile page's longer labels. */
export function ImprovementList({ results, verbose }: { results: AssessmentImprovement[]; verbose?: boolean }) {
  return (
    <div className="space-y-2">
      {results.map((r) => (
        <div key={r.topicId} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
          <div className="mb-1.5 text-sm font-bold text-slate-900">{r.topic}</div>
          {r.hasPrevious ? (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span>{verbose ? 'Initial Assessment' : 'Initial'}: <span className="font-bold text-slate-800">{r.initialPercentage}%</span></span>
              <span>{verbose ? 'Latest Assessment' : 'Latest'}: <span className="font-bold text-slate-800">{r.latestPercentage}%</span></span>
              <span className={cn('font-bold', r.improvement >= 0 ? 'text-emerald-700' : 'text-red-700')}>{r.improvement >= 0 ? '+' : ''}{r.improvement} points</span>
            </div>
          ) : <p className="text-xs text-slate-600">No previous assessment available. Latest score: <span className="font-bold text-slate-800">{r.latestPercentage}%</span></p>}
        </div>
      ))}
    </div>
  );
}
