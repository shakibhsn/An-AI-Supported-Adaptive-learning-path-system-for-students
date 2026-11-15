import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { DiagnosticResult, FollowUpResult, StudyPlan } from '@/types/api';

/**
 * Per-session learning state that links the diagnostic, gaps, study plan, onboarding and materials screens (the classic app kept the same
 * things in page memory):
 *  - the onboarding queue: courses whose diagnostic is still to be taken during first-time setup;
 *  - the last diagnostic result per course, so "Back to results" works;
 *  - the generated AI study plan per course (so moving between screens does not request a new plan each time) and the material titles
 *    that plan recommended (the "AI pick" badge on Learning Materials).
 * Queue and results survive a refresh (sessionStorage, this tab only, cleared at logout); nothing here is sent anywhere.
 */
const KEY = 'learnsight_session_v1';
interface Stored { queue: string[]; results: Record<string, DiagnosticResult>; followUps?: Record<string, FollowUpResult> }
function load(): Stored { try { const v = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (v && Array.isArray(v.queue) && v.results) return v; } catch { /* fresh */ } return { queue: [], results: {} }; }
function save(s: Stored) { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not persisted */ } }
export function clearLearningSession() {
  try {
    sessionStorage.removeItem(KEY);
    // unsent Topic Assessment answers of this session (TopicAssessmentPage drafts) go with it
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('learnsight_assess_')) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
}

interface Value {
  onboardingQueue: string[];
  startOnboarding: (courseCodes: string[]) => void;
  completeOnboardingCourse: (courseCode: string) => void;
  endOnboarding: () => void;
  results: Record<string, DiagnosticResult>;
  setResult: (courseCode: string, r: DiagnosticResult) => void;
  /** the last follow-up (verification) result per course, for the before / after screen */
  followUps: Record<string, FollowUpResult>;
  setFollowUp: (courseCode: string, r: FollowUpResult) => void;
  plans: Record<string, { plan: StudyPlan; fallback: boolean }>;
  setPlan: (courseCode: string, plan: StudyPlan, fallback: boolean) => void;
  recommendedTitles: (courseCode: string) => Set<string>;
}
const Ctx = createContext<Value | null>(null);

export function LearningSessionProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored>(load);
  const [plans, setPlans] = useState<Record<string, { plan: StudyPlan; fallback: boolean }>>({});
  const update = useCallback((fn: (s: Stored) => Stored) => setStored((s) => { const n = fn(s); save(n); return n; }), []);

  const value = useMemo<Value>(() => ({
    onboardingQueue: stored.queue,
    startOnboarding: (codes) => update((s) => ({ ...s, queue: codes.map((c) => c.toLowerCase()) })),
    completeOnboardingCourse: (code) => update((s) => ({ ...s, queue: s.queue.filter((c) => c !== code.toLowerCase()) })),
    endOnboarding: () => update((s) => ({ ...s, queue: [] })),
    results: stored.results,
    setResult: (code, r) => update((s) => ({ ...s, results: { ...s.results, [code.toLowerCase()]: r } })),
    followUps: stored.followUps ?? {},
    setFollowUp: (code, r) => update((s) => ({ ...s, followUps: { ...(s.followUps ?? {}), [code.toLowerCase()]: r } })),
    plans,
    setPlan: (code, plan, fallback) => setPlans((p) => ({ ...p, [code.toLowerCase()]: { plan, fallback } })),
    recommendedTitles: (code) => new Set((plans[code.toLowerCase()]?.plan.topicGuidance ?? []).flatMap((g) => g.recommendedMaterialTitles ?? []).filter(Boolean)),
  }), [stored, plans, update]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLearningSession(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLearningSession must be used inside <LearningSessionProvider>');
  return v;
}
