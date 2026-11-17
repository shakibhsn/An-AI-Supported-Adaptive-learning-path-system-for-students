/**
 * HTTP endpoints of the final-test feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetchRaw, type RawOptions } from '@/services/api/client';

export const finalTestApi = {
  /** POST /exam-attempts/:attemptId/tab-warning - continue / submit after the first tab leave. */
  answerTabWarningRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/tab-warning`, { ...options, method: 'POST' }),
  /** GET /exam-attempts/:attemptId - the running attempt (questions, server time). */
  getAttemptRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}`, { ...options, method: 'GET' }),
  /** GET /exam-attempts/:attemptId/result - the graded result. */
  getResultRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/result`, { ...options, method: 'GET' }),
  /** GET /exam-attempts/:attemptId/review - answers and solutions (when review is allowed). */
  getReviewRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/review`, { ...options, method: 'GET' }),
  /** GET /topics/:topicId/exam/state - a topic's Final Test card state. */
  getStateRaw: <T = unknown>(topicId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/topics/${encodeURIComponent(String(topicId))}/exam/state`, { ...options, method: 'GET' }),
  /** POST /exam-attempts/:attemptId/visibility - tab hidden / visible event. */
  reportVisibilityRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/visibility`, { ...options, method: 'POST' }),
  /** PUT /exam-attempts/:attemptId/answer - autosave one answer (revisioned). */
  saveAnswerRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/answer`, { ...options, method: 'PUT' }),
  /** POST /topics/:topicId/exam/start - start (or resume) an attempt. */
  startRaw: <T = unknown>(topicId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/topics/${encodeURIComponent(String(topicId))}/exam/start`, { ...options, method: 'POST' }),
  /** POST /exam-attempts/:attemptId/regrade - "Re-check marking" for an attempt saved as pending_regrade (the AI could not mark some written answers). */
  regradeRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/regrade`, { ...options, method: 'POST' }),
  /** POST /exam-attempts/:attemptId/submit - submit the attempt. */
  submitRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/exam-attempts/${encodeURIComponent(String(attemptId))}/submit`, { ...options, method: 'POST' }),
};
