/**
 * HTTP endpoints of student onboarding. Shared (outside the features) because both the onboarding wizard and the course list read the saved enrollment.
 * The ONLY place these URLs and methods are written. The student id is never sent: the server takes it from the signed-in session.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';
import type { OnboardingMode, OnboardingPath, OnboardingState } from '@/types/api';

export interface SelectionBody { courseId: string; mode: OnboardingMode; topicIds: string[] }

export const onboardingApi = {
  /** GET /onboarding/state - this student's onboarding state (available, completed, enrolled courses, saved selections). */
  getState: (options: Omit<ApiOptions, 'method'> = {}) => apiFetch<OnboardingState>(`/onboarding/state`, { ...options, method: 'GET' }),
  /** POST /onboarding/path-preview - builds the initial path; writes nothing. */
  previewPath: (body: SelectionBody, options: Omit<ApiOptions, 'method' | 'body'> = {}) => apiFetch<OnboardingPath>(`/onboarding/path-preview`, { ...options, method: 'POST', body }),
  /** POST /onboarding/complete - saves the selection, enrolls, stores the initial path, marks onboarding complete (safe to repeat). */
  complete: (body: SelectionBody, options: Omit<ApiOptions, 'method' | 'body'> = {}) => apiFetch<{ path: OnboardingPath; pathId: string | null; state: OnboardingState }>(`/onboarding/complete`, { ...options, method: 'POST', body }),
};
