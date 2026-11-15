import { Link, useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useCourses } from '@/features/courses';
import { useLearningSession } from '@/features/learning-session';
import StatusBadge from '@/components/shared/StatusBadge';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import { masteryStatusOf } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Before / after (the classic s12), built only from the real follow-up response: averages over the topics it touched, each topic's previous and
 * new mastery and the server's status. The classic page's fixed "Critical Weak" / "Mastered" badges are replaced by the bands of the real averages,
 * and "Gap Successfully Remediated" is only claimed when every topic is now Mastered.
 */
export default function FollowUpResultPage() {
  const { code = '' } = useParams();
  const { courses, loading, error, reload } = useCourses();
  const { followUps } = useLearningSession();
  const course = courses.find((c) => c.code.toLowerCase() === code.toLowerCase()) || null;
  const result = followUps[code.toLowerCase()];

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (!course) return <ErrorState message={`The course "${code}" does not exist.`} />;
  if (!result || result.results.length === 0) {
    return <EmptyState>No verification result for {course.code.toUpperCase()} in this session. <Link to={`/follow-up/${course.code.toLowerCase()}`} className="font-bold text-brand-700 hover:underline">Take the verification quiz</Link></EmptyState>;
  }

  const rows = result.results;
  const withPrev = rows.filter((r) => r.previousMastery !== null);
  const avgBefore = withPrev.length > 0 ? Math.round(withPrev.reduce((s, r) => s + (r.previousMastery ?? 0), 0) / withPrev.length) : null;
  const avgAfter = Math.round(rows.reduce((s, r) => s + r.newMastery, 0) / rows.length);
  const allMastered = rows.every((r) => r.status === 'Mastered');

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="followup-result">
      <Card className="border-t-4 border-t-emerald-500 p-6 text-center md:p-8">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 shadow-sm"><CheckCircle2 className="h-8 w-8" aria-hidden="true" /></div>
        <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">{allMastered ? 'Gap Successfully Remediated' : 'Verification Recorded'}</span>
        <h1 className="mb-2 text-2xl font-bold text-slate-900 md:text-3xl">Learning Progress Verified: {course.code.toUpperCase()}</h1>
        <p className="mx-auto mb-8 max-w-lg text-sm text-slate-600">Your follow-up assessment measured your updated understanding of {rows.map((r) => r.topic).join(', ')}.</p>

        <div className="mb-6 grid grid-cols-1 gap-4 text-left md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5" data-testid="before-card">
            <div className="mb-2 text-xs font-bold uppercase text-slate-600">Before Follow-Up</div>
            <div className={cn('mb-1 text-2xl font-bold', avgBefore === null ? 'text-slate-700' : avgBefore >= 80 ? 'text-emerald-700' : avgBefore >= 40 ? 'text-amber-700' : 'text-red-700')}>{avgBefore !== null ? `${avgBefore}% Mastery` : 'No prior data'}</div>
            {avgBefore !== null && <StatusBadge status={masteryStatusOf(avgBefore)} />}
            <ul className="mt-4 space-y-1 text-xs text-slate-700">
              {withPrev.map((r) => <li key={r.topic}>• {r.topic}: was {r.previousMastery}% ({r.status === 'Mastered' ? 'now mastered' : 'needed work'})</li>)}
              {withPrev.length === 0 && <li>No earlier mastery was recorded for these topics.</li>}
            </ul>
          </div>
          <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50/50 p-5 shadow-sm" data-testid="after-card">
            <div className="mb-2 text-xs font-bold uppercase text-emerald-800">After Remediation</div>
            <div className="mb-1 text-2xl font-bold text-emerald-800">{avgAfter}% Mastery</div>
            <StatusBadge status={masteryStatusOf(avgAfter)} />
            <ul className="mt-4 space-y-1 text-xs text-emerald-900">
              {rows.map((r) => <li key={r.topic}>✓ {r.topic}: now {r.newMastery}% ({r.status}){r.improvement !== null && r.improvement !== 0 ? `, ${r.improvement > 0 ? '+' : ''}${r.improvement} points` : ''}</li>)}
            </ul>
          </div>
        </div>

        <div className="mb-6 rounded-xl border border-brand-200 bg-brand-50 p-4 text-left text-xs text-brand-900" data-testid="impact">
          {result.message ? <><strong>Adaptive Path Update:</strong> {result.message}</> : <><strong>Result recorded.</strong> Your mastery scores have been updated in the database.</>}
        </div>

        <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
          <Link to={`/progress?course=${course.code.toLowerCase()}`} className={cn(buttonVariants({ size: 'lg' }), 'w-full sm:w-auto')}>View Course Progress Hub →</Link>
          <Link to="/" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'w-full sm:w-auto')}>Return to Dashboard</Link>
        </div>
      </Card>
    </div>
  );
}
