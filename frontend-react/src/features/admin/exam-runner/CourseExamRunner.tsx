import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { ErrorState, LoadingState } from '@/components/ui/state';
import { Stem } from '@/components/shared/QuestionStem';
import { Tag } from '@/features/admin/shared/devUi';
import { api, errOf } from '@/features/admin/services/adminApi';
import { useCourses } from '@/features/courses';
import { cn } from '@/lib/utils';
import type { RunnerAttempt, RunnerQuestion, RunnerResult, RunnerReviewItem } from '@/features/admin/types';

type Mode = 'practice' | 'official' | 'testing';
const base = (m: Mode) => (m === 'testing' ? '/testing-attempts/' : '/final-exam-attempts/');
const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; const p = (n: number) => String(n).padStart(2, '0'); return (h ? `${h}:` : '') + `${p(m)}:${p(x)}`; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newEventId = () => (crypto?.randomUUID ? crypto.randomUUID() : `e${Date.now()}${Math.random().toString(16).slice(2)}`);
const LABEL: Record<Mode, string> = { practice: 'Developer practice run', official: 'Course Final Exam', testing: 'Testing session' };

/**
 * The course-wide exam engine (the classic cxEnter / cxShowGrading / cxShowResult / cxShowReview), used by the Developer PRACTICE RUN (the student card
 * for this exam is retired, exactly as in the classic app). Server-timed; answers are saved in batches with a revision number (a conflict re-syncs);
 * the clock re-syncs every minute; the same tab-switch rule as the Final Test; written answers are graded on the server; nothing here is counted.
 */
export default function CourseExamRunner() {
  const { mode: m = 'practice', attemptId = '' } = useParams();
  const mode = (['practice', 'official', 'testing'].includes(m) ? m : 'practice') as Mode;
  const [params] = useSearchParams();
  const code = (params.get('course') || '').toUpperCase();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'loading' | 'exam' | 'grading' | 'result' | 'review'>('loading');
  const [err, setErr] = useState<string | null>(null);
  const [qs, setQs] = useState<RunnerQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(0);
  const [status, setStatus] = useState<{ t: string; bad?: boolean }>({ t: 'All answers saved' });
  const [tabDlg, setTabDlg] = useState(false);
  const [tabErr, setTabErr] = useState('');
  const [submitDlg, setSubmitDlg] = useState(false);
  const [submitMsg, setSubmitMsg] = useState('');
  const [endNote, setEndNote] = useState<string | null>(null);
  const [grading, setGrading] = useState('Checking grading progress...');
  const [gradePct, setGradePct] = useState(0);
  const [result, setResult] = useState<RunnerResult | null>(null);
  const [review, setReview] = useState<RunnerReviewItem[] | null>(null);
  const { courses } = useCourses();
  const [topicNames, setTopicNames] = useState<Record<string, string>>({});
  const courseId = courses.find((c) => c.code.toUpperCase() === code)?.id;
  useEffect(() => { if (courseId) void api<{ id: string; name: string }[]>(`/courses/${courseId}/topics`).then((r) => { if (r.ok) setTopicNames(Object.fromEntries(r.data.map((t) => [t.id, t.name]))); }); }, [courseId]);
  const run = useRef({ rev: 0, dirty: new Set<string>(), answers: {} as Record<string, string>, deadline: 0, syncAt: 0, saving: false, ended: false, fails: 0, expiring: false });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const back = `/dev?section=practice&course=${code.toLowerCase()}`;

  const enter = useCallback((d: RunnerAttempt) => {
    run.current = { rev: d.rev || 0, dirty: new Set(), answers: { ...(d.savedAnswers || {}) }, deadline: Date.now() + (d.remainingMs ?? 0), syncAt: Date.now(), saving: false, ended: false, fails: 0, expiring: false };
    setQs(d.questions || []); setAnswers({ ...(d.savedAnswers || {}) }); setIndex(0); setPhase('exam');
    if (d.tab?.confirmationRequired) setTabDlg(true);
  }, []);
  const showGrading = useCallback(() => { run.current.ended = true; setPhase('grading'); }, []);
  useEffect(() => {
    void api(base(mode) + attemptId).then((r) => { if (!r.ok) { setErr(errOf(r)); return; } if (r.data.status === 'in_progress') enter(r.data); else showGrading(); });
  }, [mode, attemptId, enter, showGrading]);

  const saveNow = useCallback(async (): Promise<void> => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const r = run.current; if (r.saving || r.ended || !r.dirty.size) return;
    r.saving = true; let failed = false; const keys = [...r.dirty]; const payload: Record<string, string> = {}; keys.forEach((k) => { payload[k] = r.answers[k]; });
    const res = await api(`${base(mode)}${attemptId}/answers`, { method: 'PUT', body: { answers: payload, rev: r.rev } });
    if (res.ok) { r.fails = 0; r.rev = res.data.rev; keys.forEach((k) => { if (r.answers[k] === payload[k]) r.dirty.delete(k); }); setStatus({ t: r.dirty.size ? 'Saving...' : 'All answers saved' }); }
    else if (res.status === 409 && res.data?.code === 'WARNING_PENDING') { setStatus({ t: 'Waiting for your confirmation', bad: true }); r.saving = false; return; }
    else if (res.status === 409 && res.data?.rev !== undefined) { r.rev = res.data.rev; setStatus({ t: 'Re-syncing...' }); }
    else if (res.status === 410) { r.saving = false; showGrading(); return; }
    else { failed = true; setStatus({ t: res.status === 0 ? 'Not saved - check your connection (will retry)' : `${errOf(res)} - will retry`, bad: true }); }
    r.saving = false; if (failed) r.fails += 1;
    if (r.dirty.size && !r.ended) saveTimer.current = setTimeout(() => void saveNow(), failed ? Math.min(15000, 1200 * 2 ** Math.min(r.fails, 4)) : 1200);
  }, [mode, attemptId, showGrading]);
  const flushAll = async () => { for (let i = 0; i < 6 && run.current.dirty.size; i++) { await saveNow(); if (run.current.dirty.size) await sleep(300); } };

  // timer + minute re-sync + auto-submit at the end
  useEffect(() => {
    if (phase !== 'exam') return;
    const resync = async () => { const x = await api(base(mode) + attemptId); if (!x.ok) return; if (x.data.status !== 'in_progress') { if (!run.current.ended) showGrading(); return; } run.current.deadline = Date.now() + x.data.remainingMs; run.current.syncAt = Date.now(); };
    const tick = () => {
      const r = run.current; if (r.ended) return;
      const l = r.deadline - Date.now(); setLeft(l);
      if (Date.now() - r.syncAt > 60000) { r.syncAt = Date.now(); void resync(); }
      if (l <= 0 && !r.expiring) {
        r.expiring = true;
        void resync().then(async () => {
          r.expiring = false; if (r.ended || r.deadline - Date.now() > 2000) return;
          setEndNote('Time is up. Submitting your saved answers...'); await flushAll(); r.ended = true;
          for (let i = 0; i < 5; i++) { const x = await api(`${base(mode)}${attemptId}/submit`, { method: 'POST' }); if (x.ok || x.status === 409 || x.status === 410) break; await sleep(1500 * (i + 1)); }
          showGrading();
        });
      }
    };
    tick(); const h = setInterval(tick, 500);
    const onVis = async () => {
      if (run.current.ended) return;
      const state = document.visibilityState === 'hidden' ? 'hidden' : 'visible';
      if (state === 'hidden') void saveNow();
      // A request cancelled by a navigation or a dropped connection comes back as status 0. Retry a few times with the SAME event id (the server counts
      // an event once), and if it still cannot be delivered say so instead of letting the tab change go unreported without a trace.
      const eventId = newEventId();
      let res = await api(`${base(mode)}${attemptId}/visibility`, { method: 'POST', body: { state, eventId } });
      for (let i = 0; res.status === 0 && i < 3 && !run.current.ended; i++) { await sleep(1500); res = await api(`${base(mode)}${attemptId}/visibility`, { method: 'POST', body: { state, eventId } }); }
      if (res.status === 0) { if (!run.current.ended) setStatus({ t: 'Could not report that you left or returned to the exam tab - check your connection', bad: true }); return; }
      if (res.ok) { if (res.data.submitted) { setEndNote('Your exam was submitted because you left the exam tab a second time.'); setTabDlg(false); showGrading(); } else setTabDlg(!!res.data.tab?.confirmationRequired); }
      else if (res.status === 409 && res.data?.code === 'ATTEMPT_CLOSED') showGrading();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(h); document.removeEventListener('visibilitychange', onVis); if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [phase, mode, attemptId, saveNow, showGrading]);   // eslint-disable-line react-hooks/exhaustive-deps

  // grading progress, then the result
  useEffect(() => {
    if (phase !== 'grading') return;
    let live = true;
    const poll = async () => {
      const r = await api(`${base(mode)}${attemptId}/status`);
      if (!live) return;
      if (!r.ok) { if (r.status === 0) setGrading('Connection lost - retrying. Your exam is submitted and grading continues on the server.'); return; }
      const d = r.data; if (d.total) setGradePct(Math.round((d.graded / d.total) * 100));
      if (d.status === 'completed') { const x = await api(`${base(mode)}${attemptId}/result`); if (x.ok && x.data.graded !== false) { setResult(x.data); setPhase('result'); } return; }
      if (d.dailyLimitReached) setGrading(`Today's automatic grading capacity has been used up. Your answers are saved and queued; they will be graded after ${new Date(d.resumesAt).toLocaleString()} or checked by an instructor. You do not need to stay on this page.`);
      else if (d.status === 'review_pending') setGrading(`All answers are graded except ${d.waitingForReview} that an instructor is checking. Your result will appear when that is done.`);
      else setGrading(`Grading in progress: ${d.graded} of ${d.total} answers graded${d.etaMinutes ? ` (about ${d.etaMinutes} min left)` : ''}.`);
    };
    void poll(); const h = setInterval(() => void poll(), 4000);
    return () => { live = false; clearInterval(h); };
  }, [phase, mode, attemptId]);

  async function answerTab(choice: 'CONTINUE' | 'SUBMIT') {
    setTabErr('');
    const res = await api(`${base(mode)}${attemptId}/tab-warning`, { method: 'POST', body: { choice } });
    if (res.ok) { if (res.data.submitted) { setEndNote('Your exam was submitted because you chose to submit after leaving the exam tab.'); setTabDlg(false); showGrading(); } else { setTabDlg(false); void saveNow(); } return; }
    if (res.status === 409 && res.data?.code === 'ATTEMPT_CLOSED') { setTabDlg(false); showGrading(); return; }
    setTabErr(res.status === 0 ? 'Could not reach the server. Try again.' : errOf(res));
  }
  async function submit() {
    setSubmitMsg(''); await flushAll();
    if (run.current.dirty.size) { setSubmitMsg('Your latest answers could not be saved yet, so the exam was not submitted. Check your connection and try again.'); return; }
    run.current.ended = true;
    const res = await api(`${base(mode)}${attemptId}/submit`, { method: 'POST' });
    if (!res.ok && res.status !== 409 && res.status !== 410) { run.current.ended = false; setSubmitMsg(res.status === 0 ? 'Could not reach the server. Your answers are saved - check your connection and try again.' : errOf(res)); return; }
    setSubmitDlg(false); showGrading();
  }
  async function openReview() { const r = await api(`/final-exam-attempts/${attemptId}/review`); if (!r.ok) { setErr(errOf(r)); return; } setReview(r.data.questions); setPhase('review'); }

  const banner = mode !== 'official' && <p role="status" className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm font-semibold text-violet-900" id="cxModeBanner">{mode === 'practice' ? 'Developer practice run - this attempt is not counted. It is not an official attempt and records no result, eligibility, mastery or progress.' : 'Testing session - this attempt is not counted. No progress, mastery, achievement or result is recorded.'}</p>;
  const backLink = <Link to={back} className={buttonVariants({ variant: 'outline', size: 'sm' })} id="cxBack">Back to Developer console</Link>;
  if (err) return <div className="mx-auto max-w-3xl space-y-3"><ErrorState message={err} />{backLink}</div>;
  if (phase === 'loading') return <LoadingState label="Opening the exam…" />;

  if (phase === 'grading') return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="cx-grading">
      {banner}
      <Card className="space-y-3 p-6">
        <span className="text-xs font-bold uppercase tracking-wider text-violet-800">{LABEL[mode]}</span>
        <h1 className="text-base font-bold text-slate-900">Your exam was submitted</h1>
        {endNote && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm font-semibold text-amber-900">{endNote}</p>}
        <p className="text-sm text-slate-700" id="cxGradingLine">{grading}</p>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-500" style={{ width: `${gradePct}%` }} /></div>
        <p className="text-xs text-slate-600">Your answers are safe. You can leave this page; the result will be here when grading finishes.</p>
        {backLink}
      </Card>
    </div>
  );
  if (phase === 'result' && result) return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="cx-result">
      <Card className="space-y-4 p-6">
        <span className="text-xs font-bold uppercase tracking-wider text-violet-800">{LABEL[mode]} result</span>
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-extrabold text-slate-900">{result.percentage}%</h1>{mode === 'official' ? <Tag tone={result.passed ? 'green' : 'amber'}>{result.passed ? 'Passed' : 'Not passed'}</Tag> : <Tag tone="violet">Not counted</Tag>}</div>
        <p className="text-sm text-slate-700">Score: {result.score} of {result.maxScore} marks.</p>
        {mode !== 'official' && <p className="rounded-lg border border-violet-200 bg-violet-50 p-2 text-xs text-violet-800">{result.note || 'Developer practice run: not recorded as an official result.'}</p>}
        {result.perTopic && <ul className="space-y-1.5 text-sm">{Object.keys(result.perTopic).map((t) => <li key={t} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 p-2.5"><span className="text-slate-800">{topicNames[t] || 'Topic'}</span><span className="font-bold text-slate-700">{result.perTopic[t].awarded} / {result.perTopic[t].max}</span></li>)}</ul>}
        <div className="flex flex-wrap items-center gap-3">{mode !== 'testing' && <Button size="sm" onClick={() => void openReview()} id="cxReviewBtn">Review my answers</Button>}{backLink}</div>
      </Card>
    </div>
  );
  if (phase === 'review' && review) return (
    <div className="mx-auto max-w-3xl space-y-3" data-testid="cx-review">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-5"><h1 className="text-base font-bold text-slate-900">Review of your answers</h1><Button variant="outline" size="sm" onClick={() => setPhase('result')}>Back to result</Button></Card>
      {review.map((q) => (
        <Card key={q.position} className="space-y-2 p-5">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-slate-600">Question {q.position}</span><Tag tone={q.awarded >= q.max ? 'green' : q.awarded > 0 ? 'amber' : 'slate'}>{q.awarded} / {q.max} marks</Tag></div>
          <div className="text-sm"><Stem text={q.stem} /></div>
          <p className="text-xs font-bold text-slate-600">Your answer</p><p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 text-sm text-slate-800">{q.yourAnswer || '(no answer)'}</p>
          {Array.isArray(q.criteria) && <ul className="space-y-0.5 text-xs text-slate-700">{q.criteria.map((k) => <li key={k.id}>{k.awarded >= k.max ? 'Full marks' : k.awarded > 0 ? 'Partial marks' : 'No marks'} for marking point {String(k.id).replace(/^c/, '')}: {k.awarded} of {k.max}</li>)}</ul>}
          {q.modelSolution?.steps && <details className="text-xs text-slate-700"><summary className="cursor-pointer font-bold">Model solution</summary><ol className="mt-1 list-decimal space-y-0.5 pl-5">{q.modelSolution.steps.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol></details>}
        </Card>
      ))}
    </div>
  );

  const q = qs[Math.min(index, qs.length - 1)];
  const answeredOf = (x: RunnerQuestion) => !!(answers[x.versionId] || '').trim();
  const n = qs.filter(answeredOf).length;
  const go = (i: number) => { void saveNow(); setIndex(Math.max(0, Math.min(qs.length - 1, i))); };
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="cx-exam">
      {banner}
      {endNote && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">{endNote}</p>}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 md:p-5">
        <div><span className="text-xs font-bold uppercase tracking-wider text-brand-700">{LABEL[mode]}</span><h1 className="text-lg font-bold text-slate-900">{code}</h1></div>
        <div className="flex items-center gap-4">
          <div className="text-right"><div className="text-[11px] font-semibold uppercase text-slate-600">Time remaining</div><div id="cxTimer" role="timer" aria-live="off" className="font-mono text-2xl font-extrabold text-slate-900">{fmt(left)}</div></div>
          <Button size="sm" id="cxSubmitBtn" onClick={() => { setSubmitMsg(''); setSubmitDlg(true); }}>Submit exam</Button>
        </div>
      </Card>
      {qs.length === 0 ? <Card className="p-6 text-sm text-slate-700">This exam has no questions.</Card> : (
        <Card className="space-y-4 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600" id="cxCounter">Question {index + 1} of {qs.length}</span>
            <Tag tone={q.label === 'UNVERIFIED' ? 'violet' : 'slate'}>{q.type === 'SHORT_ANSWER' ? 'Short theory' : 'Problem solving'} · {q.marks} mark{q.marks === 1 ? '' : 's'}{q.label === 'UNVERIFIED' ? ' · UNVERIFIED' : ''}</Tag>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-500" style={{ width: `${Math.round(((index + 1) / qs.length) * 100)}%` }} /></div>
          <div className="flex flex-wrap gap-1.5" id="cxChips" aria-label="Question navigation">{qs.map((x, i) => <button key={x.versionId} type="button" aria-current={i === index ? 'true' : undefined} aria-label={`Question ${i + 1}${answeredOf(x) ? ', answered' : ', not answered'}`} onClick={() => go(i)} className={cn('h-8 w-8 rounded-lg border text-xs font-bold', i === index ? 'border-brand-600 bg-brand-600 text-white' : answeredOf(x) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700')}>{i + 1}</button>)}</div>
          <Stem text={q.stem} id="cxQuestion" />
          <label htmlFor="cxAnswer" className="sr-only">Your answer</label>
          <textarea id="cxAnswer" maxLength={20000} placeholder="Write your answer here..." disabled={tabDlg} value={answers[q.versionId] || ''}
            onChange={(e) => { const v = e.target.value; run.current.answers[q.versionId] = v; run.current.dirty.add(q.versionId); setAnswers((a) => ({ ...a, [q.versionId]: v })); setStatus({ t: 'Saving...' }); if (saveTimer.current) clearTimeout(saveTimer.current); saveTimer.current = setTimeout(() => void saveNow(), 1200); }}
            className="min-h-[11rem] w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-200" />
          <div className="flex items-center justify-between pt-2">
            <div className="flex gap-2"><Button variant="outline" size="sm" id="cxPrev" disabled={index === 0} onClick={() => go(index - 1)}>Previous</Button><Button size="sm" id="cxNext" disabled={index === qs.length - 1} onClick={() => go(index + 1)}>Next</Button></div>
            <span className={cn('text-xs font-semibold', status.bad ? 'text-red-700' : 'text-slate-600')} id="cxSave" aria-live="polite">{status.t}</span>
          </div>
        </Card>
      )}
      <Dialog open={submitDlg} id="cxSubmitModal" title="Submit the exam?" onClose={() => setSubmitDlg(false)}>
        <p className="text-sm text-slate-700">You have answered {n} of {qs.length} questions.{n < qs.length ? ' Unanswered questions score 0.' : ''} You cannot change answers after submitting.</p>
        <p className="text-xs font-semibold text-red-700" role="alert">{submitMsg}</p>
        <div className="flex justify-end gap-2"><Button variant="ghost" size="sm" onClick={() => setSubmitDlg(false)}>Keep working</Button><Button size="sm" id="cxSubmitYes" onClick={() => void submit()}>Submit now</Button></div>
      </Dialog>
      <Dialog open={tabDlg} alert id="cxTabModal" title="You left the exam tab" initialFocus="#cxTabYes">
        <p className="text-sm text-slate-700">Are you sure you want to continue the exam? If you leave the exam tab again, your exam will be submitted automatically.</p>
        <p className="text-xs font-semibold text-red-700" aria-live="polite">{tabErr}</p>
        <div className="flex justify-end gap-2"><Button variant="outline" size="sm" id="cxTabNo" onClick={() => void answerTab('SUBMIT')}>No, submit my exam</Button><Button size="sm" id="cxTabYes" onClick={() => void answerTab('CONTINUE')}>Yes, continue</Button></div>
      </Dialog>
      <p className="text-center text-xs text-slate-600"><button type="button" className="inline-flex min-h-6 items-center hover:underline" onClick={() => navigate(back)}>Leave the exam (the timer keeps running on the server)</button></p>
    </div>
  );
}
