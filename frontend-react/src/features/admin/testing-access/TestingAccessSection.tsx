/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DBTN, Field, INPUT, Table, Tag, VBTN, levelName, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { SectionProps } from '@/features/admin/shared/sectionProps';
import { DURATIONS, LEVELS, idLine } from '@/features/admin/testing-access/constants';
import { Monitor } from '@/features/admin/testing-access/TestingMonitor';
import { QuickGrant } from '@/features/admin/testing-access/QuickGrant';
import type { BatchGrantResponse, GrantItem, SelectableStudent, StudentSearchResponse } from '@/features/admin/types';

/** Testing access: find any registered student, choose exactly which assessments to open, confirm the identities, grant; then monitor. */
export default function DevTesting({ code, topics }: SectionProps) {
  const say = useSay();
  const [q, setQ] = useState(''); const [found, setFound] = useState<SelectableStudent[]>([]); const [total, setTotal] = useState(0); const [searched, setSearched] = useState('');
  const [sel, setSel] = useState<Map<string, SelectableStudent>>(new Map());
  const [tsel, setTsel] = useState<Set<string>>(new Set()); const [lsel, setLsel] = useState<Set<string>>(new Set());
  const [dur, setDur] = useState('24'); const [sessions, setSessions] = useState(1); const [reason, setReason] = useState(''); const [another, setAnother] = useState(false);
  const [msg, setMsg] = useState(''); const [confirm, setConfirm] = useState<null | { items: GrantItem[]; expires: Date; perStudent: number; students: SelectableStudent[] }>(null); const [checked, setChecked] = useState(false);
  const [outcome, setOutcome] = useState<BatchGrantResponse | null>(null); const [busy, setBusy] = useState(false); const [refreshKey, setRefreshKey] = useState(0);
  const offset = useRef(0);
  const search = useCallback(async (more = false) => {
    const term = more ? searched : q.trim(); if (!more) { offset.current = 0; setFound([]); setSearched(term); }
    const r = await dev<StudentSearchResponse>(`/students?limit=25&offset=${offset.current}&q=${encodeURIComponent(term)}`); if (!r.ok) { say(errOf(r), true); return; }
    offset.current += r.data.students.length; setTotal(r.data.total); setFound((x) => (more ? [...x, ...r.data.students] : r.data.students));
  }, [q, searched, say]);
  useEffect(() => { void search(false); }, [code]);   // eslint-disable-line react-hooks/exhaustive-deps

  function review() {
    setMsg(''); setConfirm(null); setOutcome(null); setChecked(false);
    const topicIds = [...tsel], levels = [...lsel], lv3 = levels.filter((l) => l !== 'FINAL'), items: GrantItem[] = [];
    if (topicIds.length && lv3.length) items.push({ type: 'TOPIC_ASSESSMENT', topicIds, difficulties: lv3 });
    if (topicIds.length && levels.includes('FINAL')) items.push({ type: 'TOPIC_FINAL', topicIds });
    if (!sel.size) { setMsg('Select at least one student first.'); return; }
    if ((topicIds.length && !levels.length) || (!topicIds.length && levels.length)) { setMsg('Choose at least one topic AND at least one level.'); return; }
    if (!items.length) { setMsg('Choose which assessments to open: topics with levels. Nothing is opened by default.'); return; }
    if (reason.trim().length < 10) { setMsg('A reason of at least 10 characters is required.'); return; }
    setConfirm({ items, expires: new Date(Date.now() + Number(dur) * 3600000), perStudent: topicIds.length * levels.length, students: [...sel.values()] });
  }
  async function grant() {
    if (!confirm) return;
    setBusy(true);
    const r = await dev<BatchGrantResponse>('/testing-overrides/batch', { method: 'POST', body: { courseCode: code, students: confirm.students.map((st) => ({ userId: st.id, expectedEmail: st.email, expectedStudentId: st.studentId })), items: confirm.items, reason: reason.trim(), durationHours: Number(dur), maxSessions: Number(sessions), allowAnother: another } });
    setBusy(false);
    if (!r.ok) { setMsg(errOf(r)); setConfirm(null); return; }
    setConfirm(null); setOutcome(r.data);
    setSel((s) => { const n = new Map(s); r.data.results.filter((x) => x.status !== 'FAILED').forEach((x) => n.delete(x.userId)); return n; });
    say(r.data.totals.failed ? 'Some students were not granted - see the result table.' : 'Testing access granted.');
    setRefreshKey((k) => k + 1);
  }
  const allTopics = topics.length > 0 && topics.every((t) => tsel.has(t.id));
  return (
    <div className="space-y-4" id="tdWrap">
      <div className="space-y-1 rounded-xl border border-violet-200 bg-violet-50/40 p-3">
        <p className="text-sm font-bold text-violet-900">Testing access for any registered student - {code}</p>
        <p className="text-xs text-slate-700">Find the student, choose exactly which assessments to open, confirm the identity, and grant temporary access. Students take the assessment on their own account; every attempt is labelled TESTING SESSION - NOT COUNTED and never changes official mastery, progression, achievements, eligibility or analytics. You manage and monitor; you never act as the student.</p>
      </div>

      <div className="space-y-2 rounded-xl border border-slate-200 p-3" id="tdStep1">
        <h3 className="text-sm font-bold text-slate-900">1. Find and select students</h3>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Search registered students"><input type="search" id="tdSearch" autoComplete="off" className={`${INPUT} w-72`} placeholder="Student ID, name or email" aria-label="Search students by Student ID, name or email" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(false); } }} /></Field>
          <button type="button" className={DBTN} id="tdSearchBtn" onClick={() => void search(false)}>Search</button>
        </div>
        <p className="text-xs text-slate-700" id="tdResultSummary" aria-live="polite">{total ? `Showing ${Math.min(found.length, total)} of ${total} registered account${total === 1 ? '' : 's'}${searched ? ` matching "${searched}"` : ''}.` : searched ? `No registered account matches "${searched}".` : ''}</p>
        <div className="max-h-72 space-y-1 overflow-y-auto" id="tdResults">
          {found.map((st) => (
            <label key={st.id} data-uid={st.id} className={`flex items-start gap-2 rounded-lg border border-slate-100 p-2 text-xs ${st.selectable ? 'cursor-pointer hover:bg-violet-50' : 'opacity-70'}`}>
              <input type="checkbox" data-uid={st.id} aria-label={`Select ${st.name}`} disabled={!st.selectable} checked={sel.has(st.id)} onChange={(e) => setSel((s) => { const n = new Map(s); if (e.target.checked) n.set(st.id, st); else n.delete(st.id); return n; })} />
              <div className="min-w-0 flex-1"><div className="font-bold text-slate-900">{st.name}</div><div className="break-words text-slate-700"><span className={st.studentId ? '' : 'font-semibold text-amber-800'}>{idLine(st)}</span> · {st.email}</div>{!st.selectable && <div className="text-slate-700">{st.notSelectableReason || 'Not selectable'}</div>}</div>
              <Tag tone={st.role === 'STUDENT' ? 'slate' : 'violet'}>{st.role === 'STUDENT' ? 'Student' : st.role}</Tag>
            </label>
          ))}
        </div>
        {found.length < total && <button type="button" className={DBTN} id="tdMore" onClick={() => void search(true)}>Load more</button>}
        <div className="space-y-1" id="tdSelectedBox">
          <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-slate-800" id="tdSelectedCount">Selected students: {sel.size}</p>{sel.size > 0 && <button type="button" className={DBTN} id="tdClear" onClick={() => setSel(new Map())}>Clear selection</button>}</div>
          <div className="flex flex-wrap gap-1.5" id="tdSelected">{[...sel.values()].map((st) => <span key={st.id} data-uid={st.id} className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 py-0.5 pl-2.5 pr-1 text-xs text-violet-900">{st.name} ({st.studentId || 'no Student ID'})<button type="button" className="h-5 w-5 rounded-full font-bold hover:bg-violet-200" aria-label={`Remove ${st.name} from the selection`} onClick={() => setSel((s) => { const n = new Map(s); n.delete(st.id); return n; })}>×</button></span>)}</div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-slate-200 p-3" id="tdStep2">
        <h3 className="text-sm font-bold text-slate-900">2. Choose exactly which assessments to open</h3>
        <div className="space-y-1"><p className="text-xs font-bold text-slate-700">Topics of {code}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1" id="tdTopics">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"><input type="checkbox" id="tdAllTopics" checked={allTopics} onChange={(e) => setTsel(e.target.checked ? new Set(topics.map((t) => t.id)) : new Set())} /> All topics</label>
            {topics.map((t) => <label key={t.id} className="flex items-center gap-1.5 text-xs text-slate-800"><input type="checkbox" data-topic={t.id} checked={tsel.has(t.id)} onChange={(e) => setTsel((s) => { const n = new Set(s); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} /> {t.name}</label>)}
          </div>
        </div>
        <div className="space-y-1"><p className="text-xs font-bold text-slate-700">Assessment levels (applied to every selected topic)</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1" id="tdLevels">{[...LEVELS, ['FINAL', 'Final Test'] as [string, string]].map(([k, n]) => <label key={k} className="flex items-center gap-1.5 text-xs text-slate-800"><input type="checkbox" data-level={k} checked={lsel.has(k)} onChange={(e) => setLsel((s) => { const x = new Set(s); if (e.target.checked) x.add(k); else x.delete(k); return x; })} /> {n}</label>)}</div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Access lasts"><select id="tdDuration" className={INPUT} value={dur} onChange={(e) => setDur(e.target.value)}>{DURATIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
          <Field label="Attempts per assessment"><input type="number" id="tdSessions" min={1} max={5} className={`${INPUT} w-20`} aria-label="Attempts per grant" value={sessions} onChange={(e) => setSessions(Number(e.target.value))} /></Field>
        </div>
        <input id="tdReason" className={`${INPUT} w-full`} placeholder='Reason (required, at least 10 characters) - for example "demonstration with student Rahim"' aria-label="Reason for granting testing access (required, at least 10 characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <label className="flex items-center gap-1.5 text-xs text-slate-700"><input type="checkbox" id="tdAnother" checked={another} onChange={(e) => setAnother(e.target.checked)} /> Create another session even if the student already has an identical active grant</label>
        <button type="button" className={VBTN} id="tdReview" onClick={review}>Review and confirm</button>
        <p className="text-xs font-semibold text-red-700" id="tdMsg" role="alert">{msg}</p>
      </div>

      {confirm && (
        <div className="space-y-2 rounded-xl border-2 border-violet-300 p-3" id="tdConfirm">
          <h3 className="text-sm font-bold text-violet-900">3. Confirm identities and access</h3>
          <p className="text-xs text-slate-700">Check that every row below is the person you intend. Access is granted to these exact accounts.</p>
          <Table cols={['Name', 'Student ID', 'Registered email']} rows={confirm.students.map((st) => [st.name, st.studentId || 'No Student ID on record', st.email])} />
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-800">
            <li>Course: {code}</li>
            <li>Topics: {[...tsel].map((id) => topics.find((t) => t.id === id)?.name || id).join(', ')} - levels: {[...lsel].map(levelName).join(', ')}</li>
            <li>Lasts {DURATIONS.find((d) => d[0] === dur)?.[1]} - until {confirm.expires.toLocaleString()} ({confirm.expires.toISOString().slice(0, 16).replace('T', ' ')} UTC)</li>
            <li>Attempts per assessment: {sessions}{another ? ' - an identical active grant will NOT block a new one' : ''}</li>
            <li className="font-bold">{confirm.students.length} student{confirm.students.length === 1 ? '' : 's'} x {confirm.perStudent} assessment{confirm.perStudent === 1 ? '' : 's'} = {confirm.students.length * confirm.perStudent} grant{confirm.students.length * confirm.perStudent === 1 ? '' : 's'}</li>
          </ul>
          <label className="flex items-start gap-2 text-xs font-semibold text-slate-900"><input type="checkbox" id="tdConfirmCheck" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I have checked that these are the students I intend to grant testing access to.</label>
          <div className="flex gap-2"><button type="button" className={VBTN} id="tdSubmit" disabled={!checked || busy} onClick={() => void grant()}>Grant testing access</button><button type="button" className={DBTN} id="tdCancel" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
        </div>
      )}
      {outcome && (
        <div className="space-y-2" id="tdOutcome">
          <p className="text-sm font-bold text-slate-900">Result: {outcome.totals.granted} granted, {outcome.totals.alreadyActive} already had it, {outcome.totals.failed} failed - {outcome.totals.grantsCreated} grant{outcome.totals.grantsCreated === 1 ? '' : 's'} created.</p>
          <Table cols={['Student', 'Result', 'Details']} rows={outcome.results.map((x) => [`${x.name || x.userId}${x.email ? ` (${x.email})` : ''}`, x.status === 'GRANTED' ? 'Granted' : x.status === 'ALREADY_ACTIVE' ? 'Already active' : 'Failed', x.error ? x.error.message : `${x.created.length ? `${x.created.length} created` : ''}${x.alreadyActive.length ? `${x.created.length ? ', ' : ''}${x.alreadyActive.length} already active` : ''}`])} />
        </div>
      )}
      <Monitor code={code} refreshKey={refreshKey} />
      <QuickGrant code={code} topics={topics} onChange={() => setRefreshKey((k) => k + 1)} refreshKey={refreshKey} />
    </div>
  );
}
