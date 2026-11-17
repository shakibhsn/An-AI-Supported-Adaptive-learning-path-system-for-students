/**
 * Process safety: graceful shutdown on SIGTERM / SIGINT and a controlled exit on an uncaught exception or unhandled rejection.
 *
 * Why exit instead of "carry on" after a fatal error: after an uncaught exception the process may hold half-updated state (an open transaction, a
 * claimed-but-unfinished grading job, a counter that never decremented). Continuing would run on that state. The safe sequence is: log it (no secrets),
 * stop taking new requests, stop the background sweepers/workers, give in-flight requests a bounded time to finish, close the database, exit non-zero so a
 * supervisor (pm2 / systemd / Docker restart policy / the operator) restarts a clean process.
 *
 * Why this cannot corrupt assessment records: finishing a grading step is one database transaction (it commits or it does not), and an attempt left in
 * the "grading" state by a killed process is handed back automatically after the stale-claim window (assessmentSession.settleIfDue / the sweeper).
 *
 * Handlers are installed once per process (a second call is a no-op), so a hot reload cannot stack duplicate listeners.
 */
import type { Server } from 'http';
import { logEvent } from './utils/logger';

export interface LifecycleOptions {
  server?: Server;
  /** Called in order during shutdown: stop sweepers, workers, timers. Each may throw; the shutdown continues. */
  stoppers?: Array<() => void | Promise<void>>;
  /** Closes the database connection (and anything else that must be flushed last). */
  closers?: Array<() => void | Promise<void>>;
  /** Longest wait for in-flight requests before connections are cut (default SHUTDOWN_TIMEOUT_MS or 15000). */
  timeoutMs?: number;
  /** Replaceable for tests. */
  exit?: (code: number) => void;
  /** Where to attach; replaceable for tests. */
  proc?: Pick<NodeJS.Process, 'on' | 'off'>;
}

export interface Lifecycle {
  shutdown: (reason: string, exitCode: number) => Promise<void>;
  dispose: () => void;
  readonly shuttingDown: boolean;
}

let installed: Lifecycle | null = null;

const errInfo = (e: unknown) => ({ errorName: e instanceof Error ? e.name : typeof e, errorMessage: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? (e.stack ?? '').split('\n').slice(0, 6).join(' | ') : undefined });

export function installProcessSafety(opts: LifecycleOptions = {}): Lifecycle {
  if (installed) return installed;
  const proc = opts.proc ?? process;
  const exit = opts.exit ?? ((c: number) => process.exit(c));
  const timeoutMs = opts.timeoutMs ?? (Number(process.env.SHUTDOWN_TIMEOUT_MS) > 0 ? Number(process.env.SHUTDOWN_TIMEOUT_MS) : 15000);
  let shuttingDown = false;

  const run = async (label: string, fns: Array<() => void | Promise<void>> | undefined) => {
    for (const fn of fns ?? []) {
      try { await fn(); } catch (e) { logEvent('error', 'lifecycle.step_failed', { step: label, ...errInfo(e) }); }
    }
  };

  const shutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logEvent(exitCode === 0 ? 'info' : 'error', 'lifecycle.shutdown_begin', { reason, exitCode, timeoutMs });
    const force = setTimeout(() => { logEvent('error', 'lifecycle.shutdown_forced', { reason, afterMs: timeoutMs }); try { opts.server?.closeAllConnections?.(); } catch { /* */ } exit(exitCode === 0 ? 1 : exitCode); }, timeoutMs + 2000);
    force.unref?.();
    try {
      await run('stoppers', opts.stoppers);                           // no new background work starts
      if (opts.server && opts.server.listening) {
        await new Promise<void>((resolve) => {
          const cut = setTimeout(() => { try { opts.server!.closeAllConnections?.(); } catch { /* */ } }, timeoutMs);   // in-flight requests had `timeoutMs`
          cut.unref?.();
          opts.server!.close(() => { clearTimeout(cut); resolve(); });                                                  // stop accepting; resolves when requests finish
          try { opts.server!.closeIdleConnections?.(); } catch { /* */ }                                                 // idle keep-alive sockets must not hold shutdown open
        });
      }
      await run('closers', opts.closers);                              // database last, after the last request is done
      logEvent(exitCode === 0 ? 'info' : 'error', 'lifecycle.shutdown_complete', { reason, exitCode });
    } catch (e) {
      logEvent('error', 'lifecycle.shutdown_error', { reason, ...errInfo(e) });
    } finally {
      clearTimeout(force);
      exit(exitCode);
    }
  };

  const onSigterm = () => { void shutdown('SIGTERM', 0); };
  const onSigint = () => { void shutdown('SIGINT', 0); };
  const onUncaught = (e: unknown) => { logEvent('error', 'process.uncaught_exception', errInfo(e)); void shutdown('uncaughtException', 1); };
  const onRejection = (e: unknown) => { logEvent('error', 'process.unhandled_rejection', errInfo(e)); void shutdown('unhandledRejection', 1); };
  // PM2 on Windows cannot deliver POSIX signals; with `shutdown_with_message: true` it sends the string 'shutdown' over the IPC channel instead, then waits kill_timeout.
  const onMessage = (m: unknown) => { if (m === 'shutdown') void shutdown('pm2 shutdown message', 0); };
  proc.on('SIGTERM', onSigterm); proc.on('SIGINT', onSigint); proc.on('message', onMessage);
  proc.on('uncaughtException', onUncaught); proc.on('unhandledRejection', onRejection);

  installed = {
    shutdown,
    get shuttingDown() { return shuttingDown; },
    dispose: () => { proc.off('SIGTERM', onSigterm); proc.off('SIGINT', onSigint); proc.off('message', onMessage); proc.off('uncaughtException', onUncaught); proc.off('unhandledRejection', onRejection); installed = null; },
  };
  return installed;
}
