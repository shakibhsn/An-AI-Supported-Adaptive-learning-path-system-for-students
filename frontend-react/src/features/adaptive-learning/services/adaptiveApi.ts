/**
 * HTTP endpoints of the adaptive-learning feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetchRaw, type RawOptions } from '@/services/api/client';

export const adaptiveApi = {
  /** POST /ai/advisor - adaptive recommendations for a course. */
  advisorRaw: <T = unknown>(options: Omit<RawOptions, 'method'> = {}) => apiFetchRaw<T>(`/ai/advisor`, { ...options, method: 'POST' }),
};
