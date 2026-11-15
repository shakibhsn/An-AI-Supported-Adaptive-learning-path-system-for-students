import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Flag } from 'lucide-react';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { useCourses } from '@/features/courses';
import { useLearningSession } from '@/features/learning-session';
import { useHideAssistant } from '@/features/ai-assistant';
import DiagnosticIntroCard from '@/features/diagnostic/components/DiagnosticIntroCard';
import CourseTabs from '@/components/shared/CourseTabs';
import { OptionList, QuestionChips } from '@/components/shared/Quiz';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import type { DiagnosticQuestion, DiagnosticResult } from '@/types/api';
import { diagnosticApi } from '@/features/diagnostic/services/diagnosticApi';

type Letter = 'A' | 'B' | 'C' | 'D';

/**
 * Diagnostic Assessment for one course: intro, then the questions (any order, mark for review), then a submit that the server scores.
 * The correct answers never reach the browser. StudyGuard records the time as a QUIZ span while the questions are open.
 */
export default function DiagnosticPage() {
  const { code = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { courses, loading, error, reload } = useCourses();
  const { setResult, onboardingQueue } = useLearningSession();
  const course = courses.find((c) => c.code.toLowerCase() === code.toLowerCase()) || null;

  const [questions, setQuestions] = useState<DiagnosticQuestion[] | null>(null);
  const [loadingQ, setLoadingQ] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, Letter>>({});
  const [flagged, setFlagged] = useState<Set<number>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // a new course resets everything
  useEffect(() => { setQuestions(null); setIndex(0); setAnswers({}); setFlagged(new Set()); setLoadError(null); setSubmitError(null); }, [course?.id]);

  async function start() {
    if (!course) return;
    setLoadingQ(true); setLoadError(null);
    try { const q = await diagnosticApi.getQuestions<DiagnosticQuestion[]>(course.id); setQuestions(q); setIndex(0); setAnswers({}); setFlagged(new Set()); }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Unknown error'); }
    finally { setLoadingQ(false); }
  }
  // onboarding opens the questions directly (its own step was the intro)
  const autostart = params.get('start') === '1';
  useEffect(() => { if (autostart && course && !questions && !loadingQ && !loadError) void start(); }, [autostart, course?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  useHideAssistant(!!questions);                          // no AI help while the diagnostic questions are open

  // StudyGuard: the diagnostic is quiz time while its questions are on screen
  useEffect(() => {
    if (!questions || !course) return;
    void studyGuard.start('QUIZ', { courseId: course.id });
    return () => { void studyGuard.end(); };
  }, [questions, course]);

  async function submit() {
    if (!course || !questions) return;
    setSubmitting(true); setSubmitError(null);
    try {
      const body = { courseId: course.id, answers: questions.map((q, i) => ({ questionId: q.id, selectedAnswer: answers[i] || '' })).filter((a) => a.selectedAnswer) };
      const result = await diagnosticApi.submit<DiagnosticResult>({ body });
      setResult(course.code, result);
      navigate(`/diagnostic/${course.code.toLowerCase()}/result`);
    } catch (e) { setSubmitError(`Could not submit your diagnostic: ${e instanceof Error ? e.message : 'Unknown error'}`); }
    finally { setSubmitting(false); }
  }

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (courses.length === 0) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  if (!code) return <Navigate to={`/diagnostic/${courses[0].code.toLowerCase()}`} replace />;
  if (!course) return <ErrorState message={`The course "${code}" does not exist.`} />;

  if (!questions) {
    const onboarding = onboardingQueue[0] === course.code.toLowerCase();
    return (
      <div className="mx-auto max-w-xl space-y-6 md:mt-8">
        {!onboarding && <div className="flex justify-center"><CourseTabs courses={courses} activeId={course.id} label="Diagnostic course" onSelect={(c) => navigate(`/diagnostic/${c.code.toLowerCase()}`)} /></div>}
        {loadError && <ErrorState message={`Could not load the diagnostic quiz: ${loadError}`} />}
        <DiagnosticIntroCard code={course.code} onStart={() => void start()} busy={loadingQ} />
      </div>
    );
  }
  if (questions.length === 0) return <EmptyState>No diagnostic questions found for this course.</EmptyState>;

  const q = questions[index];
  const last = index === questions.length - 1;
  const answered = Object.keys(answers).length;
  const options: [Letter, string][] = [['A', q.optionA], ['B', q.optionB], ['C', q.optionC], ['D', q.optionD]];

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="diag-quiz">
      <h1 className="sr-only">{course.code.toUpperCase()} Diagnostic Assessment</h1>
      <Card className="flex flex-col justify-between gap-3 p-5 sm:flex-row sm:items-center" role="region" aria-label="Diagnostic progress summary">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-brand-700">{course.code.toUpperCase()} Diagnostic Assessment</span>
          <div className="text-lg font-bold text-slate-900" id="diagCounter">Question {index + 1} of {questions.length}</div>
          <div className="text-xs text-slate-600">{answered} of {questions.length} answered</div>
        </div>
        <Button variant="ghost" size="sm" className="rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200" onClick={() => void submit()} disabled={submitting}>Submit Quiz Early</Button>
      </Card>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label="Diagnostic progress" aria-valuemin={1} aria-valuemax={questions.length} aria-valuenow={index + 1}>
        <div className="h-2 rounded-full bg-brand-500 transition-all duration-300" style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
      </div>

      <Card className="flex items-center gap-2 overflow-x-auto p-3">
        <span className="mr-2 shrink-0 text-xs font-bold text-slate-600">Questions:</span>
        <QuestionChips id="diagChips" count={questions.length} current={index} isDone={(i) => !!answers[i]} isFlagged={(i) => flagged.has(i)} onSelect={setIndex} />
      </Card>

      <Card className="space-y-6 p-6 md:p-8">
        <div>
          <span className="mb-3 inline-block rounded border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">Topic: {q.topicName}</span>
          <h2 id="diagQuestionText" className="text-lg font-bold leading-snug text-slate-900 md:text-xl">{q.question}</h2>
        </div>
        <OptionList labelledBy="diagQuestionText" options={options.map(([letter, text]) => ({ key: letter, label: letter, text }))} selected={answers[index]} onSelect={(k) => setAnswers((x) => ({ ...x, [index]: k as Letter }))} />
        {submitError && <ErrorState message={submitError} />}
        <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center">
          <Button variant="ghost" size="sm" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>← Previous Question</Button>
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <Button variant="outline" size="sm" aria-pressed={flagged.has(index)} onClick={() => setFlagged((f) => { const n = new Set(f); if (n.has(index)) n.delete(index); else n.add(index); return n; })}>
              <Flag className="h-3.5 w-3.5" aria-hidden="true" /> {flagged.has(index) ? 'Marked for Review' : 'Mark for Review'}
            </Button>
            {last
              ? <Button size="sm" onClick={() => void submit()} disabled={submitting}>{submitting ? 'Calculating your results...' : 'Submit Diagnostic Assessment →'}</Button>
              : <Button size="sm" onClick={() => setIndex((i) => i + 1)}>Next Question →</Button>}
          </div>
        </div>
        {last && answered < questions.length && <p className="text-xs text-slate-600" role="note">{questions.length - answered} question{questions.length - answered === 1 ? ' is' : 's are'} not answered and will not be counted.</p>}
      </Card>
      <p className="text-center text-xs text-slate-600"><Link to={`/courses/${course.code.toLowerCase()}`} className="hover:underline">Leave the diagnostic (answers are not saved)</Link></p>
    </div>
  );
}
