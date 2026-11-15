/**
 * Child process for tests/serverLifecycle.test.ts. A tiny HTTP server wired with the real installProcessSafety().
 * Windows cannot deliver POSIX signals to a child, so the parent sends an IPC message and this process emits the same signal event itself -
 * exactly what the handlers listen to.
 */
import http from 'http';
import { installProcessSafety } from '../../src/lifecycle';

process.env.NODE_ENV = 'test'; process.env.LOG_IN_TESTS = 'false';
let stopped = 0; let closed = 0; let inflight = 0;
const server = http.createServer((req, res) => {
  if (req.url === '/slow') { inflight++; setTimeout(() => { inflight--; res.end('finished'); }, 1200); return; }
  if (req.url === '/stuck') { setTimeout(() => res.end('never in time'), 60000); return; }
  res.end('ok');
});
server.listen(0, '127.0.0.1', () => {
  installProcessSafety({
    server,
    timeoutMs: Number(process.env.TEST_SHUTDOWN_TIMEOUT_MS) || 5000,
    stoppers: [() => { stopped++; }, () => { throw new Error('a stopper may fail'); }, () => { stopped++; }],
    closers: [() => { closed++; process.stdout.write(`closed:${closed} stopped:${stopped} inflightAtClose:${inflight}\n`); }],
  });
  installProcessSafety({ server });   // a second install must be a no-op (no duplicate handlers)
  process.send?.({ ready: true, port: (server.address() as { port: number }).port, sigtermListeners: process.listenerCount('SIGTERM'), uncaughtListeners: process.listenerCount('uncaughtException') });
});
process.on('message', (m: { cmd?: string }) => {
  if (m.cmd === 'sigterm') process.emit('SIGTERM');
  if (m.cmd === 'sigint') process.emit('SIGINT');
  if (m.cmd === 'throw') setTimeout(() => { throw new Error('boom: simulated uncaught exception'); }, 5);
  if (m.cmd === 'reject') setTimeout(() => { void Promise.reject(new Error('boom: simulated unhandled rejection')); }, 5);
});
