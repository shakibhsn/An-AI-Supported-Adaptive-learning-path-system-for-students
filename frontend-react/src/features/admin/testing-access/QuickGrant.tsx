import { useCallback, useEffect, useState } from 'react';
import { DBTN, Field, INPUT, RBTN, Tag, VBTN, levelName, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { SectionProps } from '@/features/admin/shared/sectionProps';
import { LEVELS } from '@/features/admin/testing-access/constants';
import { Ask } from '@/features/admin/testing-access/AskInline';
import type { TestingOverride, TestingOverrideHistory } from '@/features/admin/types';

/** The classic view: a quick grant for one student by e-mail, and every grant of this course with its full history. */
export function QuickGrant({ code, topics, onChange, refreshKey }: { code: string; topics: SectionProps['topics']; onChange: () => void; refreshKey: number }) {
  const say = useSay();
  const [f, setF] = useState({ email: '', scope: 'TOPIC_ASSESSMENT', topicId: topics[0]?.id || '', diff: 'HARD', days: 7, sessions: 1, reason: '' });
  const [list, setList] = useState<TestingOverride[]>([]); const [hist, setHist] = useState<Record<string, TestingOverrideHistory>>({}); const [ask, setAsk] = useState<string | null>(null);
  const load = useCallback(async () => { const r = await dev<{ overrides: TestingOverride[] }>('/testing-overrides'); setList(r.ok ? r.data.overrides.filter((o) => o.courseCode === code) : []); }, [code]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  async function grant() {
    const body = { studentEmail: f.email, courseCode: code, scopeType: f.scope, ...(f.scope === 'TOPIC_ASSESSMENT' ? { topicId: f.topicId, difficulty: f.diff } : {}), reason: f.reason, expiresAt: new Date(Date.now() + Number(f.days) * 86400000).toISOString(), maxSessions: Number(f.sessions), unverifiedPolicy: 'NONE', questionVersionIds: [] };
    const r = await dev('/testing-overrides', { method: 'POST', body }); if (!r.ok) { say(errOf(r), true); return; } say('Testing session granted.'); onChange();
  }
  async function toggleHistory(id: string) {
    if (hist[id]) { setHist((h) => { const n = { ...h }; delete n[id]; return n; }); return; }
    const r = await dev<TestingOverrideHistory>(`/testing-overrides/${id}/history`); if (!r.ok) { say(errOf(r), true); return; } setHist((h) => ({ ...h, [id]: r.data }));
  }
  async function revoke(id: string, reason: string) { const x = await dev(`/testing-overrides/${id}/revoke`, { method: 'POST', body: { reason } }); setAsk(null); if (!x.ok) { say(errOf(x), true); return; } say('Revoked. New attempts are blocked; an attempt already started may finish.'); onChange(); }
  return (
    <details className="space-y-3 rounded-xl border border-slate-200 p-3" id="cxClassic">
      <summary className="cursor-pointer text-sm font-bold text-slate-800">Quick grant for one student by email, and all grants of this course (classic view)</summary>
      <div className="mt-3 space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3" id="cxGrantForm">
        <p className="text-xs font-bold text-violet-800">Open a testing session for a real student. It never counts toward their progress, results or achievements.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Student email"><input type="email" id="cxGrantEmail" autoComplete="off" className={`${INPUT} w-56`} placeholder="student@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Session type"><select id="cxGrantScope" className={INPUT} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}><option value="TOPIC_ASSESSMENT">Topic assessment (Easy / Medium / Hard)</option><option value="COURSE_EXAM">Course Final Exam</option></select></Field>
          {f.scope === 'TOPIC_ASSESSMENT' && <>
            <Field label="Topic"><select id="cxGrantTopic" className={INPUT} value={f.topicId} onChange={(e) => setF({ ...f, topicId: e.target.value })}>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Assessment level"><select id="cxGrantDiff" className={INPUT} value={f.diff} onChange={(e) => setF({ ...f, diff: e.target.value })}>{LEVELS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
          </>}
          <Field label="Valid for (days)"><input type="number" id="cxGrantDays" min={1} max={30} className={`${INPUT} w-20`} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} /></Field>
          <Field label="Sessions"><input type="number" id="cxGrantSessions" min={1} max={5} className={`${INPUT} w-20`} value={f.sessions} onChange={(e) => setF({ ...f, sessions: Number(e.target.value) })} /></Field>
        </div>
        <input id="cxGrantReason" className={`${INPUT} w-full`} placeholder="Reason (required, at least 10 characters)" aria-label="Reason for the testing session (required, at least 10 characters)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        <button type="button" className={VBTN} id="cxGrantBtn" onClick={() => void grant()}>Grant testing session</button>
      </div>
      <div className="space-y-2" id="cxOverrides">
        {list.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 cx-override">
            <div className="text-xs text-slate-700">{o.scopeType === 'TOPIC_ASSESSMENT' ? `${levelName(o.difficulty)} assessment · ${o.topicName || ''}` : o.scopeType === 'TOPIC_FINAL' ? `Final Test · ${o.topicName || ''}` : 'Course Final Exam'} · student {String(o.studentId).slice(0, 8)} · {o.sessionsUsed}/{o.maxSessions} sessions · {o.listedQuestions} listed · until {new Date(o.expiresAt).toLocaleDateString()} · {o.reason}</div>
            <div className="flex items-center gap-2">
              <Tag tone={o.status === 'ACTIVE' ? 'green' : 'slate'}>{o.status}</Tag>
              {(o.status === 'ACTIVE' || o.status === 'EXHAUSTED') && <button type="button" className={RBTN} onClick={() => setAsk(o.id)}>Revoke</button>}
              <button type="button" className={`${DBTN} cx-history-btn`} onClick={() => void toggleHistory(o.id)}>History</button>
            </div>
            {ask === o.id && <div className="basis-full"><Ask label="Reason for revoking (at least 5 characters)" onCancel={() => setAsk(null)} onOk={(why) => void revoke(o.id, why)} /></div>}
            {hist[o.id] && (() => { const d = hist[o.id]; return (
              <div className="basis-full space-y-1 text-xs text-slate-700 cx-history">
                <p className="font-bold">Status {d.override.status} · sessions {d.override.sessionsUsed}/{d.override.maxSessions} · granted {String(d.override.createdAt).replace('T', ' ').slice(0, 16)} by {String(d.override.grantedById).slice(0, 8)}{d.override.revokedAt ? ` · revoked ${String(d.override.revokedAt).replace('T', ' ').slice(0, 16)} (${d.override.revokeReason || ''})` : ''} · expires {String(d.override.expiresAt).replace('T', ' ').slice(0, 16)}</p>
                <p className="font-bold text-violet-800">Attempts ({d.attempts.length})</p>
                {d.attempts.map((a, i) => <p key={i} className="cx-attempt">{a.kind} · {a.status} · started {String(a.startedAt).replace('T', ' ').slice(0, 16)}{a.percentage !== null && a.percentage !== undefined ? ` · ${a.percentage}%` : ''}{a.reason ? ` · ${a.reason}` : ''}</p>)}
                <p className="font-bold text-violet-800">Events</p>
                {d.events.map((e, i) => <p key={i}>{String(e.at).replace('T', ' ').slice(0, 19)} · {e.action} · {e.actorRole}{e.reason ? ` · ${e.reason}` : ''}</p>)}
              </div>); })()}
          </div>
        ))}
      </div>
    </details>
  );
}
