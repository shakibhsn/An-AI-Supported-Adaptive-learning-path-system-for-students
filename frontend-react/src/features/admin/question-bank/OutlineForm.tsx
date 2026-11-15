import { useState } from 'react';
import { DBTN, Field, INPUT } from '@/features/admin/shared/devUi';
import type { BankQuestion } from '@/features/admin/types';

export function OutlineForm({ q, post }: { q: BankQuestion; post: (path: string, body: unknown, ok: string) => Promise<boolean> }) {
  const [ref, setRef] = useState(q.outlineRef || '');
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="Syllabus reference"><input id="cxOutlineRef" className={`${INPUT} w-56`} placeholder="Syllabus reference, e.g. Week 5" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
      <button type="button" className={DBTN} onClick={() => void post(`/question-bank/versions/${q.versionId}/outline`, { status: 'IN_OUTLINE', ref }, 'Marked in outline.')}>Mark IN outline</button>
      <button type="button" className={DBTN} onClick={() => void post(`/question-bank/versions/${q.versionId}/outline`, { status: 'OUT_OF_OUTLINE', ref: null }, 'Marked out of outline.')}>Mark OUT of outline</button>
    </div>
  );
}
