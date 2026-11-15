import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { useCourses } from '@/features/courses';
import { useHideAssistant } from '@/features/ai-assistant';
import CourseTabs from '@/components/shared/CourseTabs';
import { OptionList, QuestionChips } from '@/components/shared/Quiz';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { PracticeNext } from '@/types/api';
import { practiceApi } from '@/features/practice/services/practiceApi';

// AA-safe fills for the white difficulty label (the classic -600 shades are below 4.5:1 for emerald and amber)
const DIFFICULTY_CLS: Record<string, string> = { EASY: 'bg-emerald-700', MEDIUM: 'bg-amber-700', HARD: 'bg-red-700' };

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/**
 * Adaptive practice for one topic (the classic screen_practice): the server picks the difficulty from the student's own recent answers on this
 * topic and says why. Each answer locks, shows right / wrong and the explanation at once (practice teaches, so the answer key is sent by design),
 * and is recorded on the server EXACTLY ONCE: unsaved answers go out one request at a time, quick clicks are queued, a failed save stays queued
 * and goes out with the next answer. The last question leads to the follow-up verification quiz. StudyGuard counts the time as PRACTICE.
 */
export default function PracticePage() {
  const { topicId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { courses, loading, error, reload } = useCourses();
  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || null;

  const [data, setData] = useState<PracticeNext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState<Record<number, string>>({});
  const [save, setSave] = useState<SaveState>('idle');
  const [finishing, setFinishing] = useState(false);

  // the save queue lives outside React state so a reply can never be applied to a newer practice session
  const answeredRef = useRef<Record<number, string>>({});
  const sessionRef = useRef({ recorded: new Set<number>(), saving: null as Promise<void> | null });

  const load = useCallback(async () => {
    setData(null); setLoadError(null); setIndex(0); setAnswered({}); setSave('idle');
    answeredRef.current = {}; sessionRef.current = { recorded: new Set(), saving: null };
    try { setData(await practiceApi.next<PracticeNext>(topicId, 5)); }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Unknown error'); }
  }, [topicId]);
  useEffect(() => { if (course) void load(); }, [course?.id, load]);   // eslint-disable-line react-hooks/exhaustive-deps

  const questions = data?.questions ?? [];
  const open = questions.length > 0;
  useHideAssistant(open);                                   // the classic app hides the assistant during practice
  useEffect(() => {
    if (!open || !course) return;
    void studyGuard.start('PRACTICE', { courseId: course.id, topicId });
    return () => { void studyGuard.end(); };
  }, [open, course, topicId]);

  function flush(): Promise<void> {
    const session = sessionRef.current;
    if (session.saving) return session.saving;              // the running loop picks the new answer up
    if (!course || !data) return Promise.resolve();
    const run = (async () => {
      setSave('saving');
      let failed = false;
      while (session === sessionRef.current) {
        const pending = Object.keys(answeredRef.current).map(Number).filter((i) => !session.recorded.has(i));
        if (pending.length === 0) break;
        const batch = pending.map((i) => ({ index: i, questionId: data.questions[i].id, selectedAnswer: answeredRef.current[i] }));
        try {
          await practiceApi.submit({ body: { courseId: course.id, topicId: data.questions[batch[0].index].topicId, answers: batch.map(({ questionId, selectedAnswer }) => ({ questionId, selectedAnswer })) } });
          batch.forEach((b) => session.recorded.add(b.index));
        } catch { failed = true; break; }                   // kept queued; sent with the next answer
      }
      session.saving = null;
      if (session === sessionRef.current) setSave(failed ? 'failed' : 'saved');
    })();
    session.saving = run;
    return run;
  }

  function choose(letter: string) {
    if (answeredRef.current[index] !== undefined) return;   // locked in
    answeredRef.current = { ...answeredRef.current, [index]: letter };
    setAnswered(answeredRef.current);
    void flush();
  }

  async function complete() {
    if (!course) return;
    setFinishing(true);
    await flush();                                          // the last answer is recorded before the follow-up opens
    const unsaved = Object.keys(answeredRef.current).some((i) => !sessionRef.current.recorded.has(Number(i)));
    if (unsaved) { setFinishing(false); return; }            // stay: the note below says so and the next click retries
    navigate(`/follow-up/${course.code.toLowerCase()}`);
  }

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (!course) return <ErrorState message="Practice opens from a topic on Learning Materials, which tells it the course." />;
  if (loadError) return <ErrorState message={`Could not load adaptive practice: ${loadError}`} onRetry={() => void load()} />;
  if (!data) return <LoadingState label="Choosing practice questions for your level…" />;
  if (!open) {
    return (
      <EmptyState>
        No {data.recommendation?.recommendedDifficulty ?? ''} practice questions are available for this topic yet.{' '}
        <Link to={`/materials?course=${course.code.toLowerCase()}&topic=${encodeURIComponent(topicId)}`} className="font-bold text-brand-700 hover:underline">Back to Learning Materials</Link>
      </EmptyState>
    );
  }

  const q = questions[index];
  const last = index === questions.length - 1;
  const selected = answered[index];
  const isCorrect = selected !== undefined && selected === q.correctAnswer;
  const shownDifficulty = data.recommendation.servedDifficulty || data.recommendation.recommendedDifficulty;

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="practice-quiz">
      <h1 className="sr-only">{course.code.toUpperCase()} Practice Session</h1>
      <Card className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-amber-800">{course.code.toUpperCase()} Practice Session</span>
            <span className="text-xs text-slate-600">Interactive Learning &amp; Feedback</span>
          </div>
          <div className="text-lg font-bold text-slate-900" id="practiceCounter">Practice Question {index + 1} of {questions.length}</div>
        </div>
        <CourseTabs courses={courses} activeId={course.id} label="Practice course" onSelect={(c) => navigate(`/materials?course=${c.code.toLowerCase()}`)} />
      </Card>

      <Card className="flex items-center gap-2 border-l-4 border-l-brand-400 bg-brand-50/40 p-3" data-testid="adaptive-banner">
        <span className={cn('shrink-0 rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-white', DIFFICULTY_CLS[shownDifficulty] ?? 'bg-brand-700')} id="practiceDifficulty">{shownDifficulty}</span>
        <span className="text-xs text-brand-900">{data.recommendation.reason}</span>
      </Card>

      <Card className="flex items-center gap-2 overflow-x-auto p-3">
        <span className="mr-2 shrink-0 text-xs font-bold text-slate-600">Practice Qs:</span>
        <QuestionChips id="practiceChips" count={questions.length} current={index} isDone={(i) => answered[i] !== undefined} onSelect={setIndex} doneTone="emerald" />
      </Card>

      <Card className="space-y-6 p-6 md:p-8">
        <div>
          <span className="mb-3 inline-block rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">Topic: {q.topicName}</span>
          <h2 id="practiceQuestionText" className="text-lg font-bold leading-snug text-slate-900 md:text-xl">{q.question}</h2>
        </div>
        {/* A-D by position: the server shuffles the options, `letter` stays the real answer key */}
        <OptionList labelledBy="practiceQuestionText" options={q.options.map((o, pos) => ({ key: o.letter, label: String.fromCharCode(65 + pos), text: o.text }))}
          selected={selected} onSelect={choose} reveal={{ correct: q.correctAnswer }} />

        {selected !== undefined && (
          <div role="status" data-testid="practice-feedback" className={cn('rounded-xl border p-4 text-xs leading-relaxed', isCorrect ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900')}>
            <div className={cn('mb-1 font-bold', isCorrect ? 'text-emerald-800' : 'text-red-800')}>{isCorrect ? '✓ Correct Answer!' : '✗ Needs Revision'}</div>
            {q.explanation}
          </div>
        )}

        <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center">
          <Button variant="ghost" size="sm" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>← Previous Question</Button>
          {last
            ? <Button size="sm" onClick={() => void complete()} disabled={finishing}>{finishing ? 'Saving your answers…' : 'Complete Practice Session →'}</Button>
            : <Button size="sm" onClick={() => setIndex((i) => i + 1)}>Next Practice Question →</Button>}
        </div>
        <p className="text-xs text-slate-600" role="status" aria-live="polite" data-testid="practice-save">
          {save === 'saving' ? 'Saving your answer…' : save === 'saved' ? 'Your answers are saved to your learning record.' : save === 'failed' ? 'Your last answer could not be saved yet; it will be sent again with your next answer.' : ''}
        </p>
      </Card>
      <p className="text-center text-xs text-slate-600"><Link to={`/materials?course=${course.code.toLowerCase()}&topic=${encodeURIComponent(topicId)}`} className="hover:underline">Back to Learning Materials</Link></p>
    </div>
  );
}
