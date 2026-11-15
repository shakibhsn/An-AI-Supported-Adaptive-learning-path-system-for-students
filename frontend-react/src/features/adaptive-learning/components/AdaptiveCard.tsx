import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { AdvisorResponse } from '@/types/api';
import { adaptiveApi } from '@/features/adaptive-learning/services/adaptiveApi';

const ACTION_LABEL: Record<string, string> = { revise: 'Revise the materials', practise: 'Practise questions', attempt_assessment: 'Attempt the assessment', study_new: 'Start this topic' };

function Step({ step, label }: { step: { action: string; topic: string; reason: string } | null | undefined; label: string }) {
  if (!step) return null;
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4">
      <div className="mb-1 text-xs font-bold uppercase tracking-wider text-brand-700">{label}</div>
      <div className="text-sm font-bold text-slate-900">{ACTION_LABEL[step.action] || step.action}: {step.topic}</div>
      <p className="mt-1 text-xs text-slate-600">{step.reason}</p>
    </div>
  );
}

/**
 * Adaptive Learning for one course: the student's OWN priorities computed by the server from recorded results (always), plus the AI recommendation
 * when it is enabled. Read-only: it never changes scores, mastery, unlocks or the learning path. Same endpoint and states as the classic app.
 */
export default function AdaptiveCard({ courseId, courseCode }: { courseId: string; courseCode: string }) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; res: AdvisorResponse }>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  /** mode 'view' (opening the page) NEVER asks the AI: it returns the free result-based insights and a stored recommendation if one exists.
   *  mode 'generate' / 'refresh' is the student's own button press and may use AI capacity. */
  const load = useCallback(async (mode: 'view' | 'generate' | 'refresh') => {
    abortRef.current?.abort();
    const ctl = new AbortController(); abortRef.current = ctl;
    if (mode !== 'view') setRefreshing(true); else setState({ kind: 'loading' });
    try {
      const r = await adaptiveApi.advisorRaw<AdvisorResponse & { error?: string }>({ body: { courseId, refresh: mode === 'refresh', cacheOnly: mode === 'view' }, signal: ctl.signal });
      if (ctl.signal.aborted) return;
      if (!r.ok && !r.data.insights) throw new Error(r.data.message || r.data.error || `Request failed (${r.status})`);
      setState({ kind: 'ready', res: r.data });
    } catch (e) {
      if (ctl.signal.aborted) return;       // the student left the page or asked again: not an error
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'Unknown error' });
    } finally { if (abortRef.current === ctl) setRefreshing(false); }
  }, [courseId]);
  useEffect(() => { void load('view'); return () => abortRef.current?.abort(); }, [load]);

  const code = courseCode.toLowerCase();
  return (
    <Card id="adaptiveCard" className="p-6" aria-live="polite" data-state={state.kind}>
      {state.kind === 'loading' && <div className="min-h-[26rem] lg:min-h-[19rem]"><LoadingState label="Loading your adaptive recommendations…" /></div>}
      {state.kind === 'error' && (
        <>
          <h2 className="mb-1 text-base font-bold text-slate-900">Adaptive Learning</h2>
          <p role="alert" className="text-sm text-red-700">Could not load recommendations: {state.message}</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => void load('view')}>Try again</Button>
        </>
      )}
      {state.kind === 'ready' && (() => {
        const res = state.res;
        const ins = res.insights ?? { weakTopics: [], suggestedNext: null, dataSufficient: true, evidence: null, message: undefined };
        const ev = ins.evidence;
        const rep = res.report;
        return (
          <>
            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">Adaptive Learning</h2>
                <p className="text-xs text-slate-600">Based only on your recorded results{ev ? ` — ${ev.assessmentsCompleted} assessment${ev.assessmentsCompleted === 1 ? '' : 's'}, ${ev.practiceAnswers} practice answer${ev.practiceAnswers === 1 ? '' : 's'}, about ${ev.studyMinutes} min of tracked study` : ''}.</p>
              </div>
              {res.enabled && ins.dataSufficient !== false && <Button variant="secondary" size="sm" className="shrink-0" disabled={refreshing} onClick={() => void load(res.report ? 'refresh' : 'generate')}>{refreshing ? (res.report ? 'Updating…' : 'Generating…') : res.report ? 'Update recommendations' : 'Generate AI recommendations'}</Button>}
            </div>
            {ins.dataSufficient === false ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm text-slate-700">{ins.message || 'Not enough learning activity yet.'}</p>
                <Link to={`/assessments?course=${code}`} className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'mt-3')}>Go to Assessments</Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="min-w-0 space-y-3">
                  {rep ? (
                    <div className="space-y-3">
                      <p className="text-sm text-slate-700">{rep.summary}</p>
                      <Step step={rep.nextStep} label="Recommended next step" />
                      {rep.nextGoal && <div className="text-xs text-slate-700"><span className="font-bold">Next goal:</span> {rep.nextGoal}</div>}
                      {(rep.recommendedMaterials ?? []).length > 0 && (
                        <div>
                          <div className="mb-2 text-xs font-bold text-slate-700">Suggested materials</div>
                          <ul className="space-y-2">
                            {rep.recommendedMaterials!.map((m, i) => (
                              <li key={`${m.materialId ?? m.title}-${i}`} className="flex flex-col justify-between gap-2 rounded-lg border border-slate-100 p-2.5 sm:flex-row sm:items-center">
                                <div className="min-w-0">
                                  <div className="break-words text-xs font-bold text-slate-900">{m.title} <span className="font-normal text-slate-600">({m.topic}, {m.type}{m.completed ? ', completed' : ''})</span></div>
                                  <div className="text-xs text-slate-600">{m.why}</div>
                                </div>
                                <Link to={`/materials?course=${code}${m.materialId ? `&material=${encodeURIComponent(m.materialId)}` : ''}`} data-adaptive-materials className="shrink-0 text-xs font-bold text-brand-700 hover:underline">Open material →</Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {rep.encouragement && <p className="text-xs italic text-slate-600">{rep.encouragement}</p>}
                      <p className="text-[11px] text-slate-600">Generated by {res.fallback ? 'our backup assistant (Groq)' : (res.provider === 'groq' ? 'Groq AI' : 'Gemini Adaptive Learning Intelligence')}{res.generatedAt ? ` · ${new Date(res.generatedAt).toLocaleString()}` : ''}{res.unchanged ? ' · no new activity since this recommendation' : ''}</p>
                      {res.notice && <p className="text-xs text-amber-800">{res.notice}</p>}
                    </div>
                  ) : res.code === 'ADVISOR_DISABLED' ? (
                    <><Step step={ins.suggestedNext} label="Suggested next step (from your results)" /><p className="mt-2 text-xs text-slate-600">{res.message || 'AI recommendations are not enabled yet.'}</p></>
                  ) : res.notGenerated ? (
                    <><Step step={ins.suggestedNext} label="Suggested next step (from your results)" /><p className="mt-2 text-xs text-slate-600">{res.message}</p></>
                  ) : res.success === false ? (
                    <><Step step={ins.suggestedNext} label="Suggested next step (from your results)" /><p className="mt-2 text-xs text-amber-800">{res.message || 'AI recommendations are temporarily unavailable.'}</p></>
                  ) : <Step step={ins.suggestedNext} label="Suggested next step (from your results)" />}
                </div>
                <div className="min-w-0">
                  {ins.weakTopics.length > 0 ? (
                    <div>
                      <div className="mb-2 text-xs font-bold text-slate-700">Weak-topic priorities (from your results)</div>
                      <ul className="space-y-1.5">{ins.weakTopics.map((w) => <li key={w.topic} className="text-xs text-slate-600"><span className="font-bold text-slate-900">{w.topic}</span> — {w.reasons.join('; ')}</li>)}</ul>
                    </div>
                  ) : <p className="text-xs text-slate-600">No weak topics in your recorded results right now.</p>}
                </div>
              </div>
            )}
          </>
        );
      })()}
    </Card>
  );
}
