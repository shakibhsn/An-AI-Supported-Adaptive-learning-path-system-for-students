import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { ExamAttemptView, ExamState } from '@/types/api';
import { finalTestApi } from '@/features/final-test/services/finalTestApi';

/**
 * The topic's Final Test card, directly below Easy / Medium / Hard (the classic loadExamCard / renderExamCard): locked with its prerequisites, or
 * unlocked with attempts, the planned questions and time, and the one action the server allows (start, resume, see the pending result, or why it is
 * blocked). Starting needs the rules to be confirmed. Nothing here decides eligibility: every value comes from /topics/:id/exam/state.
 */
export default function FinalTestCard({ topicId, topicName, courseCode }: { topicId: string; topicName: string; courseCode: string }) {
  const navigate = useNavigate();
  const [s, setS] = useState<ExamState | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [intro, setIntro] = useState(false);
  const [ack, setAck] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  const load = useCallback(async () => {
    setUnavailable(null);
    try {
      const r = await finalTestApi.getStateRaw<ExamState>(topicId);
      if (!r.ok) { setUnavailable('The Final Test is not available right now. Please try again later.'); return; }
      if (!r.data.eligible) { setUnavailable('The Final Test for this topic has not been published yet.'); return; }
      setS(r.data);
    } catch { setUnavailable('The Final Test is not available right now. Please try again later.'); }
  }, [topicId]);
  useEffect(() => { void load(); }, [load]);

  const open = (attemptId: string) => navigate(`/final-test/${encodeURIComponent(attemptId)}?course=${courseCode}`, { state: { topicName } });

  async function begin() {
    setStarting(true); setStartError('');
    try {
      const r = await finalTestApi.startRaw<ExamAttemptView & { error?: string }>(topicId, { body: {} });
      if (!r.ok) { setStartError(r.data.error || `Could not start the exam (${r.status}).`); setStarting(false); return; }
      setIntro(false);
      open(r.data.attemptId);
    } catch (e) { setStartError(`Could not start the exam: ${e instanceof Error ? e.message : 'the connection failed'}`); setStarting(false); }
  }

  const head = (badge?: { text: string; cls: string }) => (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider text-brand-700">Topic Final Test</span>
        <h2 className="text-base font-bold text-slate-900">{topicName || 'Topic'} Final Test</h2>
        {s && <p className="mt-0.5 text-xs text-slate-600">{s.unlocked
          ? `Covers this whole topic: ${s.availability ? s.availability.plannedQuestions : '?'} questions, about ${s.availability?.plannedDurationMinutes || s.rules.durationMinutes} minutes (set from the questions' difficulty), pass mark ${s.rules.passPercentage}%.`
          : 'Finish Easy, Medium and Hard of this topic to unlock its Final Test.'}</p>}
      </div>
      {badge && <span className={cn('rounded border px-2 py-1 text-[10px] font-bold uppercase tracking-wide', badge.cls)} data-testid="ft-badge">{badge.text}</span>}
    </div>
  );

  if (unavailable) return <Card className="space-y-1 p-5" data-testid="final-test-card" data-state="unavailable">{head()}<p className="text-xs text-slate-600">{unavailable}</p></Card>;
  if (!s) return <Card className="p-5 text-xs text-slate-600" data-testid="final-test-card" data-state="loading">Loading the Final Test…</Card>;

  const a = s.attempts;
  const badge = a.passed ? { text: a.achievementTitle || 'Passed', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' }
    : !s.unlocked ? { text: 'Locked', cls: 'border-slate-200 bg-slate-100 text-slate-700' } : { text: 'Unlocked', cls: 'border-brand-200 bg-brand-50 text-brand-700' };
  const pre = s.prerequisites;
  const row = (met: boolean, text: string) => (
    <li className="flex items-start gap-2"><span className={cn('font-bold', met ? 'text-emerald-800' : 'text-slate-600')}>{met ? 'Done' : 'To do'}</span><span className={met ? 'text-slate-600' : 'text-slate-800'}>{text}</span></li>
  );
  const planned = s.availability ? s.availability.plannedQuestions : '?';
  const minutes = s.availability?.plannedDurationMinutes || s.rules.durationMinutes;

  return (
    <Card className="space-y-3 p-5" data-testid="final-test-card" data-state={a.passed ? 'passed' : s.unlocked ? 'unlocked' : 'locked'}>
      {head(badge)}
      {!s.unlocked ? (
        <>
          <ul className="space-y-1.5 text-sm" id="ftPrereqs">
            {row(pre.easy.met, `Easy assessment: ${pre.easy.required}% or above${pre.easy.best != null ? ` (your best: ${pre.easy.best}%)` : ''}`)}
            {row(pre.medium.met, `Medium assessment: ${pre.medium.required}% or above${pre.medium.best != null ? ` (your best: ${pre.medium.best}%)` : ''}`)}
            {row(pre.hard.met, 'Hard assessment: complete and submit one attempt')}
          </ul>
          <p className="text-xs text-slate-600">The Final Test unlocks automatically once all three are done.</p>
        </>
      ) : (
        <>
          <p className="text-xs text-slate-700" id="ftAttempts">Attempts used: {a.used} of {s.rules.maxAttempts}{a.bestPercentage !== null ? ` · Best score: ${a.bestPercentage}%` : ''}</p>
          {s.availability?.notice && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">{s.availability.notice}</p>}
          <div className="flex flex-wrap items-center gap-3">
            {s.pendingResult ? (
              <>
                <span className="text-xs font-semibold text-amber-800">{s.pendingResult.status === 'pending_review' ? 'Your Final Test is submitted. A teacher is confirming some marks; the result will appear here.' : s.pendingResult.canRegrade ? 'Your Final Test is saved, but AI marking was not available, so it is not marked yet. It has not used one of your attempts. Open it and press "Re-check marking".' : 'Your Final Test is submitted and is being graded.'}</span>
                <Button size="sm" onClick={() => open(s.pendingResult!.attemptId)} id="ftPendingBtn">View result status</Button>
              </>
            ) : s.activeAttempt ? (
              <>
                <span className="text-xs font-semibold text-amber-800">An exam is in progress. The timer keeps running.</span>
                <Button size="sm" onClick={() => open(s.activeAttempt!.id)} id="ftResumeBtn">Resume exam</Button>
              </>
            ) : s.canStart ? (
              <Button size="sm" onClick={() => { setAck(false); setStartError(''); setIntro(true); }} id="ftStartBtn">{a.used > 0 ? 'Retake exam' : 'Start exam'}</Button>
            ) : s.blocked ? (
              <span className="text-xs font-semibold text-slate-700" id="ftBlocked">{s.blocked.code === 'COOLDOWN' && a.availableAt ? `You can retake the exam after ${new Date(a.availableAt).toLocaleString()}.` : s.blocked.message}</span>
            ) : null}
            {s.lastAttempt && <Link to={`/final-test/${encodeURIComponent(s.lastAttempt.id)}?course=${courseCode}`} className="text-xs font-bold text-brand-700 hover:underline" id="ftLastResult">View last result</Link>}
          </div>
        </>
      )}

      <Dialog open={intro} id="ftIntro" title="Full Topic Exam - before you start" onClose={starting ? undefined : () => setIntro(false)}>
        <div className="space-y-2 text-sm text-slate-700">
          <p>{planned} questions covering the whole topic: multiple choice, short answer and problem solving.</p>
          <p>One {minutes}-minute timer for the whole exam. The server keeps the time; refreshing the page does not reset it, and the exam is submitted automatically when time runs out.</p>
          <p>Your answers are saved automatically as you work.</p>
          <p>Pass mark: {s.rules.passPercentage}%. You have {s.rules.maxAttempts} attempts in total, with {s.rules.cooldownHours} hours between attempts.</p>
          <p>Leaving this tab: the first time you will be asked on return whether to continue; the second time the exam is submitted immediately.</p>
          <p>{s.rules.integrity.note}</p>
          {s.availability?.notice && <p>{s.availability.notice}</p>}
        </div>
        <label className="flex items-start gap-2 text-sm font-semibold text-slate-900">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={ack} onChange={(e) => setAck(e.target.checked)} id="ftAck" />
          <span>I have read and understand these rules.</span>
        </label>
        <p className="text-xs font-semibold text-red-700" aria-live="polite" id="ftIntroError">{startError}</p>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" size="sm" onClick={() => setIntro(false)} disabled={starting}>Cancel</Button>
          <Button size="sm" onClick={() => void begin()} disabled={!ack || starting} id="ftIntroStart">{starting ? 'Starting…' : 'Start exam'}</Button>
        </div>
      </Dialog>
    </Card>
  );
}
