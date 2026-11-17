import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { useCourses } from '@/features/courses';
import { useApiData } from '@/hooks/useApiData';
import { Card } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/state';
import { LogoMark } from '@/components/shared/Logo';
import { ApiError } from '@/services/api/client';
import { learnerApi } from '@/services/api/learnerApi';
import { onboardingApi } from '@/services/api/onboardingApi';
import type { OnboardingMode, OnboardingPath, TopicRow } from '@/types/api';
import OnboardingSteps from '@/features/onboarding/components/OnboardingSteps';
import CourseStep from '@/features/onboarding/components/CourseStep';
import TopicsStep from '@/features/onboarding/components/TopicsStep';
import PathStep from '@/features/onboarding/components/PathStep';
import DoneStep from '@/features/onboarding/components/DoneStep';
import { clearDraft, clearOnboardingSkip, readDraft, skipOnboardingForSession, useOnboardingState, writeDraft, type OnboardingDraft } from '@/features/onboarding/hooks/useOnboardingState';

/** Module-level on purpose: a component defined inside the page would be recreated on every render and lose the focus of the field being used. */
function Shell({ step, children, headingRef, onSkip }: { step: number; children: React.ReactNode; headingRef: React.RefObject<HTMLDivElement | null>; onSkip?: () => void }) {
  return (
    <div className="mx-auto mt-2 max-w-2xl md:mt-8" ref={headingRef}>
      <OnboardingSteps current={step} />
      <Card className="p-6 md:p-10" data-testid="onboarding">{children}</Card>
      {onSkip && <p className="mt-4 text-center text-xs"><button type="button" className="inline-flex min-h-[32px] items-center rounded-md px-3 py-1.5 font-semibold text-slate-600 underline-offset-2 hover:underline" id="onbSkip" onClick={onSkip}>Skip for now</button></p>}
    </div>
  );
}

/**
 * First-time setup (and "change my selections" later): 1 Choose Course, 2 Select Topics, 3 Your Learning Path, 4 Start Learning.
 * No diagnostic is taken and no AI is used: the path is built on the server from the course structure and what the student says is difficult.
 * Unsaved choices live in this tab (a refresh keeps them); the server saves everything only when the student confirms the path.
 */
export default function OnboardingWizardPage() {
  const { user } = useAuth();
  const { courses, loading: coursesLoading, error: coursesError, reload: reloadCourses } = useCourses();
  const { data: state, loading: stateLoading, error: stateError, reload: reloadState } = useOnboardingState();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const headingRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<OnboardingDraft>(() => readDraft(user?.id) ?? { step: 0, courseId: null, mode: 'specific', topicIds: [] });
  const [done, setDone] = useState<{ path: OnboardingPath; courseId: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const seeded = useRef(false);

  // a link like /onboarding?course=dsa (from "Change my selections") starts at that course, with the saved selection loaded
  useEffect(() => {
    if (seeded.current || coursesLoading || !state) return;
    seeded.current = true;
    const code = (params.get('course') || '').toLowerCase();
    const c = code ? courses.find((x) => x.code.toLowerCase() === code) : null;
    if (c) { const saved = state.selections[c.id]; setDraft({ step: saved ? 1 : 0, courseId: c.id, mode: saved?.mode ?? 'specific', topicIds: saved?.topicIds ?? [] }); }
  }, [coursesLoading, state, courses, params]);
  useEffect(() => { if (!done) writeDraft(user?.id, draft); }, [draft, done, user?.id]);
  useEffect(() => { headingRef.current?.querySelector<HTMLElement>('#onbHeading')?.focus({ preventScroll: true }); }, [draft.step, done]);

  const course = courses.find((c) => c.id === draft.courseId) ?? null;
  const topics = useApiData<TopicRow[] | null>(async () => (draft.courseId && draft.step >= 1 ? ((await learnerApi.getTopics<TopicRow[]>(draft.courseId)) ?? []).slice().sort((a, b) => (a.id < b.id ? -1 : 1)) : null), [draft.courseId, draft.step >= 1]);
  const body = { courseId: draft.courseId ?? '', mode: draft.mode, topicIds: draft.mode === 'specific' ? draft.topicIds : [] };
  const preview = useApiData<OnboardingPath | null>(async () => (draft.step === 2 && draft.courseId ? await onboardingApi.previewPath(body) : null), [draft.step, draft.courseId, draft.mode, draft.topicIds.join(',')]);

  const pickCourse = (id: string) => setDraft((d) => {
    if (d.courseId === id) return d;
    const saved = state?.selections[id];
    return { ...d, courseId: id, mode: saved?.mode ?? 'specific', topicIds: saved?.topicIds ?? [] };
  });
  const toggleTopic = (id: string) => setDraft((d) => ({ ...d, mode: 'specific', topicIds: d.mode === 'specific' && d.topicIds.includes(id) ? d.topicIds.filter((x) => x !== id) : [...(d.mode === 'specific' ? d.topicIds : []), id] }));
  const setMode = (m: Exclude<OnboardingMode, 'specific'>) => setDraft((d) => ({ ...d, mode: m, topicIds: [] }));
  const go = (step: 0 | 1 | 2) => setDraft((d) => ({ ...d, step }));

  const save = useCallback(async () => {
    if (!draft.courseId) return;
    setSaving(true); setSaveError(null);
    try {
      const r = await onboardingApi.complete(body);
      clearDraft(user?.id); clearOnboardingSkip(user?.id); reloadState();
      setDone({ path: r.path, courseId: draft.courseId });
    } catch (e) {
      setSaveError(e instanceof ApiError && e.status === 400 ? 'Some of your choices are no longer valid. Please go back and review them.' : e instanceof Error ? e.message : 'Could not save your learning path. Please try again.');
    } finally { setSaving(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, user?.id, reloadState]);

  const skip = () => { skipOnboardingForSession(user?.id); navigate('/'); };

  if (stateLoading) return <div className="mx-auto mt-8 max-w-2xl"><LoadingState label="Loading your setup…" /></div>;
  if (stateError || !state) return <div className="mx-auto mt-8 max-w-2xl"><ErrorState message={`Could not load your setup: ${stateError ?? 'unknown error'}`} onRetry={reloadState} /></div>;
  if (!state.available) {
    return (
      <div className="mx-auto mt-8 max-w-xl">
        <Card className="space-y-3 p-8 text-center" data-testid="onboarding-unavailable">
          <LogoMark className="mx-auto mb-2 h-14 w-14 rounded-xl p-1.5" />
          <h1 className="text-xl font-bold text-slate-900">Personalized setup is not available yet</h1>
          <p className="text-sm text-slate-600">You can start studying right away from your courses. Your progress is safe.</p>
          <div className="flex flex-wrap justify-center gap-2 pt-2"><Link to="/courses" className={buttonVariants({ size: 'md' })}>Go to My Courses</Link><Link to="/" className={buttonVariants({ variant: 'outline', size: 'md' })}>Dashboard</Link></div>
        </Card>
      </div>
    );
  }

  if (done) {
    const c = courses.find((x) => x.id === done.courseId);
    const code = c?.code ?? '';
    return (
      <Shell step={3} headingRef={headingRef}>
        <DoneStep path={done.path} courseCode={code} courseName={c?.name ?? 'Your course'}
          onStart={() => navigate(`/materials?course=${code.toLowerCase()}${done.path.recommendedStartTopicId ? `&topic=${encodeURIComponent(done.path.recommendedStartTopicId)}` : ''}`)}
          onChange={() => { setDone(null); setDraft({ step: 1, courseId: done.courseId, mode: done.path.mode, topicIds: done.path.mode === 'specific' ? done.path.selfReportedTopics.map((t) => t.id) : [] }); }} />
      </Shell>
    );
  }

  return (
    <Shell step={draft.step} headingRef={headingRef} onSkip={skip}>
      {draft.step === 0 && <CourseStep courses={courses} loading={coursesLoading} error={coursesError} reload={reloadCourses} courseId={draft.courseId} enrolledIds={state.enrolledCourseIds} onPick={pickCourse} onNext={() => go(1)} />}
      {draft.step === 1 && <TopicsStep topics={topics.data ?? []} loading={topics.loading} error={topics.error} reload={topics.reload} courseName={course ? `${course.code.toUpperCase()}: ${course.name}` : ''} mode={draft.mode} topicIds={draft.topicIds}
        onToggleTopic={toggleTopic} onMode={setMode} onBack={() => go(0)} onNext={() => go(2)} />}
      {draft.step === 2 && <PathStep path={preview.data} loading={preview.loading} error={preview.error} retry={preview.reload} saving={saving} saveError={saveError} onBack={() => go(1)} onSave={() => void save()} />}
    </Shell>
  );
}
