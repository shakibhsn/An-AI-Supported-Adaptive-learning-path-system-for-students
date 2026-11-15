import { useState } from 'react';
import { DBTN, Field, INPUT } from '@/features/admin/shared/devUi';

/** A reason and (for extend) a number of hours, asked inline instead of the classic window.prompt. */
export function Ask({ label, onOk, onCancel, hours }: { label: string; onOk: (reason: string, hours?: number) => void; onCancel: () => void; hours?: boolean }) {
  const [why, setWhy] = useState(''); const [h, setH] = useState('24');
  const okH = !hours || (Number(h) >= 1 && Number(h) <= 720);
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-2">
      {hours && <Field label="Hours from now (1 - 720)"><input type="number" className={`${INPUT} w-24`} value={h} onChange={(e) => setH(e.target.value)} /></Field>}
      <Field label={label} className="min-w-[12rem] flex-1"><input className={`${INPUT} w-full`} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      <button type="button" className={DBTN} disabled={why.trim().length < 5 || !okH} onClick={() => onOk(why.trim(), Number(h))}>Confirm</button>
      <button type="button" className={DBTN} onClick={onCancel}>Cancel</button>
    </div>
  );
}
