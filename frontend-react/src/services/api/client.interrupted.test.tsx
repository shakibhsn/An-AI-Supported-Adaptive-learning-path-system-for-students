/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, apiFetchRaw } from '@/services/api/client';
import { CurrentLearningTarget } from '@/features/adaptive-learning';

/**
 * Root cause of the intermittent Firefox page errors ("r.forEach is not a function", "data.focuses is undefined"): when a response's headers arrive but its
 * BODY read is interrupted (a reload or navigation cancels the request mid-body), the client used to turn the failed read into `{}` and hand it to the
 * caller as the real payload, so components dereferenced fields that were not there. An interrupted body must be a failed request, not an empty object.
 */
const interruptedBody = () => new Response(new ReadableStream({ start(c) { c.error(new TypeError('network error')); } }), { status: 200, headers: { 'content-type': 'application/json' } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => { localStorage.setItem('adaptive_learning_path_token', 't'); });
afterEach(() => { vi.restoreAllMocks(); });

describe('API client: an interrupted response body (regression for the Firefox page errors)', () => {
  it('apiFetch: an interrupted 200 body is a FAILED request (not {}), reported with status 0', async () => {
    (globalThis as any).fetch = vi.fn(async () => interruptedBody());
    const e: any = await apiFetch('/profile/focus').then(() => null, (x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(0);
  });
  it('apiFetchRaw: an interrupted 200 body throws (a caller can tell "no answer" from an answer)', async () => {
    (globalThis as any).fetch = vi.fn(async () => interruptedBody());
    await expect(apiFetchRaw('/x')).rejects.toBeInstanceOf(Error);
  });
  it('unchanged: a normal body, an empty body, a non-JSON body and an HTTP error behave exactly as before', async () => {
    (globalThis as any).fetch = vi.fn(async () => json({ focuses: [] }));
    expect(await apiFetch('/a')).toEqual({ focuses: [] });
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 200 }));
    expect(await apiFetch('/b')).toEqual({});
    (globalThis as any).fetch = vi.fn(async () => new Response('<html>not json</html>', { status: 200 }));
    expect(await apiFetch('/c')).toEqual({});
    (globalThis as any).fetch = vi.fn(async () => json({ error: 'Nope' }, 404));
    const e: any = await apiFetch('/d').then(() => null, (x) => x);
    expect(e.status).toBe(404); expect(e.message).toBe('Nope');
    (globalThis as any).fetch = vi.fn(async () => json({ error: 'Nope' }, 400));
    expect(await apiFetchRaw('/e')).toEqual({ ok: false, status: 400, data: { error: 'Nope' } });
  });
  it('an interrupted body on an HTTP error keeps the old behaviour (ApiError with the real status)', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response(new ReadableStream({ start(c) { c.error(new TypeError('x')); } }), { status: 500 }));
    const e: any = await apiFetch('/f').then(() => null, (x) => x);
    expect(e).toBeInstanceOf(ApiError); expect(e.status).toBe(500); expect(e.message).toBe('Request failed (500)');
  });
  it('the dashboard "Current Learning Target" shows an error state instead of crashing when the focus response is interrupted', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    (globalThis as any).fetch = vi.fn(async () => interruptedBody());
    const errors: unknown[] = []; const onErr = (e: ErrorEvent) => { errors.push(e.error ?? e.message); e.preventDefault(); };
    window.addEventListener('error', onErr);
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host, { onUncaughtError: (e) => { errors.push(e); } });
    root.render(createElement(MemoryRouter, null, createElement(CurrentLearningTarget)));
    await new Promise((r) => setTimeout(r, 400));
    expect(errors.map((x) => String(x))).toEqual([]);
    expect(host.textContent || '').toMatch(/could not load|try again|error/i);
    root.unmount(); host.remove(); window.removeEventListener('error', onErr);
  });
});
