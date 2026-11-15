import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { useCourses } from '@/features/courses';
import { useHideAssistant } from '@/features/ai-assistant';
import AssessmentReviewView from '@/features/assessments/components/AssessmentReviewView';
import { FinalTestCard } from '@/features/final-test';
import AssessmentQuiz from '@/features/assessments/components/AssessmentQuiz';
import { useTestingSessions, TestingLevelBadge, FinalTestTestingBox } from '@/features/testing';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { AssessmentResult, AssessmentReview, AssessmentStart, AssessmentState, Difficulty } from '@/types/api';
import { assessmentApi } from '@/features/assessments/services/assessmentApi';
import { LEVEL_BTN, ORDER, nameOf } from '@/features/assessments/utils/levels';
import { dropDraft, loadDraft, saveDraft, type Answer } from '@/features/assessments/utils/drafts';
import { resultFromReview } from '@/features/assessments/utils/resultFromReview';

/**
 * One topic's level-locked assessments (the classic screen_assess): Easy (pass 80%) unlocks Medium (pass 85%) unlocks Hard. The server picks
 * and shuffles the questions, withholds the answers, grades (MCQ exactly; written answers by the tutor AI with a keyword fallback) and updates
 * mastery. The result is followed by the read-only answer review. The levels, quiz and result share this page; a finished attempt is in the address
 * (`?attempt=`), so the result survives a refresh. StudyGuard counts the quiz as QUIZ time and the assistant is hidden while it is open.
 */
export default function TopicAssessmentPage() {
  const { topicId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { courses, loading, error, reload } = useCourses();
  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || null;
  const attemptParam = params.get('attempt');

  const [state, setState] = useState<AssessmentState | null>(null);
  const testing = useTestingSessions();
  const [stateError, setStateError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [starting, setStarting] = useState<Difficulty | null>(null);
  const [quiz, setQuiz] = useState<AssessmentStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [submitting, setSubmitting] = useState(false);
  const [regrading, setRegrading] = useState(false);
  const [result, setResult] = useState<{ result: AssessmentResult; review: AssessmentReview | null; reviewError: string | null } | null>(null);

  const loadState = useCallback(async () => {
    setStateError(null);
    try { setState(await assessmentApi.getState<AssessmentState>(topicId)); }
    catch (e) { setStateError(e instanceof Error ? e.message : 'Unknown error'); }
  }, [topicId]);
  useEffect(() => { void loadState(); }, [loadState]);

  // a finished attempt in the address: show its result (the full submit result when we just submitted, otherwise rebuilt from the saved review)
  const loadResult = useCallback(async (attemptId: string, submitted?: AssessmentResult) => {
    setResult({ result: submitted ?? ({ attemptId } as AssessmentResult), review: null, reviewError: null });
    const r = await assessmentApi.getReviewRaw<AssessmentReview & { error?: string }>(attemptId).catch(() => null);
    if (!r || !r.ok) { setResult((x) => x && x.result.attemptId === attemptId ? { ...x, reviewError: (r?.data?.error) || 'The connection failed.' } : x); return; }
    setResult((x) => x && x.result.attemptId === attemptId ? { result: submitted ?? resultFromReview(r.data), review: r.data, reviewError: null } : x);
  }, []);
  useEffect(() => {
    if (!attemptParam) { setResult(null); return; }
    const fresh = (location.state as { result?: AssessmentResult } | null)?.result;
    void loadResult(attemptParam, fresh && fresh.attemptId === attemptParam ? fresh : undefined);
  }, [attemptParam]);   // eslint-disable-line react-hooks/exhaustive-deps

  const open = !!quiz && !result;
  useHideAssistant(open);
  useEffect(() => {
    if (!open || !course || !quiz) return;
    void studyGuard.start('QUIZ', { courseId: course.id, topicId });
    return () => { void studyGuard.end(); };
  }, [open, course, quiz, topicId]);

  async function start(d: Difficulty) {
    setStarting(d); setActionError(null);
    try {
      const s = await assessmentApi.start<AssessmentStart>(topicId, { body: { difficulty: d } });
      setAnswers(loadDraft(s.attemptId)); setQuiz(s);
    } catch (e) { setActionError(`Could not start the assessment: ${e instanceof Error ? e.message : 'Unknown error'}`); }
    finally { setStarting(null); }
  }

  function answer(qid: string, a: Answer) {
    if (!quiz) return;
    setAnswers((x) => { const n = { ...x, [qid]: a }; saveDraft(quiz.attemptId, n); return n; });
  }

  async function submit() {
    if (!quiz) return;
    setSubmitting(true); setActionError(null);
    try {
      const body = { answers: quiz.questions.map((q) => ({ questionId: q.id, ...(answers[q.id] || {}) })) };
      const r = await assessmentApi.submit<AssessmentResult>(quiz.attemptId, { body });
      dropDraft(quiz.attemptId);
      setQuiz(null); void loadState();
      navigate(`/assessments/${encodeURIComponent(topicId)}?course=${params.get('course') || ''}&attempt=${encodeURIComponent(r.attemptId || quiz.attemptId)}`, { state: { result: r } });
    } catch (e) { setActionError(`Could not submit the assessment: ${e instanceof Error ? e.message : 'Unknown error'}`); }
    finally { setSubmitting(false); }
  }

  async function recheck(attemptId: string) {
    setRegrading(true); setActionError(null);
    try {
      const r = await assessmentApi.regrade<AssessmentResult>(attemptId);
      void loadState();
      await loadResult(attemptId, r);
      if (r.gradingStatus === 'PROVISIONAL') setActionError('AI marking is still unavailable. Your answers are safe; please try again in a minute.');
    } catch (e) { setActionError(e instanceof Error ? e.message : 'The re-check could not be completed. Please try again shortly.'); }
    finally { setRegrading(false); }
  }

  function backToLevels() { setResult(null); const p = new URLSearchParams(params); p.delete('attempt'); setParams(p); void loadState(); }

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (!course) return <ErrorState message="Topic assessments open from a topic on the Assessments page, which tells them the course." />;
  if (stateError && !result) return <ErrorState message={`Could not load assessment levels: ${stateError}`} onRetry={() => void loadState()} />;
  const code = course.code.toLowerCase();
  const topicName = state?.topicName ?? quiz?.topicName ?? '';

  // ------------------------------------------------------------------ result
  if (result) {
    const r = result.result;
    const known = r.difficulty !== undefined;
    const expired = r.status === 'expired';
    const provisional = r.status === 'pending_review' || r.gradingStatus === 'PROVISIONAL';
    return (
      <div className="mx-auto max-w-3xl" data-testid="assess-result">
        <Card className="space-y-5 p-6 md:p-8">
          {!known ? (result.reviewError ? <ErrorState message={`Could not load the answer review: ${result.reviewError}`} onRetry={() => void loadResult(r.attemptId)} /> : <LoadingState label="Loading your result…" />) : (
            <>
              <div>
                <span className={cn('text-xs font-bold uppercase tracking-wider', expired || provisional ? 'text-slate-600' : r.passed === false ? 'text-red-700' : 'text-emerald-800')}>{expired ? 'Not Scored' : provisional ? 'Provisional - Not Official Yet' : r.passed === false ? 'Below Pass Threshold' : 'Assessment Complete'}</span>
                <h1 className="text-2xl font-bold text-slate-900">{expired ? `${nameOf(r.difficulty)} Assessment Ended - Not Scored` : provisional ? `${nameOf(r.difficulty)} Assessment Saved - Marking Pending` : `${nameOf(r.difficulty)} Assessment Completed`}</h1>
                <p className="text-sm text-slate-600">{topicName}{topicName ? ' · ' : ''}{course.code.toUpperCase()}</p>
              </div>
              <div className="flex items-center gap-6">
                <div><div className="text-[11px] font-semibold uppercase text-slate-600">{provisional ? 'Estimated score' : 'Score'}</div><div className="text-3xl font-extrabold text-slate-900" id="assessScore">{expired || r.score === null ? '-' : `${r.score}/${r.maxScore}`}</div></div>
                <div><div className="text-[11px] font-semibold uppercase text-slate-600">{provisional ? 'Estimated percentage' : 'Percentage'}</div><div className="text-3xl font-extrabold text-slate-900" id="assessPercent">{expired || r.percentage === null ? '-' : `${r.percentage}%`}</div></div>
              </div>
              {provisional ? (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4" id="assessProvisional" role="status">
                  <p className="text-sm font-semibold text-amber-900">Your answers are saved, but AI marking was not available for some written answers. This is not an official result: it does not unlock the next level or change your mastery yet.</p>
                  <Button size="sm" disabled={regrading} onClick={() => void recheck(r.attemptId)}>{regrading ? 'Checking…' : 'Re-check marking'}</Button>
                  {actionError && <p className="text-xs font-semibold text-red-700" role="alert">{actionError}</p>}
                </div>
              ) : null}
              {expired ? <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-700">This attempt was not scored and did not change your progress. You can start a new attempt whenever you are ready.</p>
                : provisional ? null
                : r.unlockedNextDifficulty ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800" id="assessUnlock">{nameOf(r.unlockedNextDifficulty)} Unlocked ✓</p>
                  : r.passThreshold !== null && !r.passed ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800" id="assessUnlock">Score below the {r.passThreshold}% threshold - the next level stays locked. Review the weak subtopics below and retry when ready.</p>
                    : r.difficulty === 'HARD' ? <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-700" id="assessUnlock">Hard level result recorded.</p> : null}
              <div>
                <h2 className="mb-2 text-sm font-bold text-slate-900">Subtopic Breakdown</h2>
                <ul className="space-y-2" id="assessBreakdown">
                  {Object.keys(r.subtopicBreakdown || {}).length === 0 && <li className="text-xs text-slate-600">No subtopic data.</li>}
                  {Object.entries(r.subtopicBreakdown || {}).map(([sub, v]) => (
                    <li key={sub} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white p-3">
                      <span className="text-sm font-semibold text-slate-800">{sub}{(r.weakSubtopics || []).includes(sub) && <span className="ml-1 text-[10px] font-bold text-red-700">(weak area)</span>}</span>
                      <span className="text-xs text-slate-600">{v.percentage}%</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="border-t border-slate-100 pt-4">
                {result.review ? <AssessmentReviewView rv={result.review} submitResult={r.topicMastery !== undefined ? r : null} />
                  : result.reviewError ? <ErrorState message={`Could not load the answer review: ${result.reviewError}`} onRetry={() => void loadResult(r.attemptId, r.topicMastery !== undefined ? r : undefined)} />
                    : <LoadingState label="Loading your answer review…" />}
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
            <Button variant="outline" size="sm" onClick={backToLevels}>← Back to Levels</Button>
            <Link to={`/materials?course=${code}&topic=${encodeURIComponent(topicId)}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Go to Materials for weak areas</Link>
          </div>
        </Card>
      </div>
    );
  }

  // ------------------------------------------------------------------ quiz
  if (quiz) {
    return (
      <AssessmentQuiz questions={quiz.questions} answers={answers} onAnswer={answer} onSubmit={() => void submit()} submitting={submitting}
        badge={`${course.code.toUpperCase()} · ${quiz.difficulty} Assessment`} topicName={topicName} error={actionError}
        notice={quiz.resumed ? <p className="rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm text-brand-900" role="status">You are continuing the attempt you started earlier, with the same questions.</p> : undefined}
        footer={<p className="text-center text-xs text-slate-600"><button type="button" className="hover:underline" onClick={() => { setQuiz(null); void loadState(); }}>Back to the levels (your answers stay on this device until you submit)</button></p>} />
    );
  }

  // ------------------------------------------------------------------ levels
  if (!state) return <LoadingState label="Loading assessment levels…" />;
  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="assess-levels">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-600">
        <Link to="/" className="hover:underline">Dashboard</Link><span aria-hidden="true">›</span>
        <Link to={`/assessments?course=${code}`} className="hover:underline">Assessments</Link><span aria-hidden="true">›</span>
        <span className="font-semibold text-slate-800">{state.topicName}</span>
      </nav>
      <Card className="p-5">
        <span className="text-xs font-bold uppercase tracking-wider text-amber-800">Adaptive Assessment</span>
        <h1 className="text-xl font-bold text-slate-900" id="assessHubTitle">{state.topicName} - {course.code.toUpperCase()}</h1>
        <p className="mt-1 text-xs text-slate-600">Each level is 10 randomly-selected questions from that difficulty&apos;s question bank. Pass Easy to unlock Medium, pass Medium to unlock Hard.</p>
      </Card>
      {state.timerUnavailable && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{state.timerUnavailableMessage}</p>}
      {actionError && <ErrorState message={actionError} />}
      <ul className="space-y-3" id="assessLevels">
        {ORDER.map((d, i) => {
          const s = state.difficulties[d];
          const resuming = state.activeAttempt?.difficulty === d;
          const prev = i > 0 ? ORDER[i - 1] : null;
          return (
            <li key={d} className={cn('hub-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-5', !s.unlocked && 'bg-slate-50')} data-level={d}>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{nameOf(d)}</span>
                  {resuming && <span className="rounded bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">In progress - resume</span>}
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {s.unlocked ? '10 questions' : `Locked - requires ≥ ${prev ? state.difficulties[prev].passThreshold ?? '' : ''}% on ${prev}`}
                  {s.bestPercentage !== null ? ` · Best: ${s.bestPercentage}%` : ''}
                </p>
                {state.lastAttempts?.[d] && (
                  <Link to={`/assessments/${encodeURIComponent(topicId)}?course=${code}&attempt=${encodeURIComponent(state.lastAttempts[d]!)}`} className="mt-1 inline-block text-[11px] font-bold text-brand-700 hover:underline">Review last attempt</Link>
                )}
                <TestingLevelBadge sessions={testing} topicId={topicId} difficulty={d} courseCode={code} />
              </div>
              <button type="button" disabled={!s.unlocked || !!starting || !!state.timerUnavailable} onClick={() => void start(d)}
                className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white transition-colors', s.unlocked ? LEVEL_BTN[d] : 'cursor-not-allowed bg-slate-600', 'disabled:opacity-60')}>
                {s.unlocked ? (starting === d ? 'Starting…' : resuming ? 'Resume →' : 'Start →') : <><Lock className="h-3.5 w-3.5" aria-hidden="true" /> Locked</>}
              </button>
            </li>
          );
        })}
      </ul>
      <FinalTestCard topicId={topicId} topicName={state.topicName} courseCode={code} />
      <FinalTestTestingBox sessions={testing} topicId={topicId} topicName={state.topicName} courseCode={code} />
    </div>
  );
}
