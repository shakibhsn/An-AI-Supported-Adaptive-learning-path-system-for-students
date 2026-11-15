import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useHideAssistant } from '@/features/ai-assistant';
import { AssessmentQuiz, type AssessAnswer } from '@/features/assessments';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { AssessmentQuestion } from '@/types/api';
import { testingApi } from '@/features/testing/services/testingApi';

interface TestingStart { attemptId: string; resumed: boolean; topicName: string | null; difficulty: string; questions: AssessmentQuestion[] }
interface TestingResult {
  attemptId: string; status: string; graded: boolean; topicName?: string | null; difficulty?: string; score?: number; maxScore?: number; percentage?: number;
  forInformationOnly?: { passThreshold: number | null; metThreshold: boolean | null }; subtopicBreakdown?: Record<string, { percentage: number }>; note?: string;
  questions?: (AssessmentQuestion & { result: { earned?: number; selectedAnswer?: string | null; isCorrect?: boolean; correctAnswer?: string; answerText?: string; feedback?: string } | null })[];
}
const levelName = (d?: string) => (d ? d.charAt(0) + d.slice(1).toLowerCase() : '');

/**
 * An Easy / Medium / Hard TESTING session granted by a Developer (the classic cxEnterAssessment / cxAssessResult). It uses the same question screen
 * as the official assessment, but the server stores it only in the testing tables: nothing is unlocked, no mastery or progress changes. Starting is
 * resume-safe (the same attempt comes back); the finished attempt is in the address (`?attempt=`).
 */
export default function TestingAssessmentPage() {
  const { overrideId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const course = (params.get('course') || '').toLowerCase();
  const attemptParam = params.get('attempt');
  const [run, setRun] = useState<TestingStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, AssessAnswer>>({});
  const [result, setResult] = useState<TestingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const start = useCallback(async () => {
    setError(null);
    try {
      const r = await testingApi.startAssessmentRaw<TestingStart & { error?: string }>(overrideId);
      if (!r.ok) { setError(r.data?.error || `Request failed (${r.status})`); return; }
      setRun(r.data);
    } catch (e) { setError(e instanceof Error ? e.message : 'The connection failed.'); }
  }, [overrideId]);
  useEffect(() => {
    if (attemptParam) {
      void testingApi.getAssessmentResultRaw<TestingResult & { error?: string }>(attemptParam)
        .then((r) => { if (r.ok && r.data.graded) setResult(r.data); else setError(r.data?.error || 'This testing attempt has no result yet.'); })
        .catch((e) => setError(e instanceof Error ? e.message : 'The connection failed.'));
    } else void start();
  }, [attemptParam, start]);
  useHideAssistant(!!run && !result);

  async function submit() {
    if (!run) return;
    setConfirm(false); setSubmitting(true); setError(null);
    try {
      const payload = Object.entries(answers).map(([questionId, a]) => ({ questionId, ...a }));
      const r = await testingApi.submitAssessmentRaw<TestingResult & { error?: string }>(run.attemptId, { body: { answers: payload } });
      if (!r.ok) { setError(r.data?.error || `Request failed (${r.status})`); setSubmitting(false); return; }
      setResult(r.data); setSubmitting(false);
      navigate(`/testing/assessment/${encodeURIComponent(overrideId)}?course=${course}&attempt=${encodeURIComponent(run.attemptId)}`, { replace: true });
    } catch (e) { setError(e instanceof Error ? e.message : 'The connection failed.'); setSubmitting(false); }
  }

  const back = <Link to={`/assessments?course=${course}`} className={buttonVariants({ variant: 'outline', size: 'sm' })} id="testingBack">Back to Assessments</Link>;
  if (result) {
    const fi = result.forInformationOnly || { passThreshold: null, metThreshold: null };
    const info = fi.passThreshold === null || fi.passThreshold === undefined ? 'The Hard level has no pass mark.' : `For information only: the ${levelName(result.difficulty)} pass mark is ${fi.passThreshold}%, and this attempt ${fi.metThreshold ? 'reached' : 'did not reach'} it. Nothing was unlocked or recorded.`;
    return (
      <div className="mx-auto max-w-3xl" data-testid="testing-result">
        <Card className="space-y-4 p-6">
          <span className="text-xs font-bold uppercase tracking-wider text-violet-800">Testing session result - {levelName(result.difficulty)} assessment</span>
          <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-extrabold text-slate-900" id="testingPercent">{result.percentage}%</h1><span className="rounded border border-violet-200 bg-violet-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-violet-800">Not counted</span></div>
          <p className="text-sm text-slate-700">{result.topicName}: {result.score} of {result.maxScore} marks.</p>
          <p className="rounded-lg border border-violet-200 bg-violet-50 p-2.5 text-xs text-violet-900" id="testingInfo">{info}</p>
          {Object.keys(result.subtopicBreakdown || {}).length > 0 && (
            <ul className="space-y-1.5 text-sm">{Object.entries(result.subtopicBreakdown!).map(([k, v]) => <li key={k} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 p-2.5"><span className="text-slate-800">{k}</span><span className="font-bold text-slate-700">{v.percentage}%</span></li>)}</ul>
          )}
          <ul className="space-y-2" id="testingReview">
            {(result.questions || []).map((q, i) => {
              const r = q.result || {}; const earned = r.earned ?? 0;
              return (
                <li key={q.id} className="space-y-1 rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-slate-600">Question {i + 1}</span>
                    <span className={cn('rounded border px-2 py-1 text-[10px] font-bold uppercase tracking-wide', earned >= q.maxScore ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : earned > 0 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-100 text-slate-700')}>{earned} / {q.maxScore}</span></div>
                  <p className="whitespace-pre-wrap text-sm font-semibold text-slate-900">{q.question}</p>
                  {q.questionType === 'MCQ'
                    ? <p className="text-xs text-slate-700">Your answer: {r.selectedAnswer || '(none)'}{r.isCorrect ? ' - correct' : ` - correct answer: ${r.correctAnswer || ''}`}</p>
                    : <><p className="whitespace-pre-wrap text-xs text-slate-700">Your answer: {r.answerText || '(none)'}</p>{r.feedback && <p className="text-xs text-slate-600">{r.feedback}</p>}</>}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-slate-600">{result.note}</p>
          {back}
        </Card>
      </div>
    );
  }
  if (error && !run) return <div className="mx-auto max-w-xl space-y-3"><ErrorState message={`Could not open the testing session: ${error}`} />{back}</div>;
  if (!run) return <LoadingState label="Opening the testing session…" />;
  const answered = run.questions.filter((q) => { const a = answers[q.id]; return !!a && (!!a.selectedAnswer || !!a.answerText?.trim()); }).length;
  return (
    <>
      <AssessmentQuiz testId="testing-quiz" questions={run.questions} answers={answers} onAnswer={(id, a) => setAnswers((x) => ({ ...x, [id]: a }))} onSubmit={() => setConfirm(true)} submitting={submitting}
        badge={`Testing session · ${levelName(run.difficulty)} assessment - ${run.topicName || ''}`} topicName={run.topicName || ''} error={error}
        notice={<p role="status" className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm font-semibold text-violet-900" id="testingBanner">Testing session - this attempt is not counted. It does not unlock any level or change your progress, mastery or results.</p>}
        footer={<p className="text-center text-xs text-slate-600">{back}</p>} />
      <Dialog open={confirm} id="testingConfirm" title="Submit this testing attempt?" onClose={() => setConfirm(false)}>
        <p className="text-sm text-slate-700">You have answered {answered} of {run.questions.length} questions. Unanswered questions score 0. You cannot change answers after submitting.</p>
        <div className="flex justify-end gap-2"><Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>Keep working</Button><Button size="sm" onClick={() => void submit()} id="testingSubmitNow">Submit now</Button></div>
      </Dialog>
    </>
  );
}
