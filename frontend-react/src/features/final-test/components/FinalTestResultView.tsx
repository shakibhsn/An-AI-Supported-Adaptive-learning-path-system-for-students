import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { ExamAnalysisItem, ExamResult } from '@/types/api';
import { finalTestApi } from '@/features/final-test/services/finalTestApi';

const TYPE_LABEL: Record<string, string> = { MCQ: 'Multiple choice', SHORT_ANSWER: 'Short answer', PROBLEM_SOLVING: 'Problem solving', CODING: 'Coding' };
export const REASON_TEXT: Record<string, string> = {
  MANUAL: 'You submitted the exam.',
  AUTO_SUBMITTED_TIMEOUT: 'The time limit ended, so your saved answers were submitted automatically.',
  AUTO_SUBMITTED_TAB_SWITCH: 'You left the exam tab a second time, so your saved answers were submitted automatically.',
  AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED: 'You left the exam tab and chose to submit, so your saved answers were submitted.',
  EXPIRED_EMPTY: 'No answers were saved before the exam ended, so it was not scored.',
};

function Tile({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 bg-white p-3"><div className="text-[11px] font-semibold uppercase text-slate-600">{label}</div><div className="text-lg font-bold text-slate-900">{value}</div></div>;
}

function Analysis({ items }: { items: ExamAnalysisItem[] }) {
  const list = (title: string, arr: string[] | undefined, cls: string) => !arr?.length ? null : (
    <div><p className={cn('text-[11px] font-bold', cls)}>{title}</p><ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-800">{arr.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
  );
  return (
    <Card className="space-y-3 p-5" id="ftAnalysis">
      <h2 className="text-sm font-bold text-slate-900">Question-by-question feedback</h2>
      {items.map((x) => {
        const marks = x.awardedMarks === null ? (x.status === 'AWAITING_REVIEW' ? 'Waiting for a teacher' : 'Being graded') : `${x.awardedMarks} / ${x.maxMarks}${x.percentage !== null ? ` (${x.percentage}%)` : ''}`;
        const cls = x.awardedMarks === null ? 'border-amber-200 bg-amber-50 text-amber-800' : x.awardedMarks >= x.maxMarks ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : x.awardedMarks > 0 ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-red-200 bg-red-50 text-red-700';
        return (
          <div key={x.number} className="space-y-2 rounded-xl border border-slate-200 p-3" data-status={x.status} data-q={x.number}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900">Question {x.number}{x.subtopic ? ` · ${x.subtopic}` : ''}</p>
              <span className={cn('rounded border px-2 py-1 text-xs font-bold', cls)}>{marks}</span>
            </div>
            <p className="whitespace-pre-wrap text-xs text-slate-700">{x.question}</p>
            <p className="text-[11px] font-bold text-slate-600">Your answer</p>
            <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs text-slate-800">{x.answerText || '(no answer)'}</p>
            {list('What you got right', x.correctConcepts, 'text-emerald-800')}
            {list('What was missing', x.missingConcepts, 'text-amber-800')}
            {list('What was incorrect', x.incorrectReasoning, 'text-red-700')}
            {x.feedback && <p className="text-xs italic text-slate-700">{x.feedback}</p>}
            {x.statusNote && <p className="text-xs text-amber-800">{x.statusNote}</p>}
            {x.confirmedByStaff && <p className="text-[11px] text-slate-600">This mark was confirmed by a teacher.</p>}
          </div>
        );
      })}
    </Card>
  );
}

/**
 * A submitted Final Test (the classic renderExamResult / renderExamPending). While grading is not confirmed it shows only the confirmed marks, never a
 * percentage or a pass / fail, and looks again every 4 seconds; a teacher review only has the "Check again" button. Everything shown is the server's.
 */
export default function FinalTestResultView({ r, courseCode, topicId, onUpdate, reviewHref }: {
  r: ExamResult; courseCode: string; topicId: string; onUpdate: (r: ExamResult) => void; reviewHref: string;
}) {
  const back = `/assessments/${encodeURIComponent(topicId)}?course=${courseCode}`;
  const pending = !!r.awaitingGrade;
  const regradeWait = r.status === 'pending_regrade' || r.status === 'regrading';   // the AI could not mark some answers: saved, not official, no attempt used
  const [rechecking, setRechecking] = useState(false);
  const [recheckMsg, setRecheckMsg] = useState<string | null>(null);
  const checkAgain = async () => {
    try { const x = await finalTestApi.getResultRaw<ExamResult>(r.attemptId); if (x.ok) onUpdate(x.data); } catch { /* next time */ }
  };
  const recheck = async () => {
    setRechecking(true); setRecheckMsg(null);
    try {
      const x = await finalTestApi.regradeRaw<ExamResult & { error?: string }>(r.attemptId);
      if (x.ok) { onUpdate(x.data); if (x.data.status === 'pending_regrade') setRecheckMsg('AI marking is still unavailable. Your answers are safe and no attempt was used; please try again in a minute.'); }
      else setRecheckMsg(x.data.error || 'The re-check could not be completed. Please try again shortly.');
    } catch (e) { setRecheckMsg(e instanceof Error ? e.message : 'The re-check could not be completed. Please try again shortly.'); }
    finally { setRechecking(false); }
  };
  useEffect(() => {
    if (!pending || r.status === 'pending_review' || r.status === 'pending_regrade') return;
    const h = setInterval(async () => {
      try {
        const x = await finalTestApi.getResultRaw<ExamResult>(r.attemptId);
        if (x.ok && (!x.data.awaitingGrade || x.data.status !== r.status || x.data.beingGraded !== r.beingGraded || (x.data.queue && r.queue && x.data.queue.answersAhead !== r.queue.answersAhead))) onUpdate(x.data);
      } catch { /* the next tick tries again */ }
    }, 4000);
    return () => clearInterval(h);
  }, [pending, r, onUpdate]);

  if (pending) {
    const review = r.status === 'pending_review';
    return (
      <div className="mx-auto max-w-3xl space-y-4" data-testid="ft-result" data-outcome="PENDING">
        <Card className="space-y-3 border-amber-200 bg-amber-50/60 p-6 md:p-8">
          <span className="text-xs font-bold uppercase tracking-wider text-amber-800">{regradeWait ? 'Saved - marking pending' : review ? 'Waiting for a teacher' : 'Grading in progress'}</span>
          <h1 className="text-2xl font-bold text-slate-900">{r.headline || 'Your answers are being graded.'}</h1>
          <p className="text-sm text-slate-700">{r.message || ''}</p>
        </Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Confirmed so far" value={`${r.confirmed?.score ?? 0}/${r.confirmed?.outOf ?? 0}`} />
          <Tile label="Being graded" value={String(r.beingGraded || 0)} />
          <Tile label="Waiting for a teacher" value={String(r.awaitingReview || 0)} />
          <Tile label="Whole test" value={`${r.maxScore} marks`} />
        </div>
        {!review && r.queue && r.queue.yourAnswersLeft > 0 && (
          <p className="text-sm text-slate-700" id="ftQueue">{(r.queue.answersAhead || 0) === 0 ? 'Your answers are next in line.' : `${r.queue.answersAhead} answer${r.queue.answersAhead === 1 ? '' : 's'} from earlier submissions ${r.queue.answersAhead === 1 ? 'is' : 'are'} ahead of yours.`}{r.queue.estimatedMinutes ? ` Estimated time: about ${r.queue.estimatedMinutes} minute${r.queue.estimatedMinutes === 1 ? '' : 's'}.` : ''} {r.queue.note || ''}</p>
        )}
        <p className="text-xs text-slate-600">Your percentage and your pass result appear only when every answer is confirmed. The pass mark is {r.passPercentage}%.</p>
        {!!r.analysis?.length && <Analysis items={r.analysis} />}
        {recheckMsg && <p role="alert" className="text-xs font-semibold text-amber-900" id="ftRecheckMsg">{recheckMsg}</p>}
        <div className="flex flex-wrap gap-3 pt-2">
          {regradeWait && r.canRegrade && <Button size="sm" disabled={rechecking || r.status === 'regrading'} onClick={() => void recheck()} id="ftRecheck">{rechecking || r.status === 'regrading' ? 'Checking…' : 'Re-check marking'}</Button>}
          <Button size="sm" variant={regradeWait ? 'outline' : 'primary'} onClick={() => void checkAgain()} id="ftCheckAgain">Check again</Button>
          <Link to={back} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Back to topic</Link>
        </div>
      </div>
    );
  }

  const expired = r.status === 'expired';
  const passed = r.passed === true;
  const a = r.attempts;
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="ft-result" data-outcome={expired ? 'EXPIRED' : passed ? 'PASSED' : 'NOT_PASSED'}>
      {r.isDevTest && <p className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm font-semibold text-violet-900">{r.testingSession ? 'Testing session - not counted. Your progress, attempts, mastery, achievements and results are unchanged.' : 'Developer test attempt - not counted. No mastery, result, achievement or learning path was recorded.'}</p>}
      <Card className={cn('space-y-3 p-6 md:p-8', passed && 'border-emerald-200 bg-emerald-50/60')}>
        {expired ? (
          <><span className="text-xs font-bold uppercase tracking-wider text-slate-600">Not scored</span><h1 className="text-2xl font-bold text-slate-900">Exam ended without answers</h1><p className="text-sm text-slate-700">{r.notice || REASON_TEXT.EXPIRED_EMPTY}</p></>
        ) : passed ? (
          <><span className="text-xs font-bold uppercase tracking-wider text-emerald-800">Topic mastery exam passed</span><h1 className="text-3xl font-extrabold text-emerald-800" id="ftAchievement">{r.achievement?.title || 'Topic Master'}</h1><p className="text-lg font-bold text-slate-900">{r.headline || 'Congratulations!'} {r.topicName ? `- ${r.topicName}` : ''}</p><p className="text-sm text-slate-700">{r.message}</p></>
        ) : (
          <><span className="text-xs font-bold uppercase tracking-wider text-slate-600">Result</span><h1 className="text-2xl font-bold text-slate-900">{r.headline || 'Keep going'}</h1><p className="text-sm text-slate-700">{r.message}</p></>
        )}
      </Card>
      {!expired && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5" id="ftStats">
            <Tile label="Score" value={`${r.score}/${r.maxScore}`} /><Tile label="Percentage" value={`${r.percentage}%`} />
            <Tile label="Correct" value={String(r.correctCount ?? 0)} /><Tile label="Incorrect" value={String(r.incorrectCount ?? 0)} /><Tile label="Not answered" value={String(r.unansweredCount ?? 0)} />
          </div>
          <p className="text-xs text-slate-600" id="ftReason">Pass mark: {r.passPercentage}%. {REASON_TEXT[r.submitReason || ''] || ''}{typeof r.tabSwitchCount === 'number' && r.tabSwitchCount > 0 ? ` Tab switches recorded: ${r.tabSwitchCount}.` : ''}</p>
          {r.provisional && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Some written answers were scored by keyword matching because AI marking was not available. These marks were not re-graded.</p>}
          {r.shortage && Object.keys(r.shortage).length > 0 && <p className="text-xs text-slate-600">This exam had fewer questions than configured because not enough eligible questions exist yet (coding questions are not available).</p>}
          {r.byType && (
            <Card className="space-y-2 p-5"><h2 className="text-sm font-bold text-slate-900">Performance by question type</h2>
              {Object.entries(r.byType).map(([t, v]) => (
                <div key={t} className="space-y-1">
                  <div className="flex justify-between text-xs"><span className="font-semibold text-slate-700">{TYPE_LABEL[t] || t}</span><span className="text-slate-600">{v.correct}/{v.total} full marks · {v.percentage}%</span></div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className={cn('h-full', v.percentage >= 80 ? 'bg-emerald-500' : v.percentage >= 50 ? 'bg-amber-500' : 'bg-red-400')} style={{ width: `${Math.min(100, v.percentage)}%` }} /></div>
                </div>
              ))}
            </Card>
          )}
          {r.subtopicBreakdown && Object.keys(r.subtopicBreakdown).length > 0 && (
            <Card className="space-y-2 p-5"><h2 className="text-sm font-bold text-slate-900">Performance by subtopic</h2>
              {Object.entries(r.subtopicBreakdown).map(([n, v]) => <div key={n} className="flex justify-between rounded-lg border border-slate-100 bg-white p-2 text-sm"><span className="font-semibold text-slate-800">{n}{(r.weakSubtopics || []).includes(n) ? ' (needs work)' : ''}</span><span className="text-xs text-slate-600">{v.percentage}%</span></div>)}
            </Card>
          )}
          {!passed && !!r.improvement?.length && (
            <Card className="space-y-2 p-5" id="ftImprove"><h2 className="text-sm font-bold text-slate-900">Areas to improve</h2><ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">{r.improvement.map((t, i) => <li key={i}>{t}</li>)}</ul><p className="text-[11px] text-slate-600">Automatic feedback computed from your results.</p></Card>
          )}
          {r.mastery && <p className="text-sm text-slate-700" id="ftMastery">Updated mastery: {typeof r.mastery.previous === 'number' ? `${r.mastery.previous}% -> ` : ''}{r.mastery.current}% ({r.mastery.status}).</p>}
          {!passed && a && typeof a.used === 'number' && <p className="text-sm text-slate-700" id="ftAttemptsLeft">{a.exhausted ? 'You have used all of your attempts.' : `Attempts used: ${a.used}. Remaining: ${a.remaining}.${a.nextAvailableAt ? ` You can retake the exam after ${new Date(a.nextAvailableAt).toLocaleString()}.` : ' You can retake the exam now.'}`}</p>}
          {r.reviewNote && <p className="text-xs text-slate-600" id="ftReviewNote">{r.reviewNote}</p>}
        </>
      )}
      {!!r.analysis?.length && <Analysis items={r.analysis} />}
      {!!r.recommendations?.items?.length && (
        <Card className="space-y-3 p-5" id="ftRecommendations"><h2 className="text-sm font-bold text-slate-900">What to do next</h2>
          {r.recommendations.items.map((it, i) => (
            <div key={i} className="space-y-1 rounded-xl border border-brand-100 bg-brand-50/40 p-3" data-kind={it.kind}>
              <p className="text-sm font-bold text-slate-900">{it.title}</p><p className="text-xs text-slate-700">{it.detail}</p>
              {!!it.materials?.length && <ul className="space-y-1 text-xs text-slate-700">{it.materials.map((m) => <li key={m.materialId} className="flex flex-wrap items-center gap-2"><span>• {m.title} ({m.type}){m.completed ? ' - done' : ''}</span><Link to={`/materials?course=${courseCode}&material=${encodeURIComponent(m.materialId)}`} className="text-[11px] font-bold text-brand-700 hover:underline">Open</Link></li>)}</ul>}
            </div>
          ))}
          <p className="text-[11px] text-slate-600">Based on your actual answers and the learning materials of this topic.</p>
        </Card>
      )}
      <div className="flex flex-wrap gap-3 pt-2">
        {r.reviewAvailable && <Link to={reviewHref} className={buttonVariants({ size: 'sm' })} id="ftReviewBtn">Review Answers &amp; Solutions</Link>}
        <Link to={back} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Back to topic</Link>
      </div>
    </div>
  );
}
