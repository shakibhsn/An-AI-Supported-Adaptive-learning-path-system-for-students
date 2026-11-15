/**
 * HTTP endpoints of the auth feature.
 * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are
 * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.
 */
import { apiFetch, type ApiOptions } from '@/services/api/client';

export const authApi = {
  /** POST /auth/change-password - change the password. */
  changePassword: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/auth/change-password`, { ...options, method: 'POST' }),
  /** POST /auth/login - sign in. */
  login: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/auth/login`, { ...options, method: 'POST' }),
  /** POST /auth/logout - sign out (server-side token revocation). */
  logout: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/auth/logout`, { ...options, method: 'POST' }),
  /** GET /auth/me - the signed-in account. */
  me: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/auth/me`, { ...options, method: 'GET' }),
  /** POST /auth/register - create a student account. */
  register: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/auth/register`, { ...options, method: 'POST' }),
  /** POST /auth/profile - update the account name / student id. */
  updateProfile: <T = unknown>(options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(`/auth/profile`, { ...options, method: 'POST' }),
};
