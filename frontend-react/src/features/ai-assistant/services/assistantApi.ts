/**
 * HTTP endpoints of the ai-assistant feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';

export const assistantApi = {
  /** POST /ai/chat - one tutor chat message (Groq, server-side). */
  chat: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/ai/chat`, { ...options, method: 'POST' }),
};
