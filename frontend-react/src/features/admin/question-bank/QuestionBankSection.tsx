import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { DBTN, Field, INPUT, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { SectionProps } from '@/features/admin/shared/sectionProps';
import type { BankQuestion } from '@/features/admin/types';
import { NewQuestion } from '@/features/admin/question-bank/NewQuestion';
import { QuestionRow } from '@/features/admin/question-bank/QuestionRow';

/** The question bank (and, with the UNVERIFIED preset, the verification queue). */
export default function DevBank({ code, topics, state, preset }: SectionProps & { preset?: { verification?: string } }) {
  const say = useSay();
  const [f, setF] = useState({ topicId: '', type: '', verification: preset?.verification || '', publication: '' });
  const [list, setList] = useState<BankQuestion[] | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(async (filter = f) => {
    const qs = new URLSearchParams({ course: code, limit: '100' }); if (filter.topicId) qs.set('topicId', filter.topicId); if (filter.type) qs.set('type', filter.type); if (filter.verification) qs.set('verification', filter.verification); if (filter.publication) qs.set('publication', filter.publication);
    const r = await dev(`/question-bank/questions?${qs.toString()}`); if (!r.ok) { say(errOf(r), true); setList([]); return; } setList(r.data.questions);
  }, [code, f, say]);
  useEffect(() => { void load(); }, [code]);   // eslint-disable-line react-hooks/exhaustive-deps
  const S = (k: keyof typeof f, label: string, opts: [string, string][]) => <Field label={label}><select id={`cxQ${k}`} className={INPUT} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>;
  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        {S('topicId', 'Topic', [['', 'All topics'], ...topics.map((t) => [t.id, t.name] as [string, string])])}
        {S('type', 'Type', [['', 'All types'], ['PROBLEM_SOLVING', 'Problem solving'], ['SHORT_ANSWER', 'Short theory']])}
        {S('verification', 'Verification', [['', 'Any verification'], ['UNVERIFIED', 'Unverified'], ['VERIFIED', 'Verified']])}
        {S('publication', 'Publication', [['', 'Any publication'], ['DRAFT', 'Draft'], ['PUBLISHED', 'Published']])}
        <button type="button" className={DBTN} id="cxQApply" onClick={() => void load()}>Apply</button>
        <button type="button" className={VBTN} id="cxQNew" onClick={() => setCreating((c) => !c)}>New question</button>
      </div>
      {creating && <NewQuestion code={code} topics={topics} done={() => { setCreating(false); void load(); }} />}
      <div className="space-y-2" id="cxQList">
        {!list ? <LoadingState label="Loading questions…" /> : list.length === 0 ? <p className="text-xs text-slate-600">No questions match.</p>
          : list.map((q) => <QuestionRow key={q.versionId} q={q} manager={state?.managerRole ?? null} reload={() => load()} />)}
      </div>
    </>
  );
}
