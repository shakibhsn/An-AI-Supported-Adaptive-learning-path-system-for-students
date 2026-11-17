import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/features/auth';
import { useCourses } from '@/features/courses/CoursesContext';
import { useApiData } from '@/hooks/useApiData';
import type { Course, CourseProgress, GapsResponse } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';
import { onboardingApi } from '@/services/api/onboardingApi';

export interface CoursesWithProgress {
  /** every course in the catalogue (course tabs and deep links use this) */
  courses: Course[];
  /** the student's own courses: any course they have started plus any they added; a new account starts with none (it is never enrolled in everything) */
  mine: Course[];
  /** catalogue courses the student has not started or added */
  available: Course[];
  addCourse: (courseId: string) => void;
  progById: Record<string, CourseProgress>;
  /** weak-topic names per course id; null = no diagnostic data for that course yet */
  gapsById: Record<string, string[] | null>;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

const keyFor = (uid?: string) => `learnsight_my_courses_${uid ?? 'anon'}`;
export function readAddedCourses(uid?: string): string[] { try { const v = JSON.parse(localStorage.getItem(keyFor(uid)) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } }
export function addCoursesFor(uid: string | undefined, ids: string[]): void { try { const n = Array.from(new Set([...readAddedCourses(uid), ...ids])); localStorage.setItem(keyFor(uid), JSON.stringify(n)); window.dispatchEvent(new Event('learnsight:my-courses')); } catch { /* not kept */ } }
const started = (p?: CourseProgress) => !!p && (p.topicsAssessed > 0 || p.diagnosticAttempts > 0 || p.practiceAttempts > 0 || p.followUpAttempts > 0 || p.materialsCompleted > 0 || p.topicsCompleted > 0);

/** The ONE loader behind the dashboard preview and the My Courses page (as in the classic app): courses, per-course progress, and weak topics for courses that have diagnostic data. */
export function useCoursesWithProgress(): CoursesWithProgress {
  const { courses, loading: cLoading, error: cError, reload: cReload } = useCourses();
  const { user } = useAuth();
  const [added, setAdded] = useState<string[]>(() => readAddedCourses(user?.id));
  useEffect(() => { setAdded(readAddedCourses(user?.id)); const h = () => setAdded(readAddedCourses(user?.id)); window.addEventListener('learnsight:my-courses', h); return () => window.removeEventListener('learnsight:my-courses', h); }, [user?.id]);
  const addCourse = useCallback((id: string) => addCoursesFor(user?.id, [id]), [user?.id]);
  const progress = useApiData(() => learnerApi.getProgress<CourseProgress[]>(), []);
  // courses the student enrolled in during onboarding are saved on the server (a failure here must never break the course list: it just adds nothing)
  const enrolled = useApiData(() => onboardingApi.getState().then((s) => s.enrolledCourseIds).catch(() => [] as string[]), []);
  const [gapsById, setGaps] = useState<Record<string, string[] | null>>({});
  const progById = Object.fromEntries((Array.isArray(progress.data) ? progress.data : []).map((p) => [p.courseId, p]));
  const assessedKey = (Array.isArray(progress.data) ? progress.data : []).filter((p) => p.topicsAssessed > 0).map((p) => p.courseId).join(',');

  useEffect(() => {                                   // only courses that actually have diagnostic data (avoids a guaranteed 400 from /gaps otherwise)
    let cancelled = false;
    const ids = assessedKey ? assessedKey.split(',') : [];
    Promise.all(ids.map(async (id) => {
      try { const g = await learnerApi.getGaps<GapsResponse>(id); return [id, (g.ranked || []).map((t) => t.topic)] as const; } catch { return [id, null] as const; }
    })).then((rows) => { if (!cancelled) setGaps(Object.fromEntries(rows)); });
    return () => { cancelled = true; };
  }, [assessedKey]);

  const { mine, available } = useMemo(() => { const m: Course[] = []; const a: Course[] = []; courses.forEach((c) => (started(progById[c.id]) || added.includes(c.id) || (enrolled.data ?? []).includes(c.id) ? m : a).push(c)); return { mine: m, available: a }; }, [courses, progById, added, enrolled.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { courses, mine, available, addCourse, progById, gapsById, loading: cLoading || progress.loading, error: cError || progress.error, reload: () => { cReload(); progress.reload(); } };
}
