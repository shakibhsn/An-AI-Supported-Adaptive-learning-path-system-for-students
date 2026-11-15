import PageHeader from '@/components/shared/PageHeader';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useCourses } from '@/features/courses';
import { useApiData } from '@/hooks/useApiData';
import { useCoursesWithProgress } from '@/features/courses';
import CourseTabs from '@/components/shared/CourseTabs';
import MasteryMapGrid from '@/components/shared/MasteryMapGrid';
import { ImprovementList, InsightsList } from '@/components/shared/InsightsAndImprovement';
import { buttonVariants } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import type { AssessmentImprovement, InsightsResponse, LearningProfile, MasteryMap, PathHistory, Topic, TopicProgress } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';
import { AsyncSection, SectionCard } from '@/components/shared/SectionCard';
import { Stats } from '@/features/progress/components/ProgressStats';
import { PathHistorySection } from '@/features/progress/components/PathHistorySection';
import { LearningProfileSection } from '@/features/progress/components/LearningProfileSection';
import { AnalyzeSection } from '@/features/progress/components/AnalyzeSection';

/** Student Course Progress Hub: per-course proficiency, mastery map, improvement, path history, learning profile, insights and the on-demand AI analysis. */
export default function ProgressPage() {
  const { courses, loading, error, reload } = useCourses();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || courses[0] || null;
  const id = course?.id ?? '';
  const { progById, loading: cwpLoading } = useCoursesWithProgress();
  const prog = course ? progById[course.id] : undefined;
  const topics = useApiData(() => (course ? learnerApi.getTopics<Topic[]>(course.id) : Promise.resolve([])), [course?.id]);
  const improvement = useApiData(() => learnerApi.getAssessmentImprovement<{ results: AssessmentImprovement[] }>(), []);
  const map = useApiData(() => (course ? learnerApi.getMasteryMap<MasteryMap>(course.id) : Promise.resolve(null)), [course?.id]);
  const insights = useApiData(() => (course ? learnerApi.getCourseInsights<InsightsResponse>(course.id) : Promise.resolve(null)), [course?.id]);
  const stats = useApiData(() => (course ? learnerApi.getCourseProgress<{ progress: TopicProgress[] }>(course.id) : Promise.resolve({ progress: [] })), [course?.id]);
  const history = useApiData(() => (course ? learnerApi.getPathHistory<PathHistory>(course.id) : Promise.resolve(null as unknown as PathHistory)), [course?.id]);
  const profile = useApiData(() => (course ? learnerApi.getLearningProfile<LearningProfile>(course.id) : Promise.resolve(null as unknown as LearningProfile)), [course?.id]);
  // every block is shown at once, after all of them have answered: sections that arrive one by one push the ones below them down (layout shift)
  const settled = !cwpLoading && ![topics, improvement, map, insights, stats, history, profile].some((x) => x.loading);

  return (
    <div className="space-y-6">
      <PageHeader variant="plain" title="Student Course Progress Hub" description="Independent topic proficiencies and diagnostic records." actions={<Link to="/" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>← Back to Dashboard</Link>} />
      {loading && <LoadingState label="Loading your courses…" />}
      {error && <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />}
      {!loading && !error && !course && <EmptyState>No courses are available for your account yet.</EmptyState>}
      {course && (
        <>
          <CourseTabs courses={courses} activeId={course.id} variant="underline" suffix=" Progress" label="Course progress" onSelect={(c) => navigate(`/progress?course=${c.code.toLowerCase()}`)} />
          {!settled && <div className="min-h-[60vh]"><LoadingState label="Loading your progress…" /></div>}
          {settled && <>
          <Stats s={stats} code={course.code} done={prog?.topicsCompleted ?? 0} total={prog?.topicsTotal ?? (topics.data?.length ?? 0)} />
          <SectionCard title="Topic Mastery Map" sub="Real status per topic, from your stored assessment data.">
            <AsyncSection state={map} what="the mastery map">{(m) => <MasteryMapGrid topics={m.topics} />}</AsyncSection>
          </SectionCard>
          <SectionCard title="Assessment Improvement" sub="First vs. most recent completed assessment per topic - real attempts only.">
            <AsyncSection state={improvement} what="assessment improvement">
              {(imp) => {
                const ids = new Set((topics.data ?? []).map((t) => t.id));
                const rows = imp.results.filter((r) => ids.has(r.topicId));
                return rows.length === 0 ? <p className="text-sm text-slate-600">No completed topic assessments yet for this course.</p> : <ImprovementList results={rows} />;
              }}
            </AsyncSection>
          </SectionCard>
          <PathHistorySection s={history} />
          <LearningProfileSection s={profile} />
          <SectionCard title="Learning Insights" sub="Instant, data-only observations - no AI call, just your real stored numbers.">
            <AsyncSection state={insights} what="learning insights">
              {(d) => !d.hasData ? <p className="text-sm text-slate-600">Complete a diagnostic for this course to get personalized insights.</p>
                : d.insights.length === 0 ? <p className="text-sm text-slate-600">No standout insights yet - keep practicing and check back.</p> : <InsightsList insights={d.insights} />}
            </AsyncSection>
          </SectionCard>
          <AnalyzeSection key={course.id} courseId={id} />
          </>}
        </>
      )}
    </div>
  );
}
