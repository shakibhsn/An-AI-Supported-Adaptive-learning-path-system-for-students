/**
 * HTTP endpoints of the testing feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetchRaw, type RawOptions } from '@/services/api/client';

export const testingApi = {
  /** GET /testing-assessment-attempts/:attemptId/result - result of a testing level. */
  getAssessmentResultRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/testing-assessment-attempts/${encodeURIComponent(String(attemptId))}/result`, { ...options, method: 'GET' }),
  /** GET /testing-sessions - Developer-granted testing sessions of the student. */
  sessionsRaw: <T = unknown>(options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/testing-sessions`, { ...options, method: 'GET' }),
  /** POST /testing-assessments/:overrideId/start - start a testing level. */
  startAssessmentRaw: <T = unknown>(overrideId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/testing-assessments/${encodeURIComponent(String(overrideId))}/start`, { ...options, method: 'POST' }),
  /** POST /testing-final-tests/:overrideId/start - start a testing Final Test. */
  startFinalTestRaw: <T = unknown>(overrideId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/testing-final-tests/${encodeURIComponent(String(overrideId))}/start`, { ...options, method: 'POST' }),
  /** POST /testing-assessment-attempts/:attemptId/submit - submit a testing level. */
  submitAssessmentRaw: <T = unknown>(attemptId: string, options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/testing-assessment-attempts/${encodeURIComponent(String(attemptId))}/submit`, { ...options, method: 'POST' }),
};
