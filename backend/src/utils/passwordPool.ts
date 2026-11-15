/**
 * Runs bcrypt (bcryptjs, pure JavaScript, cost 12, about 250 ms of CPU per call) on a small pool of worker threads instead of the request thread.
 * Same library, same algorithm, same stored hashes - only WHERE the work runs changes. On the main thread 30 simultaneous logins would block every
 * other request (autosaves, timers, page loads) for several seconds; measured in tests/load (event-loop delay).
 *
 * PASSWORD_WORKERS: pool size (default min(8, CPUs - 2), so two cores stay free for the request thread and the database; it was min(4, CPUs - 1), which
 * made 30 simultaneous logins queue behind 4 threads. CPUs - 1 starved the request thread in a timer test, hence the extra core); 0 = run on the main thread as before. The hash cost (12) is NOT lowered. If a worker cannot start or dies, the call falls back
 * to the main thread, so login never breaks. Workers are unref'd: they never keep the process alive.
 */
import os from 'os';
import { Worker } from 'worker_threads';

type Job = { id: number; resolve: (v: any) => void; reject: (e: Error) => void; fallback: () => Promise<any> };
const WORKER_SRC = (lib: string) => `
const { parentPort } = require('worker_threads');
const b = require(${JSON.stringify(lib)});
parentPort.on('message', async (m) => {
  try { const r = m.op === 'hash' ? await b.hash(m.a, m.b) : await b.compare(m.a, m.b); parentPort.postMessage({ id: m.id, r }); }
  catch (e) { parentPort.postMessage({ id: m.id, e: String((e && e.message) || e) }); }
});`;

class PasswordPool {
  private workers: { w: Worker; busy: number }[] = [];
  private pending = new Map<number, Job>();
  private seq = 0;
  private disabled = false;
  private size(): number { const n = Number(process.env.PASSWORD_WORKERS); return Number.isFinite(n) && process.env.PASSWORD_WORKERS !== '' && process.env.PASSWORD_WORKERS !== undefined ? Math.max(0, Math.floor(n)) : Math.max(1, Math.min(8, os.cpus().length - 2)); }
  private start(): boolean {
    if (this.disabled) return false;
    if (this.workers.length) return true;
    const n = this.size(); if (n === 0) { this.disabled = true; return false; }
    try {
      const src = WORKER_SRC(require.resolve('bcryptjs'));
      for (let i = 0; i < n; i++) {
        const w = new Worker(src, { eval: true }); w.unref();
        const slot = { w, busy: 0 };
        w.on('message', (m: { id: number; r?: unknown; e?: string }) => { const j = this.pending.get(m.id); if (!j) return; this.pending.delete(m.id); slot.busy--; if (m.e !== undefined) j.reject(new Error(m.e)); else j.resolve(m.r); if (!this.pending.size) this.armIdle(); });
        w.on('error', () => this.fail(slot)); w.on('exit', () => this.fail(slot));
        this.workers.push(slot);
      }
      return true;
    } catch { this.disabled = true; this.workers = []; return false; }
  }
  /** A worker died: its jobs run on the main thread instead, and the pool restarts lazily. */
  private fail(slot: { w: Worker }) {
    this.workers = this.workers.filter((s) => s !== slot);
    for (const [id, j] of this.pending) { this.pending.delete(id); j.fallback().then(j.resolve, j.reject); }
  }
  /** Node keeps a process alive while a worker has a message listener (even when unref'd), so idle workers are stopped after 2 s and restarted on demand. */
  private idle: NodeJS.Timeout | null = null;
  private armIdle() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { this.idle = null; if (this.pending.size) return; const ws = this.workers; this.workers = []; for (const s of ws) { s.w.removeAllListeners('exit'); s.w.removeAllListeners('error'); void s.w.terminate(); } }, 2000);
  }
  run<T>(op: 'hash' | 'compare', a: string, b: string | number, fallback: () => Promise<T>): Promise<T> {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    if (!this.start() || !this.workers.length) return fallback();
    const slot = this.workers.reduce((x, y) => (y.busy < x.busy ? y : x));
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { id, resolve, reject, fallback });
      slot.busy++;
      try { slot.w.postMessage({ id, op, a, b }); } catch { this.pending.delete(id); slot.busy--; fallback().then(resolve, reject); }
    });
  }
}
export const passwordPool = new PasswordPool();
