import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { Stem } from '@/components/shared/QuestionStem';
import { Field, INPUT, Tag, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { FinalTestReview, ReviewAnswer, RubricCriterion } from '@/features/admin/types';

const FT_REASON: Record<string, string> = { NO_USABLE_RUBRIC: 'No usable rubric', PROVIDER_NOT_READY: 'AI grader not ready', REVIEW_ONLY_MODE: 'AI grading is off', MALFORMED_RESPONSE: 'Unusable AI reply', PROVIDER_FAILURE: 'AI unavailable', QUOTA_EXHAUSTED: 'Daily AI limit reached', RATE_LIMITED: 'AI rate-limited', TIMED_OUT_WAITING: 'Waited too long', LOW_CONFIDENCE: 'Low confidence', MODEL_REQUESTED_REVIEW: 'AI asked for review', EVIDENCE_NOT_FOUND: 'No supporting quote', POSSIBLE_PROMPT_INJECTION: 'Possible prompt injection' };

/** Final Test answers a person must confirm (Teacher Review). The attempt completes when its last answer is confirmed. */
export function FinalTestReview() {
  const say = useSay();
  const [items, setItems] = useState<{ rv: FinalTestReview; a: ReviewAnswer }[] | null>(null);
  const [vals, setVals] = useState<Record<string, { m: number; n: string }>>({});
  useEffect(() => { void dev<{ reviews?: FinalTestReview[] }>('/final-test/reviews').then((r) => { if (!r.ok) { say(errOf(r), true); setItems([]); return; } setItems((r.data.reviews || []).flatMap((rv) => rv.answers.map((a) => ({ rv, a })))); }); }, [say]);
  if (!items) return <LoadingState label="Loading answers waiting for review…" />;
  async function confirm(rv: FinalTestReview, a: ReviewAnswer) {
    const key = `${rv.attemptId}|${a.questionId}`; const sug = a.ai?.suggestedAwarded ?? null; const v = vals[key] ?? { m: sug ?? 0, n: '' };
    const x = await dev(`/final-test/reviews/${rv.attemptId}`, { method: 'POST', body: { decisions: [{ questionId: a.questionId, awarded: Number(v.m), note: v.n }] } });
    if (!x.ok) { say(errOf(x), true); return; }
    say(x.data.status === 'completed' ? 'Confirmed. The attempt is complete.' : `Confirmed. ${x.data.remaining} answer(s) left in this attempt.`);
    setItems((s) => (s ?? []).filter((y) => !(y.rv.attemptId === rv.attemptId && y.a.questionId === a.questionId)));
  }
  return (
    <div className="space-y-3" id="ftReviewList">
      {items.length === 0 && <p className="text-xs text-slate-600">No Final Test answers are waiting for review.</p>}
      {items.map(({ rv, a }) => {
        const key = `${rv.attemptId}|${a.questionId}`; const sug = a.ai && a.ai.suggestedAwarded !== null && a.ai.suggestedAwarded !== undefined ? a.ai.suggestedAwarded : null; const v = vals[key] ?? { m: sug ?? 0, n: '' };
        return (
          <div key={key} className="space-y-2 rounded-xl border border-slate-200 p-3" data-attempt={rv.attemptId} data-q={a.questionId}>
            <div className="flex flex-wrap items-center gap-2">
              {(a.reasons || []).map((x: string) => <Tag key={x} tone="amber">{FT_REASON[x] || x}</Tag>)}
              <span className="text-[11px] text-slate-600">{rv.courseCode || ''} · {rv.topicName || ''} · {rv.student?.name || 'student'}{rv.student?.studentId ? ` (${rv.student.studentId})` : ''}{rv.isDevTest ? ' · testing session' : ''}</span>
            </div>
            <div className="text-xs"><Stem text={a.question} /></div>
            <p className="text-[11px] font-bold text-slate-600">Student answer (untrusted text)</p>
            <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs text-slate-800">{a.answerText || '(empty)'}</p>
            {(a.rubric || []).map((k: RubricCriterion, i: number) => <p key={i} className="text-[11px] text-slate-700">• {k.text} ({k.marks})</p>)}
            {a.reference?.modelAnswer && <p className="whitespace-pre-wrap text-[11px] text-slate-700">Model answer: {a.reference.modelAnswer}</p>}
            {sug !== null && <p className="text-[11px] text-violet-800">AI suggestion (not counted): {sug} / {a.maxMarks}{typeof a.ai?.confidence === 'number' ? ` · confidence ${a.ai?.confidence}` : ''}{a.ai?.feedback ? ` · ${a.ai?.feedback}` : ''}</p>}
            <div className="flex flex-wrap items-end gap-2">
              <Field label={`Marks (max ${a.maxMarks})`}><input type="number" min={0} max={a.maxMarks} step={0.5} className={`${INPUT} w-24 ft-marks`} value={v.m} onChange={(e) => setVals((x) => ({ ...x, [key]: { ...v, m: Number(e.target.value) } }))} /></Field>
              <input type="text" className={`${INPUT} min-w-[10rem] flex-1`} placeholder="Short note (kept in the audit log)" aria-label="Short note (kept in the audit log)" value={v.n} onChange={(e) => setVals((x) => ({ ...x, [key]: { ...v, n: e.target.value } }))} />
              <button type="button" className={`${VBTN} ft-confirm`} onClick={() => void confirm(rv, a)}>Confirm marks</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
