import { cn } from '@/lib/utils';
import type { AssessmentResult, AssessmentReview, ReviewQuestion } from '@/types/api';

export const REVIEW_STATUS: Record<string, { label: string; cls: string }> = {
  CORRECT: { label: 'Correct', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  INCORRECT: { label: 'Incorrect', cls: 'border-red-200 bg-red-50 text-red-700' },
  PARTIAL: { label: 'Partly correct', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  UNANSWERED: { label: 'Not answered', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
};
const TYPE_LABEL: Record<string, string> = { MCQ: 'Multiple choice', SHORT_ANSWER: 'Short answer', PROBLEM_SOLVING: 'Problem / application' };

function Tile({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 bg-white p-3"><div className="text-[11px] font-semibold uppercase text-slate-600">{label}</div><div className="text-lg font-bold text-slate-900">{value}</div></div>;
}

/** One reviewed question. `exam` (the Final Test review) adds the marks line and whether the explanation / solution is instructor-verified. */
export function QuestionCard({ q, exam }: { q: ReviewQuestion & { official?: boolean }; exam?: boolean }) {
  const st = REVIEW_STATUS[q.status] ?? REVIEW_STATUS.UNANSWERED;
  const verified = exam ? <span className={cn('mr-1.5 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', q.official ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-white text-amber-800')}>{q.official ? 'Instructor-verified' : 'Unverified'}</span> : null;
  return (
    <li className="space-y-3 rounded-xl border border-slate-100 bg-white p-4" data-review-status={q.status}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-600">Question {q.index} · {TYPE_LABEL[q.questionType] ?? q.questionType}{q.subtopic ? ` · ${q.subtopic}` : ''}</span>
        <span className={cn('rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide', st.cls)}>{st.label}</span>
      </div>
      <p className="whitespace-pre-wrap text-sm font-semibold text-slate-900">{q.question}</p>
      {exam && <p className="text-xs font-semibold text-slate-700">Marks: {q.earned} of {q.maxScore}</p>}
      {q.questionType === 'MCQ' ? (
        <>
          <ul className="space-y-1.5">
            {(q.options ?? []).map((o) => {
              const right = o.letter === q.correctAnswer; const mine = o.letter === q.selectedAnswer;
              return (
                <li key={o.letter} className={cn('flex items-start gap-2 rounded-lg border p-2 text-sm', right ? 'border-emerald-300 bg-emerald-50' : mine ? 'border-red-300 bg-red-50' : 'border-slate-100 bg-white')}>
                  <span className="font-bold text-slate-700">{o.letter}.</span><span className="flex-1 text-slate-800">{o.text}</span>
                  {right && <span className="text-[10px] font-bold uppercase text-emerald-800">Correct answer</span>}
                  {mine && <span className={cn('text-[10px] font-bold uppercase', right ? 'text-emerald-800' : 'text-red-700')}>Your answer</span>}
                </li>
              );
            })}
          </ul>
          {q.status === 'UNANSWERED' && <p className="text-sm text-slate-600">You did not answer this question.</p>}
        </>
      ) : (
        <>
          {q.status === 'UNANSWERED' ? <p className="text-sm text-slate-600">You did not answer this question.</p> : (
            <>
              <div className="text-sm"><div className="text-[11px] font-semibold uppercase text-slate-600">Your answer</div><div className="whitespace-pre-wrap rounded-lg border border-slate-100 bg-slate-50 p-2 text-slate-800">{q.submittedAnswer}</div></div>
              <p className="text-xs text-slate-600">Marks: {q.earned} of {q.maxScore}{q.evaluatedBy === 'fallback' ? ' (scored by keyword match - AI marking was unavailable)' : ''}</p>
              {q.evaluationFeedback && <p className="text-xs text-slate-700">Feedback: {q.evaluationFeedback}</p>}
            </>
          )}
          {!!q.keyPoints?.length && <div className="text-sm"><div className="text-[11px] font-semibold uppercase text-slate-600">A complete answer covers</div><ul className="list-disc pl-5 text-slate-800">{q.keyPoints.map((k) => <li key={k}>{k}</li>)}</ul></div>}
          {q.solution?.steps?.length ? (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm">
              <div className="flex items-center gap-2">{verified}<span className="text-[11px] font-bold uppercase text-amber-800">Worked solution</span><span className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Unverified</span></div>
              <ol className="list-decimal space-y-1 pl-5 text-slate-800">{q.solution.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              {q.solution.example && <p className="text-slate-700">Example: {q.solution.example}</p>}
              <p className="text-[11px] text-amber-800">{q.solutionMessage || 'Unverified worked solution - not approved by an instructor.'}</p>
            </div>
          ) : q.solutionMessage ? <p className="text-xs italic text-slate-600">{q.solutionMessage}</p> : null}
        </>
      )}
      {q.explanation ? (
        <div className="rounded-lg border border-brand-100 bg-brand-50/60 p-3 text-sm"><div className="mb-0.5 text-[11px] font-bold uppercase text-brand-700">{verified}Explanation</div><div className="text-slate-800">{q.explanation}</div></div>
      ) : (q.questionType === 'MCQ' || q.questionType === 'SHORT_ANSWER') ? <p className="text-xs italic text-slate-600">{q.explanationMessage || 'A verified explanation is not available for this question yet.'}</p> : null}
    </li>
  );
}

/** The read-only answer review of a finished attempt (the classic renderAssessReview): everything comes from the saved attempt; nothing is recomputed here. */
export default function AssessmentReviewView({ rv, submitResult }: { rv: AssessmentReview; submitResult?: AssessmentResult | null }) {
  const s = rv.summary;
  const lvl = rv.status === 'pending_review' ? 'Result pending: some written answers are not marked yet.' : !rv.scored ? 'This attempt was not scored.' : s.passThreshold === null ? 'Hard level result recorded.' : s.passed ? `Level result: passed (threshold ${s.passThreshold}%).` : `Level result: below the ${s.passThreshold}% threshold.`;
  const tm = submitResult?.topicMastery ?? rv.mastery;
  const mLabel = submitResult?.topicMastery ? 'Updated mastery' : 'Current mastery';
  return (
    <section className="space-y-4" aria-labelledby="reviewHeading" data-testid="assess-review">
      <h3 id="reviewHeading" className="text-base font-bold text-slate-900">Answer review</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="Score" value={rv.scored ? `${s.score}/${s.maxScore} (${s.percentage}%)` : rv.status === 'pending_review' ? 'Pending' : 'Not scored'} />
        <Tile label="Correct" value={String(s.correct)} />
        <Tile label="Incorrect" value={String(s.incorrect)} />
        {s.partial > 0 && <Tile label="Partly correct" value={String(s.partial)} />}
        <Tile label="Not answered" value={String(s.unanswered)} />
      </div>
      <div className="space-y-2 text-sm">
        <p className="text-slate-700">{lvl}</p>
        {tm && rv.scored && <p className="text-slate-700" data-testid="review-mastery">{mLabel} for {rv.topicName || 'this topic'}: {typeof tm.previous === 'number' ? `${tm.previous}% → ` : ''}{tm.current}%{tm.status ? ` (${tm.status})` : ''}</p>}
        {rv.nextAction && <p className="rounded-xl border border-brand-100 bg-brand-50 p-3 font-semibold text-slate-900" data-testid="review-next">Next step: {rv.nextAction.message}</p>}
      </div>
      <ul className="space-y-3">{rv.questions.map((q) => <QuestionCard key={q.questionId} q={q} />)}</ul>
    </section>
  );
}
