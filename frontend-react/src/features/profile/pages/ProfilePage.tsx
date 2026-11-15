import PageHeader from '@/components/shared/PageHeader';
import { buttonVariants } from '@/components/ui/button';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { fmtMinutes, topicsLabel } from '@/lib/format';
import { useAuth } from '@/features/auth';
import { useApiData } from '@/hooks/useApiData';
import { useCoursesWithProgress } from '@/features/courses';
import { type ActivityItem } from '@/features/progress';
import { type Focus } from '@/features/adaptive-learning';
import { ImprovementList, InsightsList } from '@/components/shared/InsightsAndImprovement';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/state';
import { topicsPercent } from '@/lib/format';
import type { ActivityByType, AssessmentImprovement, InsightsResponse, ProfileSummary } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';
import { AsyncSection, SectionCard } from '@/components/shared/SectionCard';
import { ACTIVITY_LABEL, dayLabelFor } from '@/features/profile/utils/activity';
import { AccountSection } from '@/features/profile/components/AccountSection';
import { TopicMasterySection } from '@/features/profile/components/TopicMasterySection';

/** Account, learning summary, per-course progress, topic mastery, current focus, insights, tracked time, improvement and the day-grouped activity feed. */
export default function ProfilePage() {
  const { logout } = useAuth();
  const summary = useApiData(() => learnerApi.getSummary<ProfileSummary & { activityByType: ActivityByType[] }>(), []);
  const { courses: mine, progById, loading: cl, error: ce, reload: cr } = useCoursesWithProgress();   // every course, as in Classic
  const focus = useApiData(() => learnerApi.getFocus<{ focuses: Focus[] }>(), []);
  const insights = useApiData(() => learnerApi.getInsights<InsightsResponse>(), []);
  const improvement = useApiData(() => learnerApi.getAssessmentImprovement<{ results: AssessmentImprovement[] }>(), []);
  const feed = useApiData(() => learnerApi.getActivity<{ items: ActivityItem[]; hasMore: boolean }>(20), []);

  const stats = summary.data ? [
    ['Topics Completed', topicsLabel(summary.data.topicsCompleted, summary.data.topicsTotal)], ['Learning Time', fmtMinutes(summary.data.learningTimeSeconds)], ['Courses Studied', String(summary.data.coursesStudied)],
    ['Topics Studied', String(summary.data.topicsStudied)], ['Topics Mastered', String(summary.data.topicsMastered)], ['Assessments Completed', String(summary.data.assessmentsCompleted)], ['Practice Completed', String(summary.data.practiceCompleted)],
  ] : [];
  const groups = useMemo(() => {
    const m = new Map<string, ActivityItem[]>();
    for (const it of feed.data?.items ?? []) { const l = dayLabelFor(it.timestamp); m.set(l, [...(m.get(l) ?? []), it]); }
    return [...m.entries()];
  }, [feed.data]);
  const timeRows = (summary.data?.activityByType ?? []).filter((r) => r.totalSeconds > 0).sort((a, b) => b.totalSeconds - a.totalSeconds);
  const totalSeconds = timeRows.reduce((n, r) => n + r.totalSeconds, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader variant="plain" title="Student Profile" description="Your account and real learning progress." actions={<Link to="/" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>← Back to Dashboard</Link>} />

      <AccountSection />

      <SectionCard title="Learning Summary" sub="Topics Completed counts passed Topic Final Tests. Topics Mastered is based on assessment mastery scores; a mastered topic may still need its Final Test.">
        <AsyncSection state={summary} what="your learning summary">
          {() => <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" id="profileSummaryGrid">{stats.map(([k, v]) => <div key={k} className="rounded-xl border border-slate-100 bg-slate-50 p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">{k}</div><div className="mt-1 text-xl font-extrabold text-slate-900">{v}</div></div>)}</div>}
        </AsyncSection>
      </SectionCard>

      <SectionCard title="Course-wise Progress" sub="Each course count shows topics with a passed Final Test. Mastery scores are listed separately below.">
        {cl && <LoadingState />}
        {ce && <ErrorState message={`Could not load course progress: ${ce}`} onRetry={cr} />}
        <div className="space-y-4" id="profileCourseProgress">
          {mine.map((c) => {
            const p = progById[c.id];
            return (
              <div key={c.id}>
                <div className="mb-1 flex items-center justify-between text-sm"><span className="font-bold text-slate-800">{c.code.toUpperCase()}</span><span className="font-semibold text-slate-600">{topicsLabel(p?.topicsCompleted, p?.topicsTotal)}</span></div>
                <div className="h-2 w-full rounded-full bg-slate-100" role="progressbar" aria-label={`${c.code} topics completed`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={topicsPercent(p?.topicsCompleted, p?.topicsTotal)}><div className="h-2 rounded-full bg-brand-500" style={{ width: `${topicsPercent(p?.topicsCompleted, p?.topicsTotal)}%` }} /></div>
              </div>
            );
          })}
        </div>
      </SectionCard>

      <TopicMasterySection />

      <SectionCard spacerWhenNoSub title="Current Learning Focus">
        <AsyncSection state={focus} what="your current focus">
          {(d) => d.focuses.length === 0 ? <p className="text-sm text-slate-600">No active learning path yet - generate one from the AI Study Plan screen to see your current focus here.</p> : (
            <div className="space-y-3" id="profileCurrentFocus">{d.focuses.map((f) => <div key={f.courseCode} className="rounded-xl border border-amber-200 bg-amber-50/60 p-4"><div className="text-xs font-bold uppercase tracking-wide text-amber-800">{f.courseCode}</div><div className="mt-0.5 text-sm font-extrabold text-slate-900">{f.topic}</div><p className="mt-1.5 text-xs leading-relaxed text-slate-600">{f.reason}</p></div>)}</div>
          )}
        </AsyncSection>
      </SectionCard>

      <SectionCard spacerWhenNoSub title="Learning Insights" sub="Instant, data-only observations across all your courses.">
        <AsyncSection state={insights} what="learning insights">
          {(d) => !d.hasData ? <p className="text-sm text-slate-600">Complete a diagnostic in any course to get personalized insights.</p>
            : d.insights.length === 0 ? <p className="text-sm text-slate-600">No standout insights yet - keep practicing and check back.</p> : <InsightsList insights={d.insights} />}
        </AsyncSection>
      </SectionCard>

      <SectionCard spacerWhenNoSub title="Learning Time Summary" sub="Real, tracked active learning time - not a claim about exact external video-watch time.">
        <AsyncSection state={summary} what="your learning time">
          {() => timeRows.length === 0 ? <p className="text-sm text-slate-600">No tracked learning activity yet - start a diagnostic, practice set, or material to begin tracking.</p> : (
            <div className="space-y-2" id="profileLearningTime">
              {timeRows.map((r) => <div key={r.activityType} className="flex items-center justify-between border-b border-slate-100 py-1.5 text-sm last:border-0"><span className="font-medium text-slate-700">{ACTIVITY_LABEL[r.activityType] || r.activityType}</span><span className="font-bold text-slate-900">{fmtMinutes(r.totalSeconds)}</span></div>)}
              <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm"><span className="font-bold text-slate-900">Total Active Learning Time</span><span className="font-extrabold text-brand-700">{fmtMinutes(totalSeconds)}</span></div>
            </div>
          )}
        </AsyncSection>
      </SectionCard>

      <SectionCard spacerWhenNoSub title="Assessment Improvement">
        <AsyncSection state={improvement} what="assessment improvement">
          {(d) => d.results.length === 0 ? <p className="text-sm text-slate-600">No assessments completed yet.</p> : <ImprovementList results={d.results} verbose />}
        </AsyncSection>
      </SectionCard>

      <SectionCard spacerWhenNoSub title="Recent Activity">
        <AsyncSection state={feed} what="recent activity">
          {(d) => groups.length === 0 ? <p className="text-sm text-slate-600">No activity yet - complete a material, practice set, or assessment to see it here.</p> : (
            <div className="space-y-5" id="profileActivityFeed">
              {groups.map(([label, items]) => (
                <div key={label}>
                  <div className="mb-2 border-b border-slate-100 pb-1 text-xs font-bold uppercase tracking-wide text-slate-600">{label}</div>
                  <div className="space-y-2">{items.map((it, i) => <div key={`${it.timestamp}-${i}`} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" /><div className="min-w-0"><div className="text-sm font-semibold text-slate-800">{it.label}</div>{it.subLabel && <div className="text-xs text-slate-600">{it.subLabel}</div>}</div></div>)}</div>
                </div>
              ))}
              {d.hasMore && <p className="pt-1 text-center text-xs text-slate-600">Showing your most recent activity.</p>}
            </div>
          )}
        </AsyncSection>
      </SectionCard>

      <div className="flex justify-end pb-2"><Button variant="destructive" onClick={() => void logout()}>Logout</Button></div>
    </div>
  );
}
