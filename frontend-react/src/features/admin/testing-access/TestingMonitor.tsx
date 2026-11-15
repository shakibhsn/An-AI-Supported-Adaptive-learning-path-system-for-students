import { useCallback, useEffect, useState } from 'react';
import { DBTN, Field, INPUT, RBTN, Tag, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import { LEVELS, STATE_LABEL, STATE_TONE, idLine, lbl } from '@/features/admin/testing-access/constants';
import { Ask } from '@/features/admin/testing-access/AskInline';
import type { StudentTestingHistory, TestingGrantRow, TestingMonitorResponse } from '@/features/admin/types';

export function Monitor({ code, refreshKey }: { code: string; refreshKey: number }) {
  const say = useSay();
  const [f, setF] = useState({ state: '', level: '', scope: '', q: '' });
  const [rows, setRows] = useState<TestingGrantRow[]>([]); const [counts, setCounts] = useState<Record<string, number>>({}); const [total, setTotal] = useState(0);
  const [hist, setHist] = useState<StudentTestingHistory | null>(null); const [ask, setAsk] = useState<{ id: string; kind: 'revoke' | 'extend' } | null>(null);
  const load = useCallback(async (append = false, filter = f) => {
    const offset = append ? rows.length : 0;
    const qs = `?course=${code}&limit=25&offset=${offset}${filter.state ? `&state=${filter.state}` : ''}${filter.level ? `&level=${filter.level}` : ''}${filter.scope ? `&scope=${filter.scope}` : ''}${filter.q ? `&student=${encodeURIComponent(filter.q)}` : ''}`;
    const r = await dev<TestingMonitorResponse>(`/testing-monitor${qs}`); if (!r.ok) { say(errOf(r), true); return; }
    setCounts(r.data.counts || {}); setTotal(r.data.total); setRows((x) => (append ? [...x, ...r.data.rows] : r.data.rows));
  }, [code, f, rows.length, say]);
  useEffect(() => { void load(false); }, [code, refreshKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  async function history(id: string) { const h = await dev<StudentTestingHistory>(`/students/${id}/testing-history`); if (!h.ok) { say(errOf(h), true); return; } setHist(h.data); }
  async function confirmAsk(o: TestingGrantRow, reason: string, hours?: number) {
    if (!ask) return;
    const kind = ask.kind;
    const x = kind === 'revoke' ? await dev(`/testing-overrides/${o.overrideId}/revoke`, { method: 'POST', body: { reason } })
      : await dev(`/testing-overrides/${o.overrideId}/extend`, { method: 'POST', body: { expiresAt: new Date(Date.now() + (hours || 24) * 3600000).toISOString(), reason } });
    setAsk(null); if (!x.ok) { say(errOf(x), true); return; }
    say(kind === 'revoke' ? 'Revoked. A started attempt may still be finished; no new attempt can start.' : `Access now lasts until ${new Date(x.data.expiresAt).toLocaleString()}.`); void load(false);
  }
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3" id="tdMonitor">
      <h3 className="text-sm font-bold text-slate-900">Monitor testing access - {code}</h3>
      <div className="flex flex-wrap gap-1.5" id="tdCounts">{Object.keys(STATE_LABEL).map((k) => <button key={k} type="button" data-state={k} className="rounded-full border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 hover:bg-violet-50" onClick={() => { const n = { ...f, state: k }; setF(n); void load(false, n); }}>{STATE_LABEL[k]}: {counts[k] || 0}</button>)}</div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="State"><select id="tdMonState" className={INPUT} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="">All states</option>{Object.keys(STATE_LABEL).map((k) => <option key={k} value={k}>{STATE_LABEL[k]}</option>)}</select></Field>
        <Field label="Level"><select id="tdMonLevel" className={INPUT} value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="">All levels</option>{LEVELS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
        <Field label="Assessment"><select id="tdMonScope" className={INPUT} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}><option value="">All assessments</option><option value="TOPIC_ASSESSMENT">Easy / Medium / Hard</option><option value="TOPIC_FINAL">Topic Final Tests</option><option value="COURSE_EXAM">Course final exam (retired)</option></select></Field>
        <Field label="Student"><input type="search" id="tdMonQ" className={`${INPUT} w-52`} placeholder="Student name, ID or email" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void load(false); } }} /></Field>
        <button type="button" className={DBTN} id="tdMonApply" onClick={() => void load(false)}>Apply filters</button>
      </div>
      <div className="space-y-1" id="tdMonBody">
        {rows.length === 0 && <p className="text-xs text-slate-600">No testing grants match.</p>}
        {rows.map((m) => (
          <div key={m.overrideId} className="space-y-1 rounded-lg border border-slate-100 p-2 text-xs td-grant" data-override={m.overrideId} data-state={m.state}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0"><span className="font-bold text-slate-900">{m.student.name}</span><span className="text-slate-700"> · {idLine(m.student)} · {m.student.email}</span></div>
              <Tag tone={STATE_TONE[m.state]}>{STATE_LABEL[m.state]}</Tag>
            </div>
            <div className="text-slate-800"><span className="font-semibold">{lbl(m)}</span> · {String(m.effectiveStatus).toLowerCase()} · sessions {m.sessionsUsed}/{m.maxSessions} · expires {String(m.expiresAt).replace('T', ' ').slice(0, 16)} UTC</div>
            {m.attempts.map((a, i) => <div key={i} className="text-slate-700 td-attempt">Attempt {a.status}{a.percentage !== null ? ` · result ${Math.round(a.percentage * 10) / 10}%` : ''}{a.gradingPending ? ` · ${a.gradingPending} answers waiting to be graded` : ''}{a.needsReview ? ` · ${a.needsReview} need review` : ''} · TESTING SESSION - NOT COUNTED</div>)}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${DBTN} td-student-history`} onClick={() => void history(m.student.id)}>Student history</button>
              {(m.grantStatus === 'ACTIVE' || m.grantStatus === 'EXHAUSTED') && <button type="button" className={`${RBTN} td-revoke`} onClick={() => setAsk({ id: m.overrideId, kind: 'revoke' })}>Revoke</button>}
              {m.grantStatus !== 'REVOKED' && <button type="button" className={`${DBTN} td-extend`} onClick={() => setAsk({ id: m.overrideId, kind: 'extend' })}>Extend expiry</button>}
            </div>
            {ask && ask.id === m.overrideId && <Ask label={ask.kind === 'revoke' ? 'Reason for revoking this testing access (at least 5 characters)' : 'Reason for changing the expiry (at least 5 characters)'} hours={ask.kind === 'extend'} onCancel={() => setAsk(null)} onOk={(why, h) => void confirmAsk(m, why, h)} />}
          </div>
        ))}
      </div>
      {hist && (
        <div className="space-y-1 rounded-lg border border-violet-200 bg-violet-50/40 p-2 text-xs" id="tdStudentHistory">
          <p className="font-bold text-violet-900">Testing history - {hist.student.name} · {idLine(hist.student)} · {hist.student.email}</p>
          <p className="text-slate-700">{hist.grants.length} grant{hist.grants.length === 1 ? '' : 's'} · TESTING SESSION - NOT COUNTED (viewing only; you are not signed in as this student)</p>
          {hist.grants.map((x, i) => <p key={i}>{lbl(x)} · {STATE_LABEL[x.state]} · {String(x.effectiveStatus).toLowerCase()} · {x.attempts.map((a) => `${a.status}${a.percentage !== null ? ` ${Math.round(a.percentage * 10) / 10}%` : ''}`).join(', ')}</p>)}
          <button type="button" className={DBTN} onClick={() => setHist(null)}>Close</button>
        </div>
      )}
      {rows.length < total && <button type="button" className={DBTN} id="tdMonMore" onClick={() => void load(true)}>Load more</button>}
    </div>
  );
}
