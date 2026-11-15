import { useHideAssistant } from '@/features/ai-assistant';
import { OptionList } from '@/components/shared/Quiz';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { Stem } from '@/components/shared/QuestionStem';
import { answered, useFinalTestEngine } from '@/features/final-test/hooks/useFinalTestEngine';
import type { ExamAttemptView, ExamResult } from '@/types/api';

const TYPE_LABEL: Record<string, string> = { MCQ: 'Multiple choice', SHORT_ANSWER: 'Short answer', PROBLEM_SOLVING: 'Problem solving', CODING: 'Coding' };

/** The running Final Test screen (the classic examView): rendering only. All exam rules live in `useFinalTestEngine`. */
export default function FinalTestRunner({ view, title, onFinished }: { view: ExamAttemptView; title: string; onFinished: (r: ExamResult) => void }) {
  useHideAssistant(true);
  const { answerTabQuestion, answers, banner, confirmSubmit, flushPending, index, openSubmit, questions, remaining, setAnswer, setIndex, setSubmitDialog, status, submitDialog, submitError, tabDialog } = useFinalTestEngine(view, onFinished);

  if (questions.length === 0) return <Card className="p-6 text-sm text-slate-700">This exam has no questions.</Card>;
  const q = questions[Math.min(index, questions.length - 1)];
  const cur = answers[q.id] || {};
  const done = questions.filter((x) => answered(answers[x.id])).length;
  const total = Math.ceil(remaining / 1000);
  const clock = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  const go = (i: number) => { flushPending(); setIndex(Math.max(0, Math.min(questions.length - 1, i))); };
  const locked = !!banner;

  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="ft-exam">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 md:p-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-brand-700">Full Topic Exam</span>
          <h1 className="text-lg font-bold text-slate-900">{title}</h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-[11px] font-semibold uppercase text-slate-600">Time remaining</div>
            <div id="ftTimer" role="timer" aria-live="off" className={cn('font-mono text-2xl font-extrabold', remaining <= 120000 ? 'text-red-700' : remaining <= 600000 ? 'text-amber-700' : 'text-slate-900')}>{clock}</div>
          </div>
          <Button size="sm" onClick={openSubmit} disabled={locked} id="ftSubmitBtn">Submit exam</Button>
        </div>
      </Card>
      {banner && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900" id="ftBanner">{banner}</p>}
      {(view.isDevTest || view.testingSession) && <p role="status" className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm font-semibold text-violet-900">{view.testingSession ? 'Testing session - not counted. It does not change your progress, mastery, attempts, achievements or results.' : 'Developer test attempt - not counted. No mastery, result, achievement or learning path is recorded.'}</p>}
      {submitError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{submitError}</p>}

      <Card className="space-y-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-600" id="ftCounter">Question {index + 1} of {questions.length}</span>
          <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700">{TYPE_LABEL[q.questionType] || q.questionType}</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-500" style={{ width: `${((index + 1) / questions.length) * 100}%` }} /></div>
        <div className="flex flex-wrap gap-1.5" aria-label="Question navigation" id="ftChips">
          {questions.map((x, i) => (
            <button key={x.id} type="button" onClick={() => go(i)} aria-current={i === index ? 'step' : undefined} aria-label={`Question ${i + 1}${answered(answers[x.id]) ? ' (answered)' : ' (not answered)'}`}
              className={cn('h-8 w-8 rounded-lg border text-xs font-bold transition-colors', i === index && 'ring-2 ring-brand-400', answered(answers[x.id]) ? 'border-brand-500 bg-brand-500 text-ink' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>{i + 1}</button>
          ))}
        </div>
        <Stem text={q.question} id="ftQuestionText" />
        <div className="space-y-2" id="ftAnswerArea">
          {q.questionType === 'MCQ' ? (
            <>
              <OptionList labelledBy="ftQuestionText" options={(q.options ?? []).map((o) => ({ key: o.letter, label: o.letter, text: o.text }))} selected={cur.selectedAnswer || undefined} onSelect={(k) => { if (!locked) setAnswer(q, { selectedAnswer: k }); }} />
              {cur.selectedAnswer && !locked && <button type="button" className="text-xs font-semibold text-slate-600 hover:underline" onClick={() => setAnswer(q, { selectedAnswer: '' })}>Clear my answer</button>}
            </>
          ) : q.questionType === 'CODING' ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Coding answers cannot be entered in this version of LearnSight yet. Coding questions only exist in development and test builds; this one scores 0 unless its code is submitted in the classic LearnSight.</p>
          ) : (
            <>
              <label htmlFor="ftTextAnswer" className="sr-only">Your answer</label>
              <textarea id="ftTextAnswer" maxLength={5000} disabled={locked} value={cur.answerText ?? ''}
                placeholder={q.questionType === 'PROBLEM_SOLVING' ? 'Show your working step by step...' : 'Write your answer...'}
                onChange={(e) => setAnswer(q, { answerText: e.target.value }, true)} onBlur={flushPending}
                className="min-h-[160px] w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-300" />
              <div className="text-right text-[11px] text-slate-600">{(cur.answerText ?? '').length} / 5000</div>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => go(index - 1)} disabled={index === 0}>Previous</Button>
            <Button size="sm" onClick={() => go(index + 1)} disabled={index === questions.length - 1}>Next</Button>
          </div>
          <span className={cn('text-xs font-semibold', status.bad ? 'text-red-700' : 'text-slate-600')} aria-live="polite" id="ftSaveStatus">{status.text}</span>
        </div>
        <p className="text-xs text-slate-600" id="ftCounts">Answered {done} of {questions.length}</p>
      </Card>

      <Dialog open={submitDialog} id="ftSubmitDialog" title="Submit the exam?" onClose={() => setSubmitDialog(false)}>
        <p className="text-sm text-slate-700" id="ftSubmitBody">{done < questions.length
          ? `You have answered ${done} of ${questions.length} questions. The ${questions.length - done} unanswered question${questions.length - done === 1 ? '' : 's'} will score 0. You cannot change your answers after submitting.`
          : `You have answered all ${questions.length} questions. You cannot change your answers after submitting.`}</p>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" size="sm" onClick={() => setSubmitDialog(false)}>Keep working</Button>
          <Button size="sm" onClick={() => void confirmSubmit()} id="ftSubmitNow">Submit now</Button>
        </div>
      </Dialog>

      {/* shown when the student returns after FIRST leaving the exam tab; it cannot be dismissed without answering */}
      <Dialog open={tabDialog.open} alert id="ftTabDialog" title="Are you sure you want to continue the exam?" initialFocus="#ftTabYes" className="border-t-4 border-t-red-500">
        <p className="text-sm text-slate-700">You left the exam tab. If you leave again, your exam will be automatically submitted.</p>
        <p className="text-xs font-semibold text-slate-700" aria-live="polite">{tabDialog.error}</p>
        <div className="flex flex-col justify-end gap-3 pt-2 sm:flex-row">
          <Button variant="destructive" size="sm" onClick={() => void answerTabQuestion('SUBMIT')} disabled={tabDialog.busy} id="ftTabNo">NO - Submit Exam</Button>
          <Button size="sm" onClick={() => void answerTabQuestion('CONTINUE')} disabled={tabDialog.busy} id="ftTabYes">YES - Continue Exam</Button>
        </div>
      </Dialog>
    </div>
  );
}
