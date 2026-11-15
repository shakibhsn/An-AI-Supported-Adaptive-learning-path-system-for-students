/**
 * StudyGuard study-time tracking: a faithful port of the Phase 1 ActivityTracker (same endpoints, same rules).
 *  - Real, event-based time: start() opens a server-side LearningActivity span, the clock runs ONLY while the tab is visible AND playback is not paused
 *    (both are independent pause reasons that combine; neither can force the other to resume), a heartbeat checkpoints the running total every 20 s,
 *    end() writes the final ACTIVE seconds, and a page unload flushes with fetch keepalive.
 *  - logInstant() records events with no duration (an external resource opened, an AI chat message).
 * Failures never interrupt the student.
 */
import { API_BASE, ApiError, apiFetch, getToken } from '@/services/api/client';

export type ActivityType = 'MATERIAL_VIEW' | 'PRACTICE' | 'QUIZ' | 'READING' | 'AI_INTERACTION';
export interface ActivityContext { courseId?: string; topicId?: string; materialId?: string; source?: string }

/** `playbackDriven`: a span that only runs while a video plays (started paused). Its own player state is the evidence of activity, so idle detection does not apply to it. */
interface Span { id: string; key: string; accumulated: number; resumedAt: number | null; tabHidden: boolean; playbackPaused: boolean; idle: boolean; playbackDriven: boolean; timer: ReturnType<typeof setInterval> }

export interface TrackerDeps {
  call: <T>(path: string, o?: { method?: 'POST'; body?: unknown }) => Promise<T>;
  /** A request that survives page navigation / unload (fetch keepalive). Used for the unload flush and for the one retry of a cancelled end request. */
  keepalive?: (path: string, body: unknown) => Promise<Response>;
  hasToken: () => boolean;
  now: () => number;                   // seconds
  isHidden: () => boolean;
  heartbeatMs: number;
}

const defaultKeepalive = (path: string, body: unknown): Promise<Response> => fetch(`${API_BASE}${path}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify(body) });

const defaultDeps: TrackerDeps = {
  call: (path, o) => apiFetch(path, o),
  hasToken: () => !!getToken(),
  now: () => Date.now() / 1000,
  isHidden: () => document.hidden,
  heartbeatMs: 20000,
};

export class ActivityTracker {
  private current: Span | null = null;
  private generation = 0;
  private pending: { key: string; promise: Promise<void> } | null = null;

  constructor(private deps: TrackerDeps = defaultDeps) {}

  private key(type: ActivityType, ctx: ActivityContext): string { return [type, ctx.courseId, ctx.topicId || '', ctx.materialId || ''].join('\0'); }

  private tick(): void {
    const c = this.current;
    if (c && c.resumedAt !== null) { const n = this.deps.now(); c.accumulated += n - c.resumedAt; c.resumedAt = n; }
  }

  private recompute(): void {
    const c = this.current;
    if (!c) return;
    const shouldRun = !c.tabHidden && !c.playbackPaused && !(c.idle && !c.playbackDriven);
    const running = c.resumedAt !== null;
    if (shouldRun && !running) c.resumedAt = this.deps.now();
    else if (!shouldRun && running) { this.tick(); c.resumedAt = null; }
  }

  /** Called by the page's visibilitychange listener. */
  setTabHidden(hidden: boolean): void { if (this.current) { this.current.tabHidden = hidden; this.recompute(); } }
  /**
   * Idle detection (driven by installStudyGuard): no keyboard / pointer / scroll / touch for the idle window means the student is not studying.
   * The clock stops, and the idle window itself (time that already ran while nobody interacted) is taken back off the total (`deductSeconds`).
   * Activity again resumes the clock. The state outlives a span, so the next span of an idle student starts stopped.
   */
  private idleNow = false;
  setIdle(idle: boolean, deductSeconds = 0): void {
    this.idleNow = idle;
    const c = this.current;
    if (!c) return;
    if (idle && !c.idle && !c.playbackDriven) { this.tick(); c.accumulated = Math.max(0, c.accumulated - Math.max(0, deductSeconds)); }
    c.idle = idle;
    this.recompute();
  }
  pausePlayback(): void { if (this.current) { this.current.playbackPaused = true; this.recompute(); } }
  resumePlayback(): void { if (this.current) { this.current.playbackPaused = false; this.recompute(); } }

  getState(): { id: string; accumulatedSeconds: number; running: boolean } | null {
    if (!this.current) return null;
    this.tick();
    return { id: this.current.id, accumulatedSeconds: this.current.accumulated, running: this.current.resumedAt !== null };
  }

  private async heartbeat(): Promise<void> {
    const c = this.current;
    if (!c) return;
    this.tick();
    try { await this.deps.call(`/activity/${c.id}/heartbeat`, { method: 'POST', body: { durationSeconds: Math.round(c.accumulated) } }); } catch { /* best effort */ }
  }

  /** Fire-and-forget flush that survives page unload (keepalive carries the Authorization header, unlike sendBeacon). */
  flushOnUnload(): void {
    const c = this.current;
    if (!c) return;
    this.tick();
    clearInterval(c.timer);
    this.current = null;
    try {
      void (this.deps.keepalive ?? defaultKeepalive)(`/activity/${c.id}/end`, { durationSeconds: Math.round(c.accumulated) }).catch(() => undefined);
    } catch { /* best effort */ }
  }

  async start(type: ActivityType, ctx: ActivityContext = {}, options: { paused?: boolean } = {}): Promise<void> {
    if (!ctx.courseId || !this.deps.hasToken()) return;
    const key = this.key(type, ctx);
    if (this.current && this.current.key === key) return;
    if (this.pending && this.pending.key === key) return this.pending.promise;

    const generation = ++this.generation;
    this.pending = null;
    await this.endCurrent();
    if (generation !== this.generation || !this.deps.hasToken()) return;

    const pending: { key: string; promise: Promise<void> } = { key, promise: Promise.resolve() };
    pending.promise = (async () => {
      try {
        const row = await this.deps.call<{ id: string }>('/activity/start', {
          method: 'POST', body: { courseId: ctx.courseId, topicId: ctx.topicId || undefined, materialId: ctx.materialId || undefined, activityType: type, source: 'in_app' },
        });
        if (generation !== this.generation || !this.deps.hasToken()) {      // superseded while the request was in flight: close the empty span
          await this.deps.call(`/activity/${row.id}/end`, { method: 'POST', body: { durationSeconds: 0 } });
          return;
        }
        this.current = {
          id: row.id, key, accumulated: 0, resumedAt: null, tabHidden: this.deps.isHidden(), playbackPaused: options.paused === true, idle: this.idleNow, playbackDriven: options.paused === true,
          timer: setInterval(() => { void this.heartbeat(); }, this.deps.heartbeatMs),
        };
        this.recompute();
      } catch (e) { console.error('ActivityTracker.start failed:', e instanceof Error ? e.message : e); }
    })();
    this.pending = pending;
    try { await pending.promise; } finally { if (this.pending === pending) this.pending = null; }
  }

  private async endCurrent(): Promise<void> {
    const c = this.current;
    if (!c) return;
    this.tick();
    clearInterval(c.timer);
    this.current = null;
    const seconds = Math.round(c.accumulated);
    try { await this.deps.call(`/activity/${c.id}/end`, { method: 'POST', body: { durationSeconds: seconds } }); } catch (e) {
      // The student is never interrupted, but a failure is not swallowed silently either.
      if (e instanceof ApiError) { console.warn(`StudyGuard: the server did not accept the end of study span ${c.id} (${e.status}); it is closed server-side by the inactivity watcher.`); return; }
      // Network-level failure (for example the request was cancelled by a navigation): retry ONCE with a keepalive request, which survives it.
      // Ending a span twice is harmless: the server keeps the first end and ignores the repeat.
      try { await (this.deps.keepalive ?? defaultKeepalive)(`/activity/${c.id}/end`, { durationSeconds: seconds }); } catch (e2) { console.warn(`StudyGuard: could not end study span ${c.id}:`, e2 instanceof Error ? e2.message : e2); }
    }
  }

  async end(): Promise<void> {
    this.generation += 1;
    this.pending = null;
    await this.endCurrent();
  }

  logInstant(type: ActivityType, ctx: ActivityContext = {}): void {
    if (!ctx.courseId || !this.deps.hasToken()) return;
    void this.deps.call('/activity/instant', {
      method: 'POST', body: { courseId: ctx.courseId, topicId: ctx.topicId || undefined, materialId: ctx.materialId || undefined, activityType: type, source: ctx.source || 'external' },
    }).catch(() => undefined);
  }
}

/** The app-wide tracker (one span at a time). Wired to tab visibility and page unload once, in main.tsx via installStudyGuard(). */
export const studyGuard = new ActivityTracker();

/** No interaction for this long = the student is not studying (the clock stops). 5 minutes covers reading a long page without touching the mouse. */
export const IDLE_AFTER_MS = 5 * 60 * 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'] as const;

export function installStudyGuard(tracker: ActivityTracker = studyGuard, idleAfterMs: number = IDLE_AFTER_MS, nowMs: () => number = Date.now): () => void {
  const onVisibility = () => tracker.setTabHidden(document.hidden);
  const onHide = () => tracker.flushOnUnload();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onHide);

  let lastActive = nowMs(); let idle = false;
  const onActivity = () => { lastActive = nowMs(); if (idle) { idle = false; tracker.setIdle(false); } };
  for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true, capture: true });
  const checkMs = Math.max(1000, Math.min(15000, Math.floor(idleAfterMs / 4)));
  const idleTimer = setInterval(() => {
    if (!idle && nowMs() - lastActive >= idleAfterMs) { idle = true; tracker.setIdle(true, Math.round(idleAfterMs / 1000)); }
  }, checkMs);

  return () => {
    document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', onHide);
    for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, { capture: true });
    clearInterval(idleTimer);
  };
}
