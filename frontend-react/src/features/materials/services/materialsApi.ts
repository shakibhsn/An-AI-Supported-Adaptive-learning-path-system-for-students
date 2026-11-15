/**
 * HTTP endpoints of the materials feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';

export const materialsApi = {
  /** POST (done) / DELETE (not done) /materials/:materialId/complete - mark a material complete or not. */
  setCompleted: <T = unknown>(materialId: string, done: boolean) => apiFetch<T>(`/materials/${encodeURIComponent(String(materialId))}/complete`, { method: done ? 'POST' : 'DELETE' }),
  /** GET /topics/:topicId/books - recommended books (Open Library, via the server). */
  books: <T = unknown>(topicId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/topics/${encodeURIComponent(String(topicId))}/books`, { ...options, method: 'GET' }),
  /** GET /courses/:courseId/materials - a course's materials grouped by topic. */
  list: <T = unknown>(courseId: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/courses/${encodeURIComponent(String(courseId))}/materials`, { ...options, method: 'GET' }),
};
