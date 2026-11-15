import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCourses } from '@/features/courses';
import { useToast } from '@/components/feedback/ToastContext';
import { useAssistantTarget } from '@/features/ai-assistant';
import { useApiData } from '@/hooks/useApiData';
import { useLearningSession } from '@/features/learning-session';
import CourseTabs from '@/components/shared/CourseTabs';
import TopicCombobox from '@/features/materials/components/TopicCombobox';
import BooksList from '@/features/materials/components/BooksList';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import type { CourseMaterials, GapsResponse, Material } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';
import { materialsApi } from '@/features/materials/services/materialsApi';
import { GROUPS, LANGUAGES, LANGUAGE_NAME, isVideoType } from '@/features/materials/utils/materialTypes';
import { MaterialRow } from '@/features/materials/components/MaterialRow';
import { orderTopicsByPath } from '@/features/materials/utils/topicOrder';

export default function MaterialsPage() {
  const { courses, loading: coursesLoading, error: coursesError, reload: reloadCourses } = useCourses();
  const { setTarget } = useAssistantTarget();
  const { toast } = useToast();
  const { recommendedTitles } = useLearningSession();
  const [params, setParams] = useSearchParams();
  const [language, setLanguage] = useState('ALL');
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);

  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || courses[0] || null;
  // the topic cards follow the student's active learning path (the Classic order); loaded together with the materials, so the list never re-orders itself afterwards
  const mats = useApiData(async () => {
    if (!course) return null;
    const [m, path] = await Promise.all([materialsApi.list<CourseMaterials>(course.id), learnerApi.getLearningPath<{ items?: { topicId: string }[] }>(course.id).catch(() => null)]);
    return { ...m, topics: orderTopicsByPath(m.topics ?? [], path) };
  }, [course?.id]);
  useEffect(() => { setDone({}); setPlayingId(null); }, [course?.id]);
  useEffect(() => { setPlayingId(null); }, [language]);                     // re-rendering the list closes any open player (one player, one timer)

  const topics = useMemo(() => (mats.data?.topics ?? []), [mats.data]);
  const topicId = params.get('topic');
  const current = topics.find((t) => t.topicId === topicId) || null;
  const unavailable = !!topicId && !mats.loading && !mats.error && !current && topics.length > 0;      // a bookmarked topic that no longer exists

  // the assistant follows the course and topic being studied; with no topic chosen it uses the student's top weak topic (the classic app's default)
  const weak = useApiData(() => (course ? learnerApi.getGaps<GapsResponse>(course.id).catch(() => null) : Promise.resolve(null)), [course?.id]);
  const topWeak = weak.data?.ranked?.[0]?.topic ?? null;
  useEffect(() => { setTarget({ courseCode: course ? course.code.toLowerCase() : null, topic: current?.topicName ?? topWeak }); }, [course, current?.topicName, topWeak, setTarget]);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const lastScrolled = useRef<string | null>(null);
  useEffect(() => {
    if (current && lastScrolled.current !== current.topicId) { lastScrolled.current = current.topicId; cardRefs.current[current.topicId]?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }, [current]);

  // ?material=<id>: open the Materials page AT one material (highlighted, in view, focused); used by the adaptive recommendations
  const materialId = params.get('material');
  const handledMaterial = useRef<string | null>(null);
  const known = !!materialId && !!mats.data?.flat.some((m) => m.id === materialId);
  useEffect(() => {
    if (!materialId || mats.loading || mats.error || !mats.data || handledMaterial.current === materialId) return;
    if (!known) { handledMaterial.current = materialId; toast('That recommended material is no longer available, so all materials for this course are shown.'); return; }
    const m = mats.data.flat.find((x) => x.id === materialId)!;
    if (language !== 'ALL' && isVideoType(m) && m.language !== language) { setLanguage('ALL'); return; }      // a filter must never hide the recommended item
    handledMaterial.current = materialId;
    requestAnimationFrame(() => {
      const li = document.querySelector<HTMLElement>(`[data-mat-id="${CSS.escape(materialId)}"]`);
      li?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      li?.querySelector<HTMLElement>('a.mat-link')?.focus({ preventScroll: true });
    });
  }, [materialId, mats.loading, mats.error, mats.data, known, language, toast]);

  function selectCourse(code: string) { setParams({ course: code }, { replace: false }); lastScrolled.current = null; handledMaterial.current = null; }
  function selectTopic(id: string) { const next: Record<string, string> = { course: (course?.code || '').toLowerCase(), topic: id }; setParams(next, { replace: true }); }
  const aiPicks = course ? recommendedTitles(course.code) : new Set<string>();      // the AI study plan's picks (this session)
  const isDone = (m: Material) => (m.id in done ? done[m.id] : m.completed);

  return (
    <div className="space-y-6">
      <h1 className="sr-only">{course ? `${course.code.toUpperCase()} Learning Materials` : 'Learning Materials'}</h1>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-600">
          <Link to="/" className="hover:underline">Dashboard</Link><span aria-hidden="true">›</span>
          <span className="font-semibold text-slate-800">{course ? `${course.code.toUpperCase()} — Learning Materials` : 'Learning Materials'}</span>
        </nav>
        <CourseTabs courses={courses} activeId={course?.id} suffix=" Content" onSelect={(c) => selectCourse(c.code.toLowerCase())} />
      </div>

      {coursesLoading && <LoadingState label="Loading your courses…" />}
      {coursesError && <ErrorState message={`Could not load your courses: ${coursesError}`} onRetry={reloadCourses} />}
      {!coursesLoading && !coursesError && !course && <EmptyState>No courses are available for your account yet.</EmptyState>}

      {course && (
        <>
          {/* CURRENT TOPIC: which course and topic the student is studying; switching only moves within these learning materials */}
          <Card id="currentTopicBar" className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[1fr_1fr_minmax(16rem,1.2fr)] md:items-center md:p-5">
            <div className="min-w-0"><div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Current Course</div><div id="currentCourseName" className="mt-0.5 truncate text-sm font-bold text-slate-900 md:text-base">{course.code.toUpperCase()} — {course.name}</div></div>
            <div className="min-w-0"><div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Current Topic</div><div id="currentTopicName" aria-live="polite" className="mt-0.5 truncate text-sm font-extrabold text-brand-700 md:text-base">{current ? current.topicName : (topics.length ? 'Select a topic' : 'No topics yet')}</div></div>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor="currentTopicSearch" className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Switch topic</label>
              <TopicCombobox topics={topics.map((t) => ({ id: t.topicId, name: t.topicName }))} value={current?.topicId ?? null} onSelect={selectTopic} disabled={mats.loading || topics.length === 0} />
            </div>
          </Card>
          {unavailable && <ErrorState message="That topic is not available in this course. Choose one from the list." />}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">Video language</span>
            {LANGUAGES.map(([code, label]) => (
              <button key={code} type="button" aria-pressed={language === code} onClick={() => setLanguage(code)}
                className={cn('rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors', language === code ? 'border-brand-500 bg-brand-500 text-ink' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>{label}</button>
            ))}
          </div>

          {mats.loading && <LoadingState label="Loading learning materials…" />}
          {mats.error && <ErrorState message={`Could not load the learning materials: ${mats.error}`} onRetry={mats.reload} />}
          {!mats.loading && !mats.error && topics.length === 0 && <EmptyState>No learning materials for this course yet.</EmptyState>}

          <div className="space-y-5" id="materialsPanel">
            {topics.map((t) => {
              const isCurrent = current?.topicId === t.topicId;
              const visible = (m: Material) => language === 'ALL' || !isVideoType(m) || m.language === language;
              const shown = t.materials.filter(visible);
              return (
                <Card key={t.topicId} id={`mat-topic-${t.topicId}`} ref={(el) => { cardRefs.current[t.topicId] = el; }} aria-current={isCurrent ? 'true' : undefined}
                  className={cn('scroll-mt-28 space-y-4 p-5 md:p-6', isCurrent && 'ring-2 ring-brand-500')}>
                  <div className="flex items-center justify-between gap-3"><h2 className="text-base font-bold text-slate-900">{t.topicName}</h2><span className="text-[11px] text-slate-600">{shown.length} resource{shown.length === 1 ? '' : 's'}</span></div>
                  {shown.length === 0 && <p className="text-xs text-slate-600">No {language === 'ALL' ? '' : `${LANGUAGE_NAME[language]} `}resources for this topic yet.</p>}
                  {GROUPS.map((g) => {
                    const items = shown.filter((m) => g.types.includes(m.type) || (g.title === 'Other resources' && !GROUPS.slice(0, 3).some((x) => x.types.includes(m.type))));
                    if (items.length === 0) return null;
                    return (
                      <section key={g.title} aria-label={g.title}>
                        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-600">{g.title}</h3>
                        <ul className="space-y-2">{items.map((m) => (
                          <MaterialRow key={m.id} m={{ ...m, completed: isDone(m) }} courseId={course.id} highlighted={materialId === m.id && known} aiPick={aiPicks.has(m.title)}
                            playing={playingId === m.id} onPlay={setPlayingId} onToggle={(x, d) => setDone((s) => ({ ...s, [x.id]: d }))} />
                        ))}</ul>
                      </section>
                    );
                  })}
                  <section aria-label="Practice"><h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">Practice</h3>
                  <Link to={`/practice/${encodeURIComponent(t.topicId)}?course=${course.code.toLowerCase()}`} className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'h-auto max-w-full whitespace-normal py-2 text-left')}>Practice {t.topicName} (adapts to your level, instant feedback) →</Link></section>
                  <section aria-label="Recommended books"><h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">Recommended Books</h3><BooksList topicId={t.topicId} /></section>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
