/**
 * Learner data read by several features (courses, topics, gaps, progress, profile, learning path). Shared, so it lives outside the features.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';

export const learnerApi = {
  /** POST /learning-path/generate - build or refresh the learning path. */
  generateLearningPath: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/learning-path/generate`, { ...options, method: 'POST' }),
  /** GET /profile/activity?limit=:limit - recent learning activity. */
  getActivity: <T = unknown>(limit: number | string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/profile/activity?limit=${encodeURIComponent(String(limit))}`, { ...options, method: 'GET' }),
  /** GET /profile/assessment-improvement - first vs latest assessment per topic. */
  getAssessmentImprovement: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/profile/assessment-improvement`, { ...options, method: 'GET' }),
  /** GET /profile/insights?courseId=:courseId - data-only insights for one course. */
  getCourseInsights: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/profile/insights?courseId=${encodeURIComponent(String(courseId))}`, { ...options, method: 'GET' }),
  /** GET /progress/:courseId - detailed progress of one course. */
  getCourseProgress: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/progress/${encodeURIComponent(String(courseId))}`, { ...options, method: 'GET' }),
  /** GET /courses - every course in the catalogue. */
  getCourses: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses`, { ...options, method: 'GET' }),
  /** GET /profile/focus - current learning target per course. */
  getFocus: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/profile/focus`, { ...options, method: 'GET' }),
  /** GET /courses/:courseId/gaps - the student's ranked learning gaps for a course. */
  getGaps: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/gaps`, { ...options, method: 'GET' }),
  /** GET /profile/insights - data-only insights across courses. */
  getInsights: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/profile/insights`, { ...options, method: 'GET' }),
  /** GET /learning-path/:courseId - the current learning path of a course. */
  getLearningPath: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/learning-path/${encodeURIComponent(String(courseId))}`, { ...options, method: 'GET' }),
  /** GET /learning-profile?courseId=:courseId - strong / developing topics and time. */
  getLearningProfile: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/learning-profile?courseId=${encodeURIComponent(String(courseId))}`, { ...options, method: 'GET' }),
  /** GET /courses/:courseId/mastery-map - per-topic mastery of a course. */
  getMasteryMap: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/mastery-map`, { ...options, method: 'GET' }),
  /** GET /courses/:courseId/path-history - how the learning path changed. */
  getPathHistory: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/path-history`, { ...options, method: 'GET' }),
  /** GET /progress - progress of every course. */
  getProgress: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/progress`, { ...options, method: 'GET' }),
  /** GET /profile/summary - learning summary numbers. */
  getSummary: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/profile/summary`, { ...options, method: 'GET' }),
  /** GET /courses/:courseId/topics - a course's topics. */
  getTopics: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/topics`, { ...options, method: 'GET' }),
};
