import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/state';
import type { OnboardingPath } from '@/types/api';
import PathList from './PathList';

/** Step 3: the initial learning path built from the selections (a preview: nothing is saved until the student confirms). */
export default function PathStep({ path, loading, error, retry, saving, saveError, onBack, onSave }: {
  path: OnboardingPath | null; loading: boolean; error: string | null; retry: () => void; saving: boolean; saveError: string | null; onBack: () => void; onSave: () => void;
}) {
  return (
    <div data-testid="onb-step-path">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl" id="onbHeading" tabIndex={-1}>{path?.title || 'Your Personalized Learning Path'}</h1>
      {loading && <div className="mt-4"><LoadingState label="Building your learning path…" /></div>}
      {error && <div className="mt-4"><ErrorState message={`Could not build your learning path: ${error}`} onRetry={retry} /></div>}
      {path && (
        <>
          <p className="mb-4 mt-2 text-sm leading-relaxed text-slate-700" id="onbExplanation">{path.explanation}</p>
          {path.selfReportedTopics.length > 0 && (
            <Card className="mb-4 border-slate-200 bg-slate-50 p-3.5" id="onbSelfReported">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Self-Reported Weak Topics (your selection)</div>
              <p className="mt-1 break-words text-sm font-semibold text-slate-900">{path.selfReportedTopics.map((t) => t.name).join(', ')}</p>
            </Card>
          )}
          {path.fallbackReason === 'no_selection' && <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700" role="note">You did not select any topics, so this path starts with beginner-friendly topics of the course.</p>}
          {path.items.length === 0
            ? <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700" id="onbEmptyPath">You have already completed the topics for this selection, so there is nothing new to schedule. You can still go back and change your choices.</p>
            : <PathList path={path} />}
          {path.limitations.map((l) => <p key={l} className="mt-3 text-xs text-slate-600" role="note">{l}</p>)}
          <p className="mt-4 text-xs text-slate-600">This is a starting plan. It becomes more personalized as you study and complete assessments, and it never changes your marks or progress.</p>
        </>
      )}
      {saveError && <p role="alert" className="mt-3 text-sm font-semibold text-red-700" id="onbSaveError">{saveError}</p>}
      <div className="mt-6 flex gap-3">
        <Button variant="outline" size="lg" id="onbBack" onClick={onBack} disabled={saving}>← Back</Button>
        <Button size="lg" className="flex-1" id="onbSave" onClick={onSave} disabled={saving || loading || !path}>{saving ? 'Saving your path…' : 'Save my learning path'}</Button>
      </div>
    </div>
  );
}
