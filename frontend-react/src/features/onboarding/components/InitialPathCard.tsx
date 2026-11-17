import { Link } from 'react-router-dom';
import { useApiData } from '@/hooks/useApiData';
import { Card } from '@/components/ui/card';
import { ApiError } from '@/services/api/client';
import { learnerApi } from '@/services/api/learnerApi';
import { onboardingApi } from '@/services/api/onboardingApi';
import PathList from './PathList';

interface SavedPath { items: { sequenceOrder: number; isRevision: boolean; estimatedMinutes: number; topic: { id: string; name: string } }[] }

/**
 * The student's saved INITIAL learning path for a course (from onboarding), with the topics they said were difficult. It is shown where a student without a
 * diagnostic would otherwise see an empty page. It never shows a mastery score: these topics are self-reported, not assessed. Renders nothing when the
 * student did not set up a path for this course (or the server has no onboarding yet).
 */
export default function InitialPathCard({ courseId, courseCode }: { courseId: string; courseCode: string }) {
  const saved = useApiData(async () => {
    const state = await onboardingApi.getState().catch(() => null);
    const sel = state?.available ? state.selections[courseId] : undefined;
    if (!sel) return null;
    try { const p = await learnerApi.getLearningPath<SavedPath>(courseId); return { sel, path: p }; }
    catch (e) { if (e instanceof ApiError && e.status === 404) return { sel, path: null }; throw e; }
  }, [courseId]);
  const d = saved.data;
  if (!d) return null;
  const chosen = new Set(d.sel.topicIds);
  const items = (d.path?.items ?? []).map((i) => ({
    topicId: i.topic.id, name: i.topic.name, sequenceOrder: i.sequenceOrder, isRevision: i.isRevision, estimatedMinutes: i.estimatedMinutes,
    reason: d.sel.mode === 'specific' ? (chosen.has(i.topic.id) ? 'self_reported' : 'prerequisite') : d.sel.mode === 'whole_course' ? 'course_structure' : 'foundation',
  }));
  return (
    <Card className="border-brand-100 bg-brand-50/40 p-5" id="initialPathCard" data-testid="initial-path">
      <div className="text-[11px] font-bold uppercase tracking-wider text-brand-800">Your initial learning path · based on your own selections</div>
      <p className="mt-1 text-xs text-slate-700">{courseCode.toUpperCase()} topics you reported as difficult are not test results. As you study and complete assessments, your recommendations are based on your real performance.</p>
      {d.sel.mode === 'specific' && d.sel.topicIds.length > 0 && <p className="mt-2 text-xs text-slate-700"><strong>Self-Reported Weak Topics:</strong> {items.filter((i) => chosen.has(i.topicId)).map((i) => i.name).join(', ') || `${d.sel.topicIds.length} selected`}</p>}
      <div className="mt-3">{items.length ? <PathList path={{ items, recommendedStartTopicId: items[0]?.topicId ?? null }} /> : <p className="text-sm text-slate-600">Your path is being updated from your latest results.</p>}</div>
      <Link to={`/onboarding?course=${courseCode.toLowerCase()}`} className="mt-3 inline-block text-xs font-bold text-brand-700 hover:underline" id="initialPathChange">Change my selections</Link>
    </Card>
  );
}
