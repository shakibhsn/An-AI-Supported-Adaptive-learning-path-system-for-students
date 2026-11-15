import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/services/api/client';
import { ActivityTracker, installStudyGuard, type TrackerDeps } from '@/services/studyguard/activityTracker';

function make() {
  const calls: { path: string; body?: any }[] = [];
  let t = 1000; let hidden = false; let nextId = 1;
  const deps: TrackerDeps = {
    call: async (path, o) => { calls.push({ path, body: o?.body }); return (path === '/activity/start' ? { id: `a${nextId++}` } : {}) as any; },
    hasToken: () => true, now: () => t, isHidden: () => hidden, heartbeatMs: 20000,
  };
  const tracker = new ActivityTracker(deps);
  return { tracker, calls, advance: (s: number) => { t += s; }, setHidden: (h: boolean) => { hidden = h; tracker.setTabHidden(h); } };
}
const ctx = { courseId: 'c1', topicId: 't1' };

describe('StudyGuard ActivityTracker (the Phase 1 rules)', () => {
  it('records only ACTIVE seconds: the clock pauses while the tab is hidden', async () => {
    const { tracker, calls, advance, setHidden } = make();
    await tracker.start('MATERIAL_VIEW', ctx);
    advance(30); setHidden(true); advance(100); setHidden(false); advance(20);
    await tracker.end();
    const end = calls.find((c) => c.path === '/activity/a1/end');
    expect(end?.body.durationSeconds).toBe(50);
  });

  it('tab visibility and playback pause combine: neither one can force the other to resume', async () => {
    const { tracker, advance, setHidden } = make();
    await tracker.start('MATERIAL_VIEW', ctx);
    tracker.pausePlayback(); advance(10);
    setHidden(true); setHidden(false);                 // tab comes back, playback is still paused
    expect(tracker.getState()?.running).toBe(false);
    tracker.resumePlayback();
    expect(tracker.getState()?.running).toBe(true);
    await tracker.end();
  });

  it('a hidden tab at start begins paused', async () => {
    const calls: string[] = [];
    const tr = new ActivityTracker({ call: async (p) => { calls.push(p); return { id: 'x' } as any; }, hasToken: () => true, now: () => 5, isHidden: () => true, heartbeatMs: 20000 });
    await tr.start('QUIZ', ctx);
    expect(tr.getState()?.running).toBe(false);
    await tr.end();
  });

  it('starting the same context twice opens one span; a new context closes the previous one first', async () => {
    const { tracker, calls } = make();
    await tracker.start('MATERIAL_VIEW', ctx); await tracker.start('MATERIAL_VIEW', ctx);
    expect(calls.filter((c) => c.path === '/activity/start').length).toBe(1);
    await tracker.start('PRACTICE', ctx);
    expect(calls.some((c) => c.path === '/activity/a1/end')).toBe(true);
    expect(calls.filter((c) => c.path === '/activity/start').length).toBe(2);
    await tracker.end();
  });

  it('does nothing without a course or without a login, and an instant event carries no duration', async () => {
    const { tracker, calls } = make();
    await tracker.start('QUIZ', {}); tracker.logInstant('AI_INTERACTION', {});
    expect(calls.length).toBe(0);
    tracker.logInstant('MATERIAL_VIEW', { ...ctx, materialId: 'm1' });
    await Promise.resolve();
    expect(calls[0].path).toBe('/activity/instant');
    expect(calls[0].body).toMatchObject({ courseId: 'c1', materialId: 'm1', activityType: 'MATERIAL_VIEW', source: 'external' });
    const anon = new ActivityTracker({ call: vi.fn() as any, hasToken: () => false, now: () => 0, isHidden: () => false, heartbeatMs: 20000 });
    await anon.start('QUIZ', ctx);
    expect(anon.getState()).toBeNull();
  });

  it('an API failure never interrupts the student', async () => {
    const tr = new ActivityTracker({ call: async () => { throw new Error('down'); }, hasToken: () => true, now: () => 0, isHidden: () => false, heartbeatMs: 20000 });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(tr.start('QUIZ', ctx)).resolves.toBeUndefined();
    await expect(tr.end()).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe('StudyGuard: a failed end request (hardening regression)', () => {
  function build(endBehaviour: 'network' | 'http' | 'ok', keepaliveBehaviour: 'ok' | 'fail' = 'ok') {
    let t = 1000; let nextId = 1;
    const ended: { via: 'call' | 'keepalive'; path: string; seconds: number }[] = [];
    const deps: TrackerDeps = {
      call: async (path, o) => {
        if (path === '/activity/start') return { id: `a${nextId++}` } as any;
        if (path.endsWith('/end')) {
          if (endBehaviour === 'network') throw new TypeError('Load failed');
          if (endBehaviour === 'http') throw new ApiError('Not found', 404);
          ended.push({ via: 'call', path, seconds: (o?.body as any).durationSeconds });
        }
        return {} as any;
      },
      keepalive: async (path, body) => { if (keepaliveBehaviour === 'fail') throw new TypeError('Load failed'); ended.push({ via: 'keepalive', path, seconds: (body as any).durationSeconds }); return new Response('{}'); },
      hasToken: () => true, now: () => t, isHidden: () => false, heartbeatMs: 20000,
    };
    return { tracker: new ActivityTracker(deps), ended, advance: (s: number) => { t += s; } };
  }
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => { unhandled.push(e); };

  it('a cancelled (network-level) end is retried ONCE by keepalive with the same active seconds; nothing is thrown or left unhandled', async () => {
    process.on('unhandledRejection', onUnhandled);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tracker, ended, advance } = build('network');
    await tracker.start('MATERIAL_VIEW', ctx); advance(42);
    await expect(tracker.end()).resolves.toBeUndefined();
    await new Promise((r) => setTimeout(r, 10));
    expect(ended).toEqual([{ via: 'keepalive', path: '/activity/a1/end', seconds: 42 }]);
    expect(tracker.getState()).toBeNull();                         // the span is closed locally: no timer left running
    expect(unhandled).toEqual([]);
    process.off('unhandledRejection', onUnhandled); warn.mockRestore();
  });

  it('a server answer (HTTP error) is NOT retried, but it is reported, not swallowed silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tracker, ended, advance } = build('http');
    await tracker.start('PRACTICE', ctx); advance(10);
    await expect(tracker.end()).resolves.toBeUndefined();
    expect(ended).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/did not accept the end of study span a1 \(404\)/);
    warn.mockRestore();
  });

  it('when the retry also fails the student is still not interrupted and the failure is logged', async () => {
    process.on('unhandledRejection', onUnhandled);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tracker, advance } = build('network', 'fail');
    await tracker.start('QUIZ', ctx); advance(5);
    await expect(tracker.end()).resolves.toBeUndefined();
    await new Promise((r) => setTimeout(r, 10));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/could not end study span a1/);
    expect(unhandled).toEqual([]);
    process.off('unhandledRejection', onUnhandled); warn.mockRestore();
  });

  it('the normal path is unchanged: one end request, no retry, no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tracker, ended, advance } = build('ok');
    await tracker.start('MATERIAL_VIEW', ctx); advance(30);
    await tracker.end();
    expect(ended).toEqual([{ via: 'call', path: '/activity/a1/end', seconds: 30 }]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('the page-unload flush still goes through the keepalive request exactly once', async () => {
    const { tracker, ended, advance } = build('ok');
    await tracker.start('MATERIAL_VIEW', ctx); advance(12);
    tracker.flushOnUnload(); tracker.flushOnUnload();
    await new Promise((r) => setTimeout(r, 10));
    expect(ended).toEqual([{ via: 'keepalive', path: '/activity/a1/end', seconds: 12 }]);
  });
});

describe('StudyGuard idle detection', () => {
  it('idle stops the clock and takes the idle window back off the total; activity resumes it', async () => {
    const { tracker, calls, advance } = make();
    await tracker.start('READING', ctx);
    advance(400);                                   // 400 s ran; the last 300 s of it had no interaction
    tracker.setIdle(true, 300);
    expect(tracker.getState()?.running).toBe(false);
    expect(Math.round(tracker.getState()!.accumulatedSeconds)).toBe(100);
    advance(600);                                   // still idle: nothing is counted
    expect(Math.round(tracker.getState()!.accumulatedSeconds)).toBe(100);
    tracker.setIdle(false); advance(20);
    await tracker.end();
    expect(calls.find((c) => c.path === '/activity/a1/end')?.body.durationSeconds).toBe(120);
  });

  it('a span that only runs while a video plays is not affected by idle (the player is the evidence)', async () => {
    const { tracker, advance } = make();
    await tracker.start('MATERIAL_VIEW', ctx, { paused: true });
    tracker.resumePlayback(); advance(60);
    tracker.setIdle(true, 300);
    expect(tracker.getState()?.running).toBe(true);
    expect(Math.round(tracker.getState()!.accumulatedSeconds)).toBe(60);
    await tracker.end();
  });

  it('the next span of an idle student starts stopped, and activity starts it', async () => {
    const { tracker, advance } = make();
    tracker.setIdle(true);
    await tracker.start('READING', ctx);
    expect(tracker.getState()?.running).toBe(false);
    tracker.setIdle(false); advance(5);
    expect(tracker.getState()?.running).toBe(true);
    await tracker.end();
  });

  it('installStudyGuard: no interaction for the idle window sets idle; an event clears it; cleanup removes every listener and the timer', () => {
    vi.useFakeTimers();
    let now = 0; const setIdle = vi.fn();
    const fake = { setTabHidden: vi.fn(), flushOnUnload: vi.fn(), setIdle } as unknown as ActivityTracker;
    const addSpy = vi.spyOn(window, 'addEventListener'); const removeSpy = vi.spyOn(window, 'removeEventListener');
    const off = installStudyGuard(fake, 60000, () => now);
    now = 70000; vi.advanceTimersByTime(20000);
    expect(setIdle).toHaveBeenCalledWith(true, 60);
    window.dispatchEvent(new Event('keydown'));
    expect(setIdle).toHaveBeenLastCalledWith(false);
    off();
    const added = addSpy.mock.calls.length; const removed = removeSpy.mock.calls.length;
    expect(removed).toBeGreaterThanOrEqual(7);       // 6 activity events + pagehide
    expect(added).toBeGreaterThanOrEqual(7);
    setIdle.mockClear(); now = 500000; vi.advanceTimersByTime(60000);
    expect(setIdle).not.toHaveBeenCalled();           // the timer was cleared
    addSpy.mockRestore(); removeSpy.mockRestore(); vi.useRealTimers();
  });
});
