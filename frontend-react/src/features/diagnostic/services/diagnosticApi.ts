/**
 * HTTP endpoints of the diagnostic feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';

export const diagnosticApi = {
  /** GET /courses/:courseId/diagnostic - a course's diagnostic. */
  getQuestions: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/diagnostic`, { ...options, method: 'GET' }),
  /** POST /diagnostic/submit - submit the diagnostic. */
  submit: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/diagnostic/submit`, { ...options, method: 'POST' }),
};
