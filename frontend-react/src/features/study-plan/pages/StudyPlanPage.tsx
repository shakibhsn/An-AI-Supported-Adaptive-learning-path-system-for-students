import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/services/api/client';
import { useCourses } from '@/features/courses';
import { useLearningSession } from '@/features/learning-session';
import CourseTabs from '@/components/shared/CourseTabs';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state';
import type { Course, GapsFull, PersonalizeResponse } from '@/types/api';
import { studyPlanApi } from '@/features/study-plan/services/studyPlanApi';
import { learnerApi } from '@/services/api/learnerApi';

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'noGaps' } | { kind: 'noDiagnostic' } | { kind: 'error' } | { kind: 'ready' };

/**
 * AI Personalized Study Plan. The authoritative path comes from the deterministic engine (generated first, so the AI personalizes around the
 * real order); the AI then writes the plan. A fallback plan is labelled as such. A generated plan is kept for this session, so moving between
 * screens does not request a new one; "Regenerate" asks again.
 */
export default function StudyPlanPage() {
  const { courses, loading, error, reload } = useCourses();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { plans, setPlan } = useLearningSession();
  const course = courses.find((c) => c.code.toLowerCase() === (params.get('course') || '').toLowerCase()) || courses[0] || null;
  const cached = course ? plans[course.code.toLowerCase()] : undefined;
  const [state, setState] = useState<State>({ kind: 'idle' });
  const inFlight = useRef<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);   // leaving the page cancels a request that is still waiting for the AI

  const generate = useCallback(async (c: Course) => {
    if (inFlight.current === c.id) return;                     // one request at a time per course (no double paid calls)
    inFlight.current = c.id;
    const ctl = new AbortController(); abortRef.current = ctl;
    setState({ kind: 'loading' });
    try {
      let gaps: GapsFull;
      try { gaps = await learnerApi.getGaps<GapsFull>(c.id); }
      catch (e) { if (e instanceof ApiError && e.status === 400) { setState({ kind: 'noDiagnostic' }); return; } throw e; }
      if (gaps.ranked.length === 0) { setState({ kind: 'noGaps' }); return; }
      let pathTopics = gaps.ranked.map((t) => t.topic);
      try {
        const path = await learnerApi.generateLearningPath<{ items?: { topic: { name: string } }[] }>({ body: { courseId: c.id } });
        if (path.items && path.items.length) pathTopics = path.items.map((i) => i.topic.name);
      } catch { /* fall back to the ranked weak topics */ }
      if (ctl.signal.aborted) return;
      const r = await studyPlanApi.personalize<PersonalizeResponse>({ signal: ctl.signal, body: { courseId: c.id, weakTopics: gaps.ranked.map((t) => ({ name: t.topic, mastery: t.score })), learningPath: pathTopics, studyTimeMinutes: 60, learningPreference: 'Video + Practice', goal: `Understand ${c.code.toUpperCase()} fundamentals` } });
      setPlan(c.code, r.data, r.source === 'fallback');
      setState({ kind: 'ready' });
    } catch { if (!ctl.signal.aborted) setState({ kind: 'error' }); }
    finally { inFlight.current = null; }
  }, [setPlan]);

  // Opening the page NEVER asks the AI for a plan (it costs provider capacity): a plan generated earlier in this session is shown again, otherwise the
  // student presses "Generate my study plan".
  useEffect(() => { abortRef.current?.abort(); inFlight.current = null; if (cached) setState({ kind: 'ready' }); else setState({ kind: 'idle' }); }, [course?.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={`Could not load your courses: ${error}`} onRetry={reload} />;
  if (!course) return <EmptyState>No courses are available for your account yet.</EmptyState>;
  const upper = course.code.toUpperCase(); const lower = course.code.toLowerCase();
  const plan = state.kind === 'ready' ? cached?.plan : undefined;
  const minutes = (plan?.todaysPlan ?? []).reduce((n, s) => n + (s.minutes || 0), 0) || 60;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-600"><Link to={`/gaps?course=${lower}`} className="hover:underline">Learning Gaps</Link><span aria-hidden="true">›</span><span className="font-semibold text-slate-800">{upper} AI Personalized Study Plan</span></nav>
        <CourseTabs courses={courses} activeId={course.id} suffix=" Plan (60m)" label="Study plan course" onSelect={(c) => navigate(`/study-plan?course=${c.code.toLowerCase()}`)} />
      </div>
      <Card className="border-brand-100 bg-brand-50/50 p-6 md:p-8" id="planContent" aria-busy={state.kind === 'loading'}>
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-sm font-extrabold text-ink shadow-md" aria-hidden="true">AI</div>
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">LearnSight Adaptive Learning Engine • {upper} Track</span>
            <h1 className="text-2xl font-bold text-slate-900">Your AI-Generated Study Plan: {upper}</h1>
          </div>
        </div>
        <div aria-live="polite">
          {state.kind === 'idle' && <div className="space-y-3" id="planIdle"><p className="text-sm text-slate-700">Your plan is built from your learning path and your weakest topics. It is generated only when you ask for it.</p><Button size="sm" id="planGenerate" onClick={() => void generate(course)}>Generate my study plan</Button></div>}
          {state.kind === 'loading' && <LoadingState label="Generating your personalized plan..." />}
          {state.kind === 'noDiagnostic' && <div className="space-y-3"><p className="text-sm text-slate-700">No diagnostic results found for {upper}. Take the diagnostic quiz first.</p><Link to={`/diagnostic/${lower}`} className={buttonVariants({ size: 'sm' })}>Take the {upper} diagnostic →</Link></div>}
          {state.kind === 'noGaps' && <p className="text-sm text-slate-700">No weak topics identified for this course yet - take the diagnostic quiz first.</p>}
          {state.kind === 'error' && <ErrorState message="We couldn't generate your plan. Please try again." onRetry={() => void generate(course)} />}
          {plan && (
            <>
              <p className="mb-6 text-sm leading-relaxed text-slate-700" id="planSummary">{plan.summary}</p>
              <div className="mb-6 space-y-4" id="planSteps">
                {(plan.todaysPlan ?? []).map((s, i) => (
                  <div key={`s-${i}`} className="flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50 text-xs font-bold text-brand-700"><span>{s.minutes ?? '-'}</span><span className="text-[10px] font-normal">MIN</span></div>
                    <div className="min-w-0 flex-1"><span className="text-[10px] font-bold uppercase tracking-wider text-brand-700">Step {i + 1}</span><h2 className="text-sm font-bold text-slate-900">{s.activity}</h2></div>
                  </div>
                ))}
                {(plan.topicGuidance ?? []).map((g, i) => {
                  const recs = (g.recommendedMaterialTitles ?? []).filter(Boolean);
                  return (
                    <div key={`g-${i}`} className="rounded-xl border border-brand-100 bg-white p-4">
                      <h2 className="text-sm font-bold text-slate-900">{g.topic}</h2>
                      <p className="mt-1 text-xs text-slate-600"><strong>Why it matters:</strong> {g.whyItMatters}</p>
                      <p className="mt-1 text-xs text-slate-600"><strong>How to approach it:</strong> {g.howToApproach}</p>
                      {recs.length > 0 && <p className="mt-1.5 text-xs text-brand-700"><strong>Recommended materials:</strong> {recs.join(' · ')}</p>}
                    </div>
                  );
                })}
                {plan.encouragement && <p className="pt-2 text-xs italic text-slate-600">{plan.encouragement}</p>}
              </div>
              {cached?.fallback && <p role="note" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" id="planFallbackNotice">AI personalization is temporarily unavailable - showing a fallback plan based on your learning path order.</p>}
            </>
          )}
        </div>
        <div className="flex flex-col items-stretch justify-between gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
          <span className="text-xs text-slate-600">Plan Duration: <strong id="planDuration">{minutes} Minutes Total</strong></span>
          <div className="flex flex-col gap-2 sm:flex-row">
            {plan && <Button variant="secondary" size="sm" onClick={() => void generate(course)}>Regenerate plan</Button>}
            <Link to={`/materials?course=${lower}`} className={buttonVariants({ size: 'lg' })}>Start {upper} Plan Now →</Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
