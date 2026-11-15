import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExamAttemptView, ExamQuestion, ExamResult, ExamTab } from '@/types/api';
import { finalTestApi } from '@/features/final-test/services/finalTestApi';

export type Answer = { selectedAnswer?: string; answerText?: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newEventId = () => 'ev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
export const answered = (a?: Answer) => !!a && ((!!a.selectedAnswer && a.selectedAnswer !== '') || (!!a.answerText && a.answerText.trim() !== ''));

/**
 * The Final Test ENGINE (business logic, no rendering). The SERVER owns the clock, the questions, the answer key and the grading; this hook keeps the
 * server's time, autosaves each answer (a newer revision always wins), reports page visibility and asks the server to submit:
 *  - leaving the tab: reported ~0.3 s after the page is hidden (a reload or in-app navigation tears the page down first and reports nothing);
 *    the server turns the FIRST leave into a question on return ("continue?") and submits at once on the second;
 *  - the deadline: when the server's time is up the page stops taking answers and waits for the server's own result.
 * Timer, autosave and the tab rule share their "ending / finished / alive" state, so they live together in this one hook on purpose.
 */
export function useFinalTestEngine(view: ExamAttemptView, onFinished: (r: ExamResult) => void) {
  const questions = view.questions ?? [];
  const id = view.attemptId;
  const offsetMs = useRef(Date.parse(view.timing!.serverNow) - Date.now());
  const deadlineMs = Date.parse(view.timing!.deadlineAt);
  const serverNow = () => Date.now() + offsetMs.current;

  const [answers, setAnswers] = useState<Record<string, Answer>>(() => JSON.parse(JSON.stringify(view.savedAnswers || {})));
  const answersRef = useRef(answers);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<{ text: string; bad: boolean }>({ text: 'All answers saved', bad: false });
  const [remaining, setRemaining] = useState(Math.max(0, deadlineMs - serverNow()));
  const [banner, setBanner] = useState<string | null>(null);
  const [tabDialog, setTabDialog] = useState<{ open: boolean; busy: boolean; error: string }>({ open: !!view.tab?.confirmationRequired, busy: false, error: '' });
  const [submitDialog, setSubmitDialog] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const tab = useRef<ExamTab>(view.tab || { tabSwitchCount: 0, warningState: 'NONE', confirmationRequired: false });

  const ending = useRef(false);
  const alive = useRef(true);
  const leaving = useRef(false);
  const hiddenEvent = useRef<string | null>(null);
  const hiddenDelay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
  const revs = useRef<Record<string, number>>({});
  const blockedByQuestion = useRef<Set<string>>(new Set());   // saves refused while the "continue?" question was open: sent again after it
  const finished = useRef(false);


  const finish = useCallback((r: ExamResult) => { if (finished.current) return; finished.current = true; ending.current = true; onFinished(r); }, [onFinished]);

  // the deadline passed (or the server said the attempt is closed): the server finalises with the SAVED answers; wait for its result
  const serverEnded = useCallback(() => {
    if (ending.current) return;
    ending.current = true;
    setBanner('Time is up - submitting your saved answers...');
    setTabDialog((d) => ({ ...d, open: false })); setSubmitDialog(false);
    void (async () => {
      while (alive.current && !finished.current) {
        try {
          const r = await finalTestApi.getAttemptRaw<ExamAttemptView>(id);
          if (r.ok && r.data.status !== 'in_progress' && r.data.result) { finish(r.data.result); return; }
        } catch { /* keep polling */ }
        await sleep(1500);
      }
    })();
  }, [id, finish]);

  const saveAnswer = useCallback(async (q: ExamQuestion, attempt = 0): Promise<void> => {
    if (ending.current || !alive.current) return;
    const a = answersRef.current[q.id] || {};
    revs.current[q.id] = Math.max(Date.now(), (revs.current[q.id] || 0) + 1);
    const body: Record<string, unknown> = { questionId: q.id, rev: revs.current[q.id], answeredAt: Math.floor(serverNow()) };
    if (q.questionType === 'MCQ') body.selectedAnswer = a.selectedAnswer || ''; else body.answerText = a.answerText || '';
    try {
      const r = await finalTestApi.saveAnswerRaw<{ code?: string; error?: string }>(id, { body });
      if (!alive.current) return;
      if (r.ok) { setStatus({ text: 'All answers saved', bad: false }); return; }
      if (r.data?.code === 'CONFIRMATION_REQUIRED') { blockedByQuestion.current.add(q.id); setTabDialog({ open: true, busy: false, error: '' }); return; }
      if (r.data?.code === 'DEADLINE_PASSED' || r.data?.code === 'ATTEMPT_CLOSED') { serverEnded(); return; }
      setStatus({ text: r.data?.error || 'Could not save', bad: true });
    } catch {
      setStatus({ text: 'Not saved - retrying...', bad: true });
      if (attempt < 5) { await sleep(2000); if (!ending.current && alive.current) return saveAnswer(q, attempt + 1); }
    }
  }, [id, serverEnded]);   // eslint-disable-line react-hooks/exhaustive-deps

  const flushPending = useCallback(() => {
    for (const qid of Object.keys(saveTimers.current)) {
      const t = saveTimers.current[qid];
      if (!t) continue;
      clearTimeout(t); saveTimers.current[qid] = null;
      const q = questions.find((x) => x.id === qid); if (q) void saveAnswer(q);
    }
  }, [questions, saveAnswer]);

  function setAnswer(q: ExamQuestion, entry: Answer, debounce = false) {
    if (ending.current) return;
    const empty = entry.selectedAnswer === '' || (entry.answerText !== undefined && entry.answerText.trim() === '');
    const next = { ...answersRef.current };
    if (empty) delete next[q.id]; else next[q.id] = entry;
    // keep a typed (but blank-trimmed) text visible while editing, as the textarea shows it
    if (empty && entry.answerText !== undefined) next[q.id] = entry;
    answersRef.current = next; setAnswers(next);
    const t = saveTimers.current[q.id]; if (t) clearTimeout(t);
    setStatus({ text: 'Saving...', bad: false });
    if (debounce) saveTimers.current[q.id] = setTimeout(() => { saveTimers.current[q.id] = null; void saveAnswer(q); }, 700);
    else { saveTimers.current[q.id] = null; void saveAnswer(q); }
  }

  // ---- timer ----
  useEffect(() => {
    const tick = () => { const rem = Math.max(0, deadlineMs - serverNow()); setRemaining(rem); if (rem <= 0 && !ending.current) serverEnded(); };
    tick();
    const h = setInterval(tick, 500);
    return () => clearInterval(h);
  }, [deadlineMs, serverEnded]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---- tab switching ----
  const sendVisibility = useCallback(async (state: 'hidden' | 'visible', eventId: string) => {
    for (let tries = 0; alive.current && !ending.current && tries < 6; tries++) {
      try {
        const r = await finalTestApi.reportVisibilityRaw<{ submitted?: boolean; result?: ExamResult; tab: ExamTab; code?: string }>(id, { body: { state, eventId }, keepalive: state === 'hidden' });
        if (!alive.current) return;
        if (r.ok && r.data.submitted && r.data.result) { setTabDialog((d) => ({ ...d, open: false })); finish(r.data.result); return; }
        if (r.status === 409 && r.data?.code === 'ATTEMPT_CLOSED') { serverEnded(); return; }
        if (r.ok) { tab.current = r.data.tab; if (r.data.tab.confirmationRequired) setTabDialog({ open: true, busy: false, error: '' }); }
        return;
      } catch { await sleep(2000); }   // offline: retry with the SAME event id (the server counts it once)
    }
  }, [id, finish, serverEnded]);

  useEffect(() => {
    const onPageHide = () => { leaving.current = true; if (hiddenDelay.current) clearTimeout(hiddenDelay.current); hiddenDelay.current = null; };
    const onPageShow = () => { leaving.current = false; };
    const onVisibility = () => {
      if (ending.current) return;
      if (document.hidden) {
        if (leaving.current) return;                       // a reload / navigation is not a tab switch
        const ev = newEventId(); hiddenEvent.current = ev;
        if (hiddenDelay.current) clearTimeout(hiddenDelay.current);
        hiddenDelay.current = setTimeout(() => { hiddenDelay.current = null; void sendVisibility('hidden', ev); }, 300);
      } else {
        if (leaving.current) return;
        if (hiddenDelay.current) clearTimeout(hiddenDelay.current); hiddenDelay.current = null;
        const had = hiddenEvent.current; hiddenEvent.current = null;
        if (had) void sendVisibility('visible', newEventId());
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      alive.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      if (hiddenDelay.current) clearTimeout(hiddenDelay.current);
      Object.values(saveTimers.current).forEach((t) => t && clearTimeout(t));
    };
  }, [sendVisibility]);

  async function answerTabQuestion(choice: 'CONTINUE' | 'SUBMIT') {
    setTabDialog({ open: true, busy: true, error: choice === 'SUBMIT' ? 'Submitting your exam…' : '' });
    for (; alive.current;) {
      try {
        const r = await finalTestApi.answerTabWarningRaw<{ submitted?: boolean; result?: ExamResult; tab: ExamTab; error?: string }>(id, { body: { choice } });
        if (r.ok && r.data.submitted && r.data.result) { setTabDialog({ open: false, busy: false, error: '' }); finish(r.data.result); return; }
        if (r.ok || r.status === 409) {                    // continued, or no longer pending / already ended
          if (r.ok) tab.current = r.data.tab;
          setTabDialog({ open: false, busy: false, error: '' });
          const again = [...blockedByQuestion.current]; blockedByQuestion.current.clear();
          again.forEach((qid) => { const q = questions.find((x) => x.id === qid); if (q) void saveAnswer(q); });
          return;
        }
        setTabDialog({ open: true, busy: false, error: r.data?.error || 'Could not send your answer.' }); return;
      } catch { setTabDialog({ open: true, busy: true, error: 'Reconnecting... your answer will be sent as soon as the connection is back.' }); await sleep(2000); }
    }
  }

  function openSubmit() { if (ending.current) return; flushPending(); setSubmitError(''); setSubmitDialog(true); }
  async function confirmSubmit() {
    setSubmitDialog(false);
    if (ending.current) return;
    ending.current = true; setBanner('Submitting your answers...');
    try {
      const body = { answers: questions.filter((q) => q.questionType !== 'CODING').map((q) => ({ questionId: q.id, ...(answered(answersRef.current[q.id]) ? answersRef.current[q.id] : (q.questionType === 'MCQ' ? { selectedAnswer: '' } : { answerText: '' })) })) };
      const r = await finalTestApi.submitRaw<ExamResult & { error?: string }>(id, { body });
      if (!r.ok) throw new Error(r.data?.error || `Request failed (${r.status})`);
      finish(r.data);
    } catch (e) {
      ending.current = false; setBanner(null);
      setSubmitError(`Could not submit the exam: ${e instanceof Error ? e.message : 'the connection failed'}`);
    }
  }

  return { answerTabQuestion, answers, banner, confirmSubmit, flushPending, index, openSubmit, questions, remaining, setAnswer, setIndex, setSubmitDialog, status, submitDialog, submitError, tabDialog };
}
