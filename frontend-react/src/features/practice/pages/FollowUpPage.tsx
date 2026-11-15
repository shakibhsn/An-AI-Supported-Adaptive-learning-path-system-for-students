import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { useCourses } from '@/features/courses';
import { useHideAssistant } from '@/features/ai-assistant';
import { useLearningSession } from '@/features/learning-session';
import CourseTabs from '@/components/shared/CourseTabs';
import { OptionList, QuestionChips } from '@/components/shared/Quiz';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import type { FollowUpQuestion, FollowUpResult } from '@/types/api';
import { practiceApi } from '@/features/practice/services/practiceApi';

/**
 * Follow-up verification quiz for one course (the classic s11), reached from "Complete Practice Session". The answers are withheld (a real
 * assessment); the server scores per topic and REPLACES those topics' mastery. Switching course keeps each course's answers, as before.
 * StudyGuard counts it as QUIZ time and the assistant is hidden while it is open.
 */
export default function FollowUpPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { courses, loading, error, reload } = useCourses();
  const { setFollowUp } = useLearningSession();
  const course = courses.find((c) => c.code.toLowerCase() === code.toLowerCase()) || null;

  const [questions, setQuestions] = useState<FollowUpQuestion[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Record<number, string>>>({});   // per course id
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function load(courseId: string) {
    setQuestions(null); setLoadError(null); setIndex(0); setSubmitError(null);
    try { setQuestions(await practiceApi.getFollowUp<FollowUpQuestion[]>(courseId)); }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Unknown error'); }
  }
  useEffect(() => { if (course) void load(course.id); }, [course?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  const open = !!questions && questions.length > 0;
  useHideAssistant(open);
  useEffect(() => {
    if (!open || !course) return;
    void studyGuard.start('QUIZ', { courseId: course.id });
    return () => { void studyGuard.end(); };
  }, [open, course]);

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (courses.length === 0) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  if (!code) return <Navigate to={`/follow-up/${courses[0].code.toLowerCase()}`} replace />;
  if (!course) return <ErrorState message={`The course "${code}" does not exist.`} />;
  if (loadError) return <ErrorState message={`Could not load the follow-up assessment: ${loadError}`} onRetry={() => void load(course.id)} />;
  if (!questions) return <LoadingState label="Loading the verification quiz…" />;

  const tabs = <CourseTabs courses={courses} activeId={course.id} label="Verification course" onSelect={(c) => navigate(`/follow-up/${c.code.toLowerCase()}`)} />;
  if (!open) return <div className="mx-auto max-w-3xl space-y-4"><div className="flex justify-center">{tabs}</div><EmptyState>No follow-up questions are available for {course.code.toUpperCase()} yet.</EmptyState></div>;

  const mine = answers[course.id] ?? {};
  const answered = Object.keys(mine).length;
  const q = questions[index];
  const last = index === questions.length - 1;

  async function submit() {
    if (!course || !questions) return;
    setSubmitting(true); setSubmitError(null);
    try {
      const body = { courseId: course.id, answers: questions.map((x, i) => ({ questionId: x.id, selectedAnswer: mine[i] })).filter((a) => a.selectedAnswer) };
      const result = await practiceApi.submitFollowUp<FollowUpResult>({ body });
      setFollowUp(course.code, result);
      navigate(`/follow-up/${course.code.toLowerCase()}/result`);
    } catch (e) { setSubmitError(`Could not submit the follow-up assessment: ${e instanceof Error ? e.message : 'Unknown error'}`); }
    finally { setSubmitting(false); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="followup-quiz">
      <h1 className="sr-only">{course.code.toUpperCase()} Verification Assessment</h1>
      <Card className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-brand-100 bg-brand-50 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-brand-700">{course.code.toUpperCase()} Verification Assessment</span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">{questions.length} Question{questions.length === 1 ? '' : 's'} Total</span>
          </div>
          <div className="text-lg font-bold text-slate-900" id="followupCounter">Follow-Up Question {index + 1} of {questions.length}</div>
          <div className="text-xs text-slate-600">{answered} of {questions.length} answered</div>
        </div>
        {tabs}
      </Card>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label="Verification progress" aria-valuemin={1} aria-valuemax={questions.length} aria-valuenow={index + 1}>
        <div className="h-2 rounded-full bg-emerald-500 transition-all duration-300" style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
      </div>

      <Card className="flex items-center gap-2 overflow-x-auto p-3">
        <span className="mr-2 shrink-0 text-xs font-bold text-slate-600">Verification Qs:</span>
        <QuestionChips id="followupChips" count={questions.length} current={index} isDone={(i) => mine[i] !== undefined} onSelect={setIndex} doneTone="emerald" />
      </Card>

      <Card className="space-y-6 p-6 md:p-8">
        <div>
          <span className="mb-3 inline-block rounded border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">Topic: {q.topicName}</span>
          <h2 id="followupQuestionText" className="text-lg font-bold leading-snug text-slate-900 md:text-xl">{q.question}</h2>
        </div>
        <OptionList labelledBy="followupQuestionText" options={q.options.map((o) => ({ key: o.letter, label: o.letter, text: o.text }))}
          selected={mine[index]} onSelect={(k) => setAnswers((a) => ({ ...a, [course.id]: { ...(a[course.id] ?? {}), [index]: k } }))} />
        {submitError && <ErrorState message={submitError} />}
        <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center">
          <Button variant="ghost" size="sm" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>← Previous Question</Button>
          {last
            ? <Button size="sm" className="h-auto whitespace-normal" onClick={() => void submit()} disabled={submitting || answered === 0}>{submitting ? 'Calculating your new mastery...' : `Submit ${course.code.toUpperCase()} Verification Quiz & View Mastery →`}</Button>
            : <Button size="sm" onClick={() => setIndex((i) => i + 1)}>Next Question →</Button>}
        </div>
        {last && answered === 0 && <p className="text-xs text-slate-600" role="note">Answer at least one question to submit.</p>}
        {last && answered > 0 && answered < questions.length && <p className="text-xs text-slate-600" role="note">{questions.length - answered} question{questions.length - answered === 1 ? ' is' : 's are'} not answered and will not be counted.</p>}
      </Card>
    </div>
  );
}
