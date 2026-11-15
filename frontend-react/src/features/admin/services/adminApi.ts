/* eslint-disable @typescript-eslint/no-explicit-any */
import { API_BASE, apiFetchRaw, getToken } from '@/services/api/client';

/**
 * HTTP adapter of the Developer / Admin console. Every call goes to the existing /api/dev/* (or student-shaped) endpoints, which check the DEVELOPER /
 * ADMIN role in the database on EVERY request; nothing shown or hidden in the console grants anything. A network failure becomes status 0 (never a
 * thrown error), so each section can show "the connection failed" next to the action that failed.
 */
export type R<T = any> = { ok: boolean; status: number; data: T };
export async function dev<T = any>(path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown } = {}): Promise<R<T>> {
  try { return await apiFetchRaw<T>('/dev' + path, opts); } catch (e) { return { ok: false, status: 0, data: { error: e instanceof Error ? e.message : 'The connection failed.' } as any }; }
}
export async function api<T = any>(path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown } = {}): Promise<R<T>> {
  try { return await apiFetchRaw<T>(path, opts); } catch (e) { return { ok: false, status: 0, data: { error: e instanceof Error ? e.message : 'The connection failed.' } as any }; }
}
/** PATCH / DELETE are not in the shared client; the console needs PATCH for editing a draft in place. */
export async function devPatch<T = any>(path: string, body: unknown): Promise<R<T>> {
  try {
    const res = await fetch(`${API_BASE}/dev${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify(body) });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  } catch (e) { return { ok: false, status: 0, data: { error: e instanceof Error ? e.message : 'The connection failed.' } as any }; }
}
export const errOf = (r: R | null | undefined) => (r && r.data && (r.data as any).error) || `Request failed (${r ? r.status : '?'})`;
