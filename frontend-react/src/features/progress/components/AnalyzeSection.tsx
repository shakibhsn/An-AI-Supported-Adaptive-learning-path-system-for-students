import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { progressApi } from '@/features/progress/services/progressApi';
import { SectionCard } from '@/components/shared/SectionCard';

export function AnalyzeSection({ courseId }: { courseId: string }) {
  const [state, setState] = useState<{ busy: boolean; result?: { analysis: string; source?: string }; error?: string }>({ busy: false });
  async function run() {
    setState({ busy: true });
    try { setState({ busy: false, result: await progressApi.analyze<{ analysis: string; source?: string }>({ body: { courseId } }) }); }
    catch (e) { setState({ busy: false, error: e instanceof Error ? e.message : 'Unknown error' }); }
  }
  return (
    <SectionCard title="AI Progress Insight" sub="Sends only your real stored mastery/activity/practice numbers to the AI - it never invents a statistic."
      action={<Button size="sm" id="analyzeProgressBtn" disabled={state.busy} onClick={() => void run()}>{state.busy ? 'Analyzing…' : 'Analyze My Progress'}</Button>}>
      <div id="analyzeProgressResult" aria-live="polite">
        {state.error && <p role="alert" className="text-sm text-red-700">Could not analyze progress: {state.error}</p>}
        {state.result && (
          <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-4">
            {state.result.source === 'fallback' && <p className="mb-1 text-[11px] font-semibold text-amber-800">AI temporarily unavailable - showing a data summary instead.</p>}
            <p className="text-sm leading-relaxed text-slate-700">{state.result.analysis}</p>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
