import { useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { Stem } from '@/components/shared/QuestionStem';
import { DBTN, Field, INPUT, RBTN, Tag, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, devPatch, errOf } from '@/features/admin/services/adminApi';
import type { BankQuestion, BankQuestionDetail, RubricCriterion } from '@/features/admin/types';
import { CHECKS, COMPLEXITY, type Crit } from '@/features/admin/question-bank/constants';
import { Criteria, toRubric } from '@/features/admin/question-bank/Criteria';
import { OutlineForm } from '@/features/admin/question-bank/OutlineForm';

type Panel = null | 'details' | 'reviews' | 'edit' | 'history' | 'verify' | 'exception' | 'outline' | 'unpublish' | 'archive';

export function QuestionRow({ q, manager, reload }: { q: BankQuestion; manager: string | null; reload: () => Promise<void> }) {
  const say = useSay();
  const [panel, setPanel] = useState<Panel>(null);
  const [data, setData] = useState<BankQuestionDetail | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState<{ stem: string; difficulty: string; marks: number; minutes: number; rows: Crit[] } | null>(null);
  const [preview, setPreview] = useState(false);
  const post = async (path: string, body: unknown, ok: string) => { const r = await dev(path, { method: 'POST', body: body || {} }); if (!r.ok) { say(errOf(r), true); return false; } say(ok); await reload(); return true; };
  async function open(p: Panel) {
    setPanel(p); setData(null); setPreview(false); setNote('');
    if (p === 'details' || p === 'edit') {
      const r = await dev(`/question-bank/versions/${q.versionId}`); if (!r.ok) { say(errOf(r), true); return; } setData(r.data);
      if (p === 'edit') setEdit({ stem: r.data.stem || '', difficulty: r.data.difficulty, marks: Number(r.data.marks), minutes: Number(r.data.expectedMinutes), rows: (Array.isArray(r.data.rubric) && r.data.rubric.length ? r.data.rubric : [{ text: '', marks: Number(r.data.marks) || 1 }]).map((c: { text: string; marks: number | string }) => ({ text: c.text, marks: Number(c.marks) })) });
    } else if (p === 'reviews') { const r = await dev(`/question-bank/versions/${q.versionId}/reviews`); if (!r.ok) { say(errOf(r), true); return; } setData(r.data); }
    else if (p === 'history') { const r = await dev(`/question-bank/questions/${q.questionId}/versions`); if (!r.ok) { say(errOf(r), true); return; } setData(r.data); }
    else if (p === 'verify') setChecks(Object.fromEntries(CHECKS.map(([k]) => [k, false])));
  }
  const inPlace = q.verificationStatus !== 'VERIFIED' && q.publicationStatus !== 'PUBLISHED';
  async function saveEdit() {
    if (!edit) return;
    const body = { stem: edit.stem, difficulty: edit.difficulty, marks: Number(edit.marks), expectedMinutes: Number(edit.minutes), rubric: toRubric(edit.rows) };
    const res = inPlace ? await devPatch(`/question-bank/versions/${q.versionId}`, body) : await dev(`/question-bank/questions/${q.questionId}/versions`, { method: 'POST', body });
    if (!res.ok) { say(errOf(res), true); return; }
    say(inPlace ? 'Draft saved.' : 'Saved as a new draft version. Verify and publish it to replace the current one; the old version is kept.'); setPanel(null); await reload();
  }
  const why: string[] = [];
  if (q.lifecycle && q.lifecycle !== 'ACTIVE') why.push('archived');
  if (q.verificationStatus !== 'VERIFIED') why.push('not verified by a second reviewer');
  if (q.outlineStatus !== 'IN_OUTLINE') why.push(q.outlineStatus === 'OUT_OF_OUTLINE' ? 'marked out of the course outline' : 'outline status not decided');
  if (q.publicationStatus !== 'PUBLISHED') why.push('not published');
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3" data-version={q.versionId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-xs font-semibold text-slate-900">{q.stem}</p>
        <div className="flex flex-wrap gap-1">
          <Tag tone={q.verificationStatus === 'VERIFIED' ? 'green' : 'amber'}>{q.verificationStatus === 'VERIFIED' ? 'Verified' : 'Unverified'}</Tag>
          <Tag tone={q.publicationStatus === 'PUBLISHED' ? 'brand' : 'slate'}>{q.publicationStatus === 'PUBLISHED' ? 'Published' : 'Draft'}</Tag>
          <Tag tone={q.outlineStatus === 'IN_OUTLINE' ? 'green' : 'slate'}>{q.outlineStatus === 'IN_OUTLINE' ? 'In outline' : q.outlineStatus === 'OUT_OF_OUTLINE' ? 'Out of outline' : 'Outline unknown'}</Tag>
          <Tag>{`v${q.versionNo} · ${q.marks}m${q.expectedMinutes ? ` · ${q.expectedMinutes} min` : ''}`}</Tag>
          {q.complexity && <Tag tone={q.complexity === 'COMPLEX' ? 'amber' : 'slate'}>{COMPLEXITY[q.complexity] || q.complexity}</Tag>}
          {q.subtopic && <Tag>{q.subtopic}</Tag>}
        </div>
      </div>
      <p className={`text-[11px] font-semibold ${why.length ? 'text-amber-800' : 'text-emerald-800'}`}>{why.length ? `Students cannot get this version yet: ${why.join(', ')}.` : 'Students can get this version in the Final Test.'}</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={DBTN} onClick={() => void open('details')}>Details</button>
        <button type="button" className={DBTN} onClick={() => void open('reviews')}>Review history</button>
        <button type="button" className={DBTN} onClick={() => void open('edit')}>Edit...</button>
        <button type="button" className={DBTN} onClick={() => void open('history')}>Version history</button>
        {q.verificationStatus !== 'VERIFIED' && <button type="button" className={DBTN} onClick={() => void open('verify')}>Verify...</button>}
        {q.verificationStatus !== 'VERIFIED' && manager === 'ADMIN' && <button type="button" className={DBTN} onClick={() => void open('exception')}>Verify under exception...</button>}
        {q.solutionStatus === 'UNVERIFIED' && <button type="button" className={DBTN} onClick={() => void post(`/question-bank/versions/${q.versionId}/verify-solution`, {}, 'Solution verified.')}>Verify solution</button>}
        <button type="button" className={DBTN} onClick={() => void open('outline')}>Outline...</button>
        {q.verificationStatus === 'VERIFIED' && q.publicationStatus !== 'PUBLISHED' && <button type="button" className={VBTN} onClick={() => void post(`/question-bank/versions/${q.versionId}/publish`, {}, 'Published.')}>Publish</button>}
        {q.publicationStatus === 'PUBLISHED' && <button type="button" className={DBTN} onClick={() => void open('unpublish')}>Unpublish...</button>}
        <button type="button" className={RBTN} onClick={() => void open('archive')}>Archive...</button>
      </div>

      {panel === 'details' && (data ? (
        <div className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 cx-details">
          <div className="text-xs"><Stem text={data.stem} /></div>
          <p>Difficulty {data.difficulty} · {data.marks} marks · {data.expectedMinutes} min{data.complexity ? ` · complexity ${String(data.complexity).toLowerCase()}` : ''} · solution: {data.solutionStatus}{data.outlineRef ? ` · outline: ${data.outlineRef}` : ''}</p>
          {(Array.isArray(data.rubric) ? (data.rubric as RubricCriterion[]) : []).map((c, i: number) => <p key={i}>• {c.text} ({c.marks})</p>)}
        </div>) : <LoadingState label="Loading…" />)}
      {panel === 'reviews' && (data ? (
        <div className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 cx-reviews">
          <p className="font-bold">Author: {data.authorName || data.authorId || 'unknown'}. The author can never verify this version.</p>
          {data.outlineRef && <p>Outline reference: {data.outlineRef}</p>}
          {!data.reviews.length && <p>No review decision yet.</p>}
          {data.reviews.map((v, i) => { const miss = Object.entries(v.checklist || {}).filter(([, ok]) => ok !== true).map(([k]) => k); return <p key={i}>{String(v.at || '').slice(0, 16).replace('T', ' ')} UTC · {v.reviewerName || v.reviewerId} · {({ APPROVED: 'Approved', CHANGES_REQUESTED: 'Changes requested' } as Record<string, string>)[v.outcome] || v.outcome}{v.exceptionId ? ' (audited exception)' : ''}{v.note ? ` · reason: ${v.note}` : ''}{miss.length ? ` · not confirmed: ${miss.join(', ')}` : ''}</p>; })}
        </div>) : <LoadingState label="Loading…" />)}
      {panel === 'history' && (data ? (
        <div className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 cxHistory">
          <p className="font-bold">Version history (older versions are kept; attempts keep the version they were served)</p>
          {data.versions.map((v) => <p key={v.versionNo}>v{v.versionNo} - {v.difficulty}, {v.marks} marks - {v.verificationStatus === 'VERIFIED' ? 'verified' : 'unverified'}, {v.publicationStatus === 'PUBLISHED' ? 'published' : String(v.publicationStatus || '').toLowerCase()} - {new Date(v.createdAt).toLocaleString()}</p>)}
        </div>) : <LoadingState label="Loading…" />)}
      {panel === 'edit' && (edit ? (
        <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3" id="cxEditForm">
          <p className="text-xs font-bold text-violet-800">{inPlace ? 'Edit this draft' : 'This version is verified or published, so it will not be changed. Saving creates a new draft version that must be verified and published again.'}</p>
          <div className="flex flex-wrap gap-2">
            <Field label="Difficulty"><select id="cxEDiff" className={INPUT} value={edit.difficulty} onChange={(e) => setEdit({ ...edit, difficulty: e.target.value })}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></select></Field>
            <Field label="Marks"><input id="cxEMarks" type="number" className={`${INPUT} w-20`} value={edit.marks} onChange={(e) => setEdit({ ...edit, marks: Number(e.target.value) })} /></Field>
            <Field label="Estimated minutes"><input id="cxEMin" type="number" className={`${INPUT} w-20`} value={edit.minutes} onChange={(e) => setEdit({ ...edit, minutes: Number(e.target.value) })} /></Field>
          </div>
          <textarea id="cxEStem" rows={3} aria-label="Question text" className={`${INPUT} w-full`} value={edit.stem} onChange={(e) => setEdit({ ...edit, stem: e.target.value })} />
          <Criteria rows={edit.rows} setRows={(rows) => setEdit({ ...edit, rows })} marks={Number(edit.marks)} id="cxERubric" />
          <div className="flex gap-2"><button type="button" className={DBTN} onClick={() => setPreview(true)}>Preview</button><button type="button" className={VBTN} id="cxESave" onClick={() => void saveEdit()}>{inPlace ? 'Save draft' : 'Save as new version'}</button></div>
          {preview && (
            <div className="space-y-1 rounded-lg border border-slate-200 bg-white p-2 text-xs" id="cxEPreview">
              <div className="text-xs"><Stem text={edit.stem} /></div>
              <p className="text-slate-600">{edit.difficulty} - {edit.marks} marks - about {edit.minutes} min</p>
              {edit.rows.map((c, i) => <p key={i} className="text-slate-700">- {c.text} ({c.marks})</p>)}
            </div>
          )}
        </div>) : <LoadingState label="Loading…" />)}
      {panel === 'verify' && (
        <div className="space-y-2 rounded-lg border border-violet-100 bg-violet-50/50 p-3" id="cxVerifyForm">
          <p className="text-xs font-bold text-violet-800">Verification checklist - every item must be confirmed to approve. You cannot verify a question you wrote.</p>
          {CHECKS.map(([k, t]) => <label key={k} className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={!!checks[k]} onChange={(e) => setChecks((c) => ({ ...c, [k]: e.target.checked }))} /> {t}</label>)}
          <input id="cxVerifyNote" className={`${INPUT} w-full`} aria-label="Note" placeholder="Note (required when requesting changes)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className={VBTN} id="cxApprove" onClick={() => void post(`/question-bank/versions/${q.versionId}/verify`, { outcome: 'APPROVED', note, checklist: checks }, 'Verified.')}>Approve</button>
            <button type="button" className={DBTN} onClick={() => void post(`/question-bank/versions/${q.versionId}/verify`, { outcome: 'CHANGES_REQUESTED', note, checklist: checks }, 'Changes requested.')}>Request changes</button>
          </div>
        </div>
      )}
      {panel === 'exception' && (
        <div className="space-y-2 rounded-lg border border-red-200 bg-red-50/60 p-3" id="cxExceptionForm">
          <p className="text-xs font-bold text-red-800">Admin verifier exception - limited and audited. The author verifies their own question with your approval. Disabled in production.</p>
          <textarea id="cxExceptionReason" rows={2} aria-label="Reason" className={`${INPUT} w-full`} placeholder="Reason (at least 20 characters)" value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="text-[11px] text-slate-700">By approving you confirm every checklist item.</p>
          <button type="button" className="inline-flex items-center rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white hover:bg-red-800" onClick={() => void post(`/question-bank/versions/${q.versionId}/verify-exception`, { reason: note, checklist: Object.fromEntries(CHECKS.map(([k]) => [k, true])) }, 'Verified under exception (audited).')}>Approve exception and verify</button>
        </div>
      )}
      {panel === 'outline' && <OutlineForm q={q} post={post} />}
      {(panel === 'unpublish' || panel === 'archive') && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 p-3">
          <Field label={panel === 'unpublish' ? 'Reason for unpublishing' : 'Reason for archiving this question'} className="flex-1"><input className={`${INPUT} w-full`} id={`cx${panel}Reason`} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <button type="button" className={panel === 'archive' ? RBTN : DBTN} disabled={!note.trim()} onClick={() => void (panel === 'unpublish' ? post(`/question-bank/versions/${q.versionId}/unpublish`, { reason: note }, 'Unpublished.') : post(`/question-bank/questions/${q.questionId}/archive`, { reason: note }, 'Archived.'))}>{panel === 'unpublish' ? 'Unpublish' : 'Archive'}</button>
          <button type="button" className={DBTN} onClick={() => setPanel(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
