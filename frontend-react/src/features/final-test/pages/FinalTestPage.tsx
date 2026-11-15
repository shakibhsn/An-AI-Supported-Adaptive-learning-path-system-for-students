import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useCourses } from '@/features/courses';
import FinalTestRunner from '@/features/final-test/components/FinalTestRunner';
import FinalTestResultView from '@/features/final-test/components/FinalTestResultView';
import { QuestionCard } from '@/features/assessments';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/state';
import type { ExamAttemptView, ExamResult, ExamReview } from '@/types/api';
import { finalTestApi } from '@/features/final-test/services/finalTestApi';

/**
 * One Final Test attempt, by its id, so a refresh always comes back to the server's state of it: the running exam (same deadline, saved answers and
 * tab-switch state), the pending grading, or the result. `/review` shows the answers and solutions when the server opens them.
 */
export default function FinalTestPage({ review = false }: { review?: boolean }) {
  const { attemptId = '' } = useParams();
  const [params] = useSearchParams();
  const { courses } = useCourses();
  const courseCode = (params.get('course') || '').toLowerCase();
  const course = courses.find((c) => c.code.toLowerCase() === courseCode) || null;
  const [view, setView] = useState<ExamAttemptView | null>(null);
  const [result, setResult] = useState<ExamResult | null>(null);
  const location = useLocation();
  const [topicName, setTopicName] = useState(() => (location.state as { topicName?: string } | null)?.topicName || '');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await finalTestApi.getAttemptRaw<ExamAttemptView & { error?: string }>(attemptId);
      if (!r.ok) { setError(r.data?.error || `Request failed (${r.status})`); return; }
      setView(r.data);
      if (r.data.status !== 'in_progress') {
        const res = r.data.result ?? (await finalTestApi.getResultRaw<ExamResult>(attemptId).then((x) => (x.ok ? x.data : null)).catch(() => null));
        setResult(res);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'The connection failed.'); }
  }, [attemptId]);
  useEffect(() => { setView(null); setResult(null); void load(); }, [load]);
  // the topic's name for the exam header (the attempt view carries only its id)
  useEffect(() => {
    if (!view?.topicId) return;
    void finalTestApi.getStateRaw<{ topicName: string }>(view.topicId).then((x) => { if (x.ok) setTopicName(x.data.topicName); }).catch(() => undefined);
  }, [view?.topicId]);

  const onFinished = useCallback((r: ExamResult) => { setResult(r); setView((v) => (v ? { ...v, status: r.status || 'completed' } : v)); window.scrollTo({ top: 0 }); }, []);

  if (error) return <ErrorState message={`Could not open the Final Test: ${error}`} onRetry={() => void load()} />;
  if (!view) return <LoadingState label="Opening the Final Test…" />;
  const title = `${topicName || 'Topic'}${course ? ` - ${course.code.toUpperCase()}` : ''}`;
  const reviewHref = `/final-test/${encodeURIComponent(attemptId)}/review?course=${courseCode}`;

  if (review) return <ReviewView attemptId={attemptId} back={`/final-test/${encodeURIComponent(attemptId)}?course=${courseCode}`} />;
  if (view.status === 'in_progress' && !result) return <FinalTestRunner view={view} title={title} onFinished={onFinished} />;
  if (!result) return <LoadingState label="Loading your result…" />;
  return <FinalTestResultView r={result} courseCode={courseCode} topicId={view.topicId} onUpdate={setResult} reviewHref={reviewHref} />;
}

function ReviewView({ attemptId, back }: { attemptId: string; back: string }) {
  const [rv, setRv] = useState<ExamReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void finalTestApi.getReviewRaw<ExamReview & { error?: string }>(attemptId)
      .then((r) => { if (r.ok) setRv(r.data); else setError(r.data?.error || `Request failed (${r.status})`); })
      .catch((e) => setError(e instanceof Error ? e.message : 'The connection failed.'));
  }, [attemptId]);
  if (error) return <div className="mx-auto max-w-3xl space-y-3"><ErrorState message={`Could not open the review: ${error}`} /><Link to={back} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Back to result</Link></div>;
  if (!rv) return <LoadingState label="Loading the review…" />;
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="ft-review">
      <Card className="space-y-2 p-5">
        <h1 className="text-xl font-bold text-slate-900">Review Answers &amp; Solutions</h1>
        <p className="text-sm text-slate-700">{rv.topicName || 'Topic'}: {rv.score}/{rv.maxScore} ({rv.percentage}%). Correct {rv.summary.correct}, incorrect {rv.summary.incorrect}{rv.summary.partial ? `, partly correct ${rv.summary.partial}` : ''}, not answered {rv.summary.unanswered}.</p>
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">{rv.contentNote}</p>
        <Link to={back} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Back to result</Link>
      </Card>
      <ul className="space-y-3">{rv.questions.map((q) => <QuestionCard key={q.questionId} q={q} exam />)}</ul>
    </div>
  );
}
