/**
 * HTTP endpoints of the practice feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';

export const practiceApi = {
  /** GET /courses/:courseId/follow-up - follow-up verification questions. */
  getFollowUp: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/follow-up`, { ...options, method: 'GET' }),
  /** GET /topics/:topicId/practice/next?count=:count - next adaptive practice questions. */
  next: <T = unknown>(topicId: string, count: number | string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/topics/${encodeURIComponent(String(topicId))}/practice/next?count=${encodeURIComponent(String(count))}`, { ...options, method: 'GET' }),
  /** POST /practice/submit - record practice answers. */
  submit: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/practice/submit`, { ...options, method: 'POST' }),
  /** POST /follow-up/submit - submit the follow-up. */
  submitFollowUp: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/follow-up/submit`, { ...options, method: 'POST' }),
};
