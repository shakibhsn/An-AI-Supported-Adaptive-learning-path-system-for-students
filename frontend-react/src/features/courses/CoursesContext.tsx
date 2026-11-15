import { createContext, useContext, type ReactNode } from 'react';
import { useApiData } from '@/hooks/useApiData';
import type { Course } from '@/types/api';
import { learnerApi } from '@/services/api/learnerApi';

interface Value { courses: Course[]; loading: boolean; error: string | null; reload: () => void }
const Ctx = createContext<Value | null>(null);

/** The real course list (GET /courses), loaded once for the signed-in student and shared by every screen. Nothing is hard-coded: new courses appear automatically. */
export function CoursesProvider({ children }: { children: ReactNode }) {
  const { data, loading, error, reload } = useApiData(() => learnerApi.getCourses<Course[]>(), []);
  return <Ctx.Provider value={{ courses: Array.isArray(data) ? data : [], loading, error, reload }}>{children}</Ctx.Provider>;
}

export function useCourses(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCourses must be used inside <CoursesProvider>');
  return v;
}
