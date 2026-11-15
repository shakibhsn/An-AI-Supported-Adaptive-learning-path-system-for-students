import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { DBTN, Field, INPUT, Tag, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { GradingJob, GradingStats, RubricCriterion } from '@/features/admin/types';

/** Grading and AI status: the queue numbers and the course-exam answers waiting for a person (settle or re-grade). */
export function Grading() {
  const say = useSay();
  const [d, setD] = useState<{ s: GradingStats; jobs: GradingJob[] } | null>(null);
  const [marks, setMarks] = useState<Record<string, { m: number; n: string }>>({});
  const load = useCallback(async () => {
    const [sr, qr] = await Promise.all([dev('/grading/stats'), dev('/grading/queue?limit=50')]); if (!sr.ok) { say(errOf(sr), true); return; }
    setD({ s: sr.data, jobs: qr.ok ? qr.data.jobs : [] });
  }, [say]);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <LoadingState label="Loading the grading queue…" />;
  const s = d.s;
  async function act(j: GradingJob, kind: 'review' | 'requeue') {
    const v = marks[j.id] ?? { m: j.provisionalMarks, n: '' };
    const r = await dev(`/grading/jobs/${j.id}/${kind}`, { method: 'POST', body: kind === 'review' ? { awardedMarks: Number(v.m), note: v.n } : {} });
    if (!r.ok) { say(errOf(r), true); return; } say(kind === 'review' ? 'Settled.' : 'Requeued.'); setD((x) => x && { ...x, jobs: x.jobs.filter((y) => y.id !== j.id) });
  }
  return (
    <>
      <p className="text-xs text-slate-700" id="cxGradingStats">Queued {s.queued} · running {s.running} · waiting for review {s.needsReview} · done {s.done} · oldest queued {s.oldestQueuedSeconds} s · model calls last hour {s.callsLastHour} (retries {s.retriesLastHour}) · budgets {s.budgets.rpm} req/min, {s.budgets.tpm} tokens/min, concurrency {s.budgets.workerConcurrency}{s.budgets.enabled ? '' : ' (worker OFF)'}</p>
      <div className="space-y-2" id="cxReviewQueue">
        {d.jobs.length === 0 && <p className="text-xs text-slate-600">No answers are waiting for review.</p>}
        {d.jobs.map((j) => {
          const v = marks[j.id] ?? { m: j.provisionalMarks, n: '' };
          return (
            <div key={j.id} className="space-y-2 rounded-xl border border-slate-200 p-3" data-job={j.id}>
              <Tag tone="amber">{j.reason || 'REVIEW'}</Tag>
              <p className="whitespace-pre-wrap text-xs font-semibold text-slate-900">{j.stem}</p>
              <p className="text-[11px] font-bold text-slate-600">Student answer (untrusted text)</p>
              <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs text-slate-800">{j.answerText || '(empty)'}</p>
              {(Array.isArray(j.rubric) ? (j.rubric as RubricCriterion[]) : []).map((k, i: number) => <p key={i} className="text-[11px] text-slate-700">• {k.text} ({k.marks})</p>)}
              <div className="flex flex-wrap items-end gap-2">
                <Field label={`Marks (max ${j.maxMarks}, provisional ${j.provisionalMarks})`}><input type="number" min={0} max={j.maxMarks} step={0.5} className={`${INPUT} w-24`} value={v.m} onChange={(e) => setMarks((x) => ({ ...x, [j.id]: { ...v, m: Number(e.target.value) } }))} /></Field>
                <input type="text" className={`${INPUT} min-w-[10rem] flex-1`} placeholder="Short note" aria-label="Short note" value={v.n} onChange={(e) => setMarks((x) => ({ ...x, [j.id]: { ...v, n: e.target.value } }))} />
                <button type="button" className={VBTN} onClick={() => void act(j, 'review')}>Settle</button>
                <button type="button" className={DBTN} onClick={() => void act(j, 'requeue')}>Re-grade with AI</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
