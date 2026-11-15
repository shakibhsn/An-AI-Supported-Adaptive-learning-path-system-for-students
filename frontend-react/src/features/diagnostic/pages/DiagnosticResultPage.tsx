import { useState } from 'react';
import { courseTheme } from '@/config/courseTheme';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { useCourses } from '@/features/courses';
import { useLearningSession } from '@/features/learning-session';
import StatusBadge from '@/components/shared/StatusBadge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import { learnerApi } from '@/services/api/learnerApi';

// each course keeps its accent on the card's top edge (literal class names so the build includes them)

/** Diagnostic Results: the server's own scoring of the attempt just submitted, per topic; during onboarding it continues the setup. */
export default function DiagnosticResultPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { courses, loading } = useCourses();
  const { results, onboardingQueue, completeOnboardingCourse } = useLearningSession();
  const [busy, setBusy] = useState(false);
  const course = courses.find((c) => c.code.toLowerCase() === code.toLowerCase()) || null;
  const result = results[code.toLowerCase()];

  if (loading) return <LoadingState />;
  if (!course) return <ErrorState message={`The course "${code}" does not exist.`} />;
  const lower = course.code.toLowerCase(); const upper = course.code.toUpperCase();
  if (!result) {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center">
        <h1 className="text-xl font-bold text-slate-900">No recent {upper} diagnostic result</h1>
        <p className="mt-2 text-sm text-slate-600">Results are shown right after you submit a diagnostic in this session. Your saved mastery is on the Course and Progress pages.</p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <Link to={`/diagnostic/${lower}`} className={buttonVariants({ size: 'md' })}>Take the {upper} diagnostic</Link>
          <Link to={`/courses/${lower}`} className={buttonVariants({ variant: 'secondary', size: 'md' })}>{upper} Course Overview</Link>
        </div>
      </Card>
    );
  }

  const accuracy = result.totalQuestions ? Math.round((result.score / result.totalQuestions) * 100) : 0;
  const weakest = result.weakTopics.slice(0, 2).map((t) => `${t.topic} (${t.score}%)`).join(' and ');
  const rows = Object.values(result.topicScores).sort((a, b) => b.score - a.score);
  const onboarding = onboardingQueue[0] === lower;

  async function continueSetup() {
    setBusy(true);
    try { await learnerApi.generateLearningPath({ body: { courseId: course!.id } }); } catch { /* no weak topics yet is fine - onboarding still proceeds */ }
    const remaining = onboardingQueue.filter((c) => c !== lower);
    completeOnboardingCourse(lower);
    setBusy(false);
    navigate(remaining.length > 0 ? '/onboarding/diagnostic' : '/onboarding/ready');
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card className={cn('border-t-4 p-6 md:p-8', courseTheme(upper).borderT)} data-testid="diag-result">
        <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-brand-700">Assessment Evaluation Complete</span>
            <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">{upper} Diagnostic Results</h1>
            <p className="text-sm text-slate-600">{result.totalQuestions} Questions Evaluated</p>
          </div>
          <div className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-center" id="diagResultScoreBox">
            <div className="text-xs font-bold uppercase text-brand-700">Diagnostic Score</div>
            <div className="text-3xl font-extrabold text-brand-800" id="diagResultScore">{result.score} / {result.totalQuestions}</div>
            <div className="text-[11px] font-medium text-brand-700">{accuracy}% Accuracy</div>
          </div>
        </div>
        <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-700">Diagnostic Summary</h2>
          <p className="text-sm leading-relaxed text-slate-600">
            {result.weakTopics.length > 0 ? <>Your most urgent areas to address are <span className="font-semibold text-red-700">{weakest}</span>.</> : 'Great work - no critical weak areas were identified in this assessment.'}
          </p>
        </div>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Topic-Level Diagnostic Breakdown</h2>
        <ul className="mb-6 space-y-2.5" id="diagResultBreakdown">
          {rows.map((t) => (
            <li key={t.topic} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white p-3">
              <span className="text-sm font-semibold text-slate-800">{t.topic}</span>
              <span className="flex items-center gap-4"><span className="text-xs text-slate-600">{t.correct}/{t.total} Correct</span><StatusBadge status={t.status}>{t.score}% {t.status}</StatusBadge></span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col items-stretch justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <Link to={`/courses/${lower}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}><FileText className="h-3.5 w-3.5" aria-hidden="true" /> {upper} Course Overview →</Link>
          <Link to={`/diagnostic/${lower}`} className="text-center text-xs font-bold text-slate-700 hover:text-slate-900">Retake Diagnostic Assessment</Link>
          {onboarding
            ? <Button size="lg" onClick={() => void continueSetup()} disabled={busy}>{busy ? 'Saving your path…' : (onboardingQueue.length > 1 ? 'Continue Setup →' : 'Finish Setup →')}</Button>
            : <Link to={`/gaps?course=${lower}`} className={buttonVariants({ size: 'lg' })}>View Learning Gap Analysis (Next Step) →</Link>}
        </div>
      </Card>
    </div>
  );
}
