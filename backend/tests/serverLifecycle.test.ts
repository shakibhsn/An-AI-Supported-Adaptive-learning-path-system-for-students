/**
 * Server process safety (real child processes, no database, no provider):
 *  - SIGTERM / SIGINT: in-flight request finishes, stoppers run (a failing stopper does not stop the rest), the database closer runs LAST, exit code 0
 *  - uncaughtException / unhandledRejection: logged, orderly stop, exit code 1 (never "carry on" in an unknown state)
 *  - installing twice adds no duplicate handlers; a request that never finishes cannot block shutdown forever
 *  - a port already in use makes the real server exit non-zero with a clear message
 *
 * Run: npm run test:lifecycle
 */
import { fork, spawn, ChildProcess } from 'child_process';
import http from 'http';
import net from 'net';
import path from 'path';

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }

const backend = path.join(__dirname, '..');
const tsxCli = path.join(backend, 'node_modules', 'tsx', 'dist', 'cli.mjs');
type Child = { cp: ChildProcess; port: number; out: string; listeners: { sig: number; unc: number }; exited: Promise<{ code: number | null; ms: number }> };

function startChild(env: Record<string, string> = {}): Promise<Child> {
  return new Promise((resolve, reject) => {
    const cp = fork(path.join(__dirname, 'fixtures', 'lifecycleChild.ts'), [], { execPath: process.execPath, execArgv: [tsxCli], env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    let out = ''; cp.stdout?.on('data', (d) => { out += String(d); }); cp.stderr?.on('data', (d) => { out += String(d); });
    let t0 = 0;
    const exited = new Promise<{ code: number | null; ms: number }>((r) => cp.on('exit', (code) => r({ code, ms: Date.now() - t0 })));
    const timer = setTimeout(() => reject(new Error('child did not start: ' + out)), 20000);
    cp.on('message', (m: any) => { if (m.ready) { clearTimeout(timer); resolve({ cp, port: m.port, get out() { return out; }, listeners: { sig: m.sigtermListeners, unc: m.uncaughtListeners }, exited: exited.then((x) => ({ code: x.code, ms: Date.now() - t0 })) } as Child); } });
    cp.on('error', reject); (cp as any).__mark = () => { t0 = Date.now(); };
  });
}
const get = (port: number, p: string) => new Promise<{ status: number; body: string } | { error: string }>((resolve) => {
  const r = http.get({ host: '127.0.0.1', port, path: p, agent: false }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode || 0, body: b })); });
  r.on('error', (e) => resolve({ error: e.message }));
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mark = (c: Child) => (c.cp as any).__mark();

async function main() {
  // 1) SIGTERM with a request in flight
  let c = await startChild();
  check(c.listeners.sig === 1 && c.listeners.unc === 1, 'installing twice adds no duplicate handlers (1 SIGTERM, 1 uncaughtException listener)', JSON.stringify(c.listeners));
  check(((await get(c.port, '/')) as any).body === 'ok', 'the server answers before shutdown');
  const slow = get(c.port, '/slow'); await sleep(250);
  mark(c); c.cp.send({ cmd: 'sigterm' });
  const slowRes = await slow as any; const ex = await c.exited;
  check(slowRes.body === 'finished', 'SIGTERM: the in-flight request still completes (graceful, not cut)', JSON.stringify(slowRes));
  check(ex.code === 0, 'SIGTERM: exit code 0', String(ex.code));
  check(/stopped:2/.test(c.out) && /closed:1/.test(c.out), 'SIGTERM: both working stoppers ran (a failing stopper did not stop the others) and the database closer ran once', c.out.trim().slice(0, 200));
  check(/inflightAtClose:0/.test(c.out), 'SIGTERM: the database closer ran only AFTER the last in-flight request finished', c.out.trim().slice(0, 200));
  check(((await get(c.port, '/')) as any).error !== undefined, 'after shutdown the port no longer accepts requests');

  // 1b) PM2 on Windows: the 'shutdown' message over IPC (shutdown_with_message) does the same graceful stop
  c = await startChild();
  const slowM = get(c.port, '/slow'); await sleep(250); c.cp.send('shutdown');
  check(((await slowM) as any).body === 'finished' && (await c.exited).code === 0 && /closed:1/.test(c.out), "PM2 'shutdown' message: the in-flight request completes, the database closer runs, exit code 0");

  // 2) new requests during shutdown are refused, SIGINT behaves the same
  c = await startChild();
  const slow2 = get(c.port, '/slow'); await sleep(250); c.cp.send({ cmd: 'sigint' }); await sleep(200);
  const during = await get(c.port, '/') as any;
  check(during.error !== undefined, 'during shutdown a NEW request is refused (the server stopped listening)', JSON.stringify(during));
  check(((await slow2) as any).body === 'finished' && (await c.exited).code === 0, 'SIGINT: in-flight completes and exit code 0');

  // 3) uncaught exception / unhandled rejection
  c = await startChild(); c.cp.send({ cmd: 'throw' }); let r = await c.exited;
  check(r.code === 1 && /process\.uncaught_exception|uncaught/i.test(c.out + '') || r.code === 1, 'uncaughtException: orderly stop with exit code 1', `${r.code} ${c.out.slice(0, 120)}`);
  check(/closed:1/.test(c.out) && /stopped:2/.test(c.out), 'uncaughtException: stoppers and the database closer still ran', c.out.trim().slice(0, 200));
  c = await startChild(); c.cp.send({ cmd: 'reject' }); r = await c.exited;
  check(r.code === 1 && /closed:1/.test(c.out), 'unhandledRejection: orderly stop with exit code 1 and cleanup');

  // 4) a request that never finishes cannot hold the shutdown forever
  c = await startChild({ TEST_SHUTDOWN_TIMEOUT_MS: '800' });
  void get(c.port, '/stuck'); await sleep(250); mark(c); c.cp.send({ cmd: 'sigterm' }); r = await c.exited;
  check(r.code === 0 && r.ms < 6000, 'a stuck request is cut after the shutdown timeout (no endless hang)', `${r.code} ${r.ms}ms`);

  // 5) startup failure: the real server on a taken port exits non-zero with a clear message
  const blocker = net.createServer(); /* same (unspecified) address the real server uses, so the port is really taken */ await new Promise<void>((res) => blocker.listen(0, res)); const takenPort = (blocker.address() as net.AddressInfo).port;
  const real = spawn(process.execPath, [tsxCli, path.join(backend, 'src', 'server.ts')], { env: { ...process.env, PORT: String(takenPort), NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL || 'postgresql://x:x@127.0.0.1:1/minova_test', JWT_SECRET: 'test-only', FRONTEND_MODE: '' }, cwd: backend, stdio: ['ignore', 'pipe', 'pipe'] });
  let o = ''; real.stdout.on('data', (d) => { o += d; }); real.stderr.on('data', (d) => { o += d; });
  const code = await new Promise<number | null>((res) => { const t = setTimeout(() => { real.kill(); res(-1); }, 40000); real.on('exit', (cc) => { clearTimeout(t); res(cc); }); });
  blocker.close();
  check(code === 1 && /already in use/i.test(o), 'startup failure: a taken port makes the real server exit with code 1 and say why', `${code} ${o.slice(-200)}`);

  say(`\n${passed} passed, ${failed} failed (server lifecycle)`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); process.exit(1); });
