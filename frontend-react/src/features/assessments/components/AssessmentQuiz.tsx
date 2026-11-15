import { useState, type ReactNode } from 'react';
import { OptionList, QuestionChips } from '@/components/shared/Quiz';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/ui/state';
import type { AssessmentQuestion } from '@/types/api';

export type AssessAnswer = { selectedAnswer?: string; answerText?: string };
export const isAnswered = (a?: AssessAnswer) => !!a && (!!a.selectedAnswer?.trim() || !!a.answerText?.trim());

/**
 * The Easy / Medium / Hard question screen, shared by the official attempt and a Developer-granted testing session: counts, progress, chips,
 * multiple choice or a written answer, previous / next, and the submit on the last question (unanswered questions score 0).
 */
export default function AssessmentQuiz({ questions, answers, onAnswer, onSubmit, submitting, badge, topicName, notice, error, footer, testId = 'assess-quiz' }: {
  questions: AssessmentQuestion[]; answers: Record<string, AssessAnswer>; onAnswer: (questionId: string, a: AssessAnswer) => void; onSubmit: () => void; submitting: boolean;
  badge: string; topicName: string; notice?: ReactNode; error?: string | null; footer?: ReactNode; testId?: string;
}) {
  const [index, setIndex] = useState(0);
  if (questions.length === 0) return <EmptyState>This assessment has no questions.</EmptyState>;
  const i = Math.min(index, questions.length - 1);
  const q = questions[i];
  const last = i === questions.length - 1;
  const done = questions.filter((x) => isAnswered(answers[x.id])).length;
  const a = answers[q.id];
  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid={testId}>
      <h1 className="sr-only">{badge}</h1>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-amber-800">{badge}</span>
          <div className="text-lg font-bold text-slate-900" id="assessCounter">Question {i + 1} of {questions.length}</div>
        </div>
        <div className="text-xs text-slate-600" id="assessCounts">Answered {done} · Unanswered {questions.length - done}</div>
      </Card>
      {notice}
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label="Assessment progress" aria-valuemin={1} aria-valuemax={questions.length} aria-valuenow={i + 1}>
        <div className="h-2 rounded-full bg-amber-500 transition-all duration-300" style={{ width: `${((i + 1) / questions.length) * 100}%` }} />
      </div>
      <Card className="flex items-center gap-2 overflow-x-auto p-3">
        <span className="mr-2 shrink-0 text-xs font-bold text-slate-600">Questions:</span>
        <QuestionChips id="assessChips" count={questions.length} current={i} isDone={(k) => isAnswered(answers[questions[k].id])} onSelect={setIndex} />
      </Card>
      <Card className="space-y-6 p-6 md:p-8">
        <div>
          <span className="mb-3 inline-block rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">Subtopic: {q.subtopic || topicName}</span>
          <h2 id="assessQuestionText" className="whitespace-pre-wrap text-lg font-bold leading-snug text-slate-900 md:text-xl">{q.question}</h2>
        </div>
        {q.questionType === 'MCQ' ? (
          <OptionList labelledBy="assessQuestionText" options={(q.options ?? []).map((o) => ({ key: o.letter, label: o.letter, text: o.text }))} selected={a?.selectedAnswer} onSelect={(k) => onAnswer(q.id, { selectedAnswer: k })} />
        ) : (
          <div>
            <label htmlFor="assessText" className="sr-only">Your answer</label>
            <textarea id="assessText" rows={5} className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900" placeholder="Type your answer…"
              value={a?.answerText ?? ''} onChange={(e) => onAnswer(q.id, { answerText: e.target.value })} />
            <p className="mt-1 text-[11px] text-slate-600">Written answers are marked against the expected key points.</p>
          </div>
        )}
        {error && <ErrorState message={error} />}
        <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center">
          <Button variant="ghost" size="sm" onClick={() => setIndex(Math.max(0, i - 1))} disabled={i === 0 || submitting}>← Previous</Button>
          {last ? <Button size="sm" onClick={onSubmit} disabled={submitting}>{submitting ? 'Scoring your assessment…' : 'Submit Assessment →'}</Button>
            : <Button size="sm" onClick={() => setIndex(i + 1)}>Next →</Button>}
        </div>
        {last && done < questions.length && <p className="text-xs text-slate-600" role="note">{questions.length - done} question{questions.length - done === 1 ? ' is' : 's are'} not answered and will score 0.</p>}
      </Card>
      {footer}
    </div>
  );
}
