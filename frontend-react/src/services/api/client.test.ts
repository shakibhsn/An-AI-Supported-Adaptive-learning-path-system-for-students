import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, TOKEN_KEY, apiFetch, apiFetchRaw } from './client';

/** A fetch that never answers on its own and rejects like a browser does when its AbortSignal fires. */
function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_res, rej) => {
    init?.signal?.addEventListener('abort', () => rej(new DOMException('The operation was aborted.', 'AbortError')));
  }));
}

describe('apiFetch timeouts', () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.setItem(TOKEN_KEY, 't'); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

  it('gives up after 45 s with a plain message (status 0, not a session event)', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const unauth = vi.fn(); window.addEventListener('learnsight:unauthorized', unauth);
    const p = apiFetch('/courses'); const assertion = expect(p).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/took too long/) });
    await vi.advanceTimersByTimeAsync(44_000); expect(unauth).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000); await assertion;
    expect(unauth).not.toHaveBeenCalled(); window.removeEventListener('learnsight:unauthorized', unauth);
  });
  it('allows the AI endpoints 90 s', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const p = apiFetch('/ai/chat', { method: 'POST', body: {} }); let settled = false; p.catch(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(60_000); expect(settled).toBe(false);
    const assertion = expect(p).rejects.toBeInstanceOf(ApiError); await vi.advanceTimersByTimeAsync(31_000); await assertion;
  });
  it('apiFetchRaw times out too', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const assertion = expect(apiFetchRaw('/courses')).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(46_000); await assertion;
  });
  it('a caller\'s own cancellation is still an AbortError, not a timeout message', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const ctl = new AbortController(); const p = apiFetch('/courses', { signal: ctl.signal });
    const assertion = expect(p).rejects.toMatchObject({ name: 'AbortError' }); ctl.abort(); await assertion;
  });
  it('a normal answer is returned and no timer is left running', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 })));
    const before = vi.getTimerCount();
    await expect(apiFetch('/courses')).resolves.toEqual({ ok: 1 });
    expect(vi.getTimerCount()).toBe(before);   // the request's own timeout timer was cleared
  });
  it('a 401 answer still ends the session (event), as before', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })));
    const unauth = vi.fn(); window.addEventListener('learnsight:unauthorized', unauth);
    await expect(apiFetch('/courses')).rejects.toMatchObject({ status: 401 });
    expect(unauth).toHaveBeenCalledTimes(1); window.removeEventListener('learnsight:unauthorized', unauth);
  });
  it('a keepalive request (page unload) has no timer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const before = vi.getTimerCount();
    await apiFetch('/activity/x/end', { method: 'POST', keepalive: true });
    expect(vi.getTimerCount()).toBe(before);
  });
});
