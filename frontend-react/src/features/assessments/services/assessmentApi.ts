/**
 * HTTP endpoints of the assessments feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, apiFetchRaw, type ApiOptions, type RawOptions } from '@/services/api/client';

export const assessmentApi = {
  /** GET /assessment-attempts/:attemptId/review - review of a submitted level. */
  getReviewRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/assessment-attempts/${encodeURIComponent(String(attemptId))}/review`, { ...options, method: 'GET' }),
  /** GET /topics/:topicId/assessment/state - Easy / Medium / Hard state of a topic. */
  getState: <T = unknown>(topicId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/topics/${encodeURIComponent(String(topicId))}/assessment/state`, { ...options, method: 'GET' }),
  /** POST /topics/:topicId/assessment/start - start a level. */
  start: <T = unknown>(topicId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/topics/${encodeURIComponent(String(topicId))}/assessment/start`, { ...options, method: 'POST' }),
  /** POST /assessment-attempts/:attemptId/regrade - mark the provisional written answers again (only for a provisional attempt). */
  regrade: <T = unknown>(attemptId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/assessment-attempts/${encodeURIComponent(String(attemptId))}/regrade`, { ...options, method: 'POST' }),
  /** POST /assessment-attempts/:attemptId/submit - submit a level. */
  submit: <T = unknown>(attemptId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/assessment-attempts/${encodeURIComponent(String(attemptId))}/submit`, { ...options, method: 'POST' }),
};
