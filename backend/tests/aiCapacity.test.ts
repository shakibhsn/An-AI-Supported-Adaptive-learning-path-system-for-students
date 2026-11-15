/**
 * AI capacity management (MOCK provider only - nothing real is contacted):
 *  - TokenRateLimiter: budget, reserve/settle, learned limit, pause
 *  - ConcurrencyGate: priority order, aging (no starvation), queue limit with displacement, queue timeout
 *  - InflightCoalescer: identical concurrent requests share one execution
 *  - callLlm through a mock fetch: TPM budget refuses safely, a 429 pauses all calls (no retry storm), retries count against the budgets,
 *    identical in-flight requests make ONE provider call, grading outranks background work in the queue
 *
 * Run: npm run test:ai-capacity
 */
import './integration/testEnv';
process.env.GROQ_RPM_LIMIT = '1000';
process.env.GROQ_TPM_LIMIT = '3000';
process.env.GROQ_MAX_CONCURRENT = '2';
process.env.GROQ_MAX_QUEUE = '3';
process.env.GROQ_QUEUE_WAIT_MS = '1500';
process.env.GROQ_BREAKER_FAILURES = '100000';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const R = require('../src/services/aiReliability') as typeof import('../src/services/aiReliability');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const L = require('../src/services/llm.service') as typeof import('../src/services/llm.service');

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined; console.error = () => undefined;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------- pure classes
async function pure() {
  let t = 0; const now = () => t;
  const tpm = new R.TokenRateLimiter(1000, now);
  const a = tpm.tryReserve(600); const b = tpm.tryReserve(300); const c = tpm.tryReserve(200);
  check(!!a && !!b && c === null, 'TPM: reservations are accepted until the minute budget is gone, then refused (no waiting)');
  tpm.settle(a, 100);
  check(tpm.used() === 400 && tpm.tryReserve(500) !== null, 'TPM: settling with the real (smaller) usage frees budget');
  tpm.settle(tpm.tryReserve(10), null);
  t += 61000;
  check(tpm.used() === 0 && tpm.tryReserve(900) !== null, 'TPM: the window slides - budget returns after a minute');
  check(new R.TokenRateLimiter(100, now).tryReserve(5000) !== null, 'TPM: one request bigger than the whole budget is not starved forever (allowed alone)');
  const g = new R.TokenRateLimiter(1000, now); g.tryReserve(700);
  check(g.tryReserve(200, 0.25) === null && g.tryReserve(200, 0) !== null, 'TPM: a reserved share is kept for the important tasks');
  const learn = new R.TokenRateLimiter(0, now);
  check(learn.source === 'none' && learn.tryReserve(99999) !== null, 'TPM: no limit configured and none learned = no assumption, requests are not blocked');
  learn.observe(8000);
  check(learn.source === 'learned' && learn.limit === 7600, 'TPM: the limit is learned from the provider header (95%), never assumed');
  const p = new R.TokenRateLimiter(1000, now); p.pause(5000);
  check(p.pausedForMs() === 5000 && (t += 6000, p.pausedForMs() === 0), 'TPM: pause (after a 429) lasts until retry-after, then ends');
  check(R.parseLimitEnv(undefined) === 0 && R.parseLimitEnv('') === 0 && R.parseLimitEnv('abc') === 0 && R.parseLimitEnv('-5') === 0 && R.parseLimitEnv('4000') === 4000, 'env validation: unset / empty / invalid / negative = off; a positive number is accepted');

  // gate: priority + queue limit + timeout + aging
  const gate = new R.ConcurrencyGate(1, 2, 400, 100000);
  const order: string[] = [];
  const hold = gate.run(async () => { await sleep(120); order.push('first'); });
  const bg = gate.run(async () => { order.push('background'); }, 3).catch(() => order.push('bg-rejected'));
  const grading = gate.run(async () => { order.push('grading'); }, 0).catch(() => order.push('gr-rejected'));
  await Promise.all([hold, bg, grading]);
  check(order.join(',') === 'first,grading,background', 'gate: the grading request (priority 0) is served before the earlier background request', order.join(','));

  const g2 = new R.ConcurrencyGate(1, 1, 5000, 100000);
  const h2 = g2.run(() => sleep(150));
  const low = g2.run(async () => 'low', 3).then(() => 'low-ran', (e) => 'low-' + e.kind);
  await sleep(5);
  const high = g2.run(async () => 'high', 0).then(() => 'high-ran', (e) => 'high-' + e.kind);
  const [, lowRes, highRes] = await Promise.all([h2, low, high]);
  check(lowRes === 'low-busy' && highRes === 'high-ran', 'gate: when the queue is full a more urgent request displaces the least urgent one', `${lowRes}/${highRes}`);
  const g3 = new R.ConcurrencyGate(1, 1, 5000, 100000);
  const h3 = g3.run(() => sleep(120));
  const first = g3.run(async () => 1, 1).then(() => 'ok', (e) => e.kind);
  await sleep(5);
  const second = g3.run(async () => 2, 1).then(() => 'ok', (e) => e.kind);
  const r3 = await Promise.all([h3, first, second]);
  check(r3[1] === 'ok' && r3[2] === 'busy', 'gate: queue limit - an equally important request beyond the limit is refused as busy');
  const g4 = new R.ConcurrencyGate(1, 5, 100, 100000);
  const h4 = g4.run(() => sleep(300));
  const waited = await g4.run(async () => 1).then(() => 'ok', (e) => e.kind);
  await h4;
  check(waited === 'busy', 'gate: queue timeout - a request that waits too long is refused as busy');
  // aging: an old low-priority request overtakes a fresh high-priority one
  let at = 0; const g5 = new R.ConcurrencyGate(1, 5, 60000, 1000, () => at);
  const seq: string[] = [];
  const h5 = g5.run(() => sleep(60));
  const oldLow = g5.run(async () => { seq.push('old-low'); }, 3);
  at += 10000;
  const newHigh = g5.run(async () => { seq.push('new-high'); }, 0);
  await Promise.all([h5, oldLow, newHigh]);
  check(seq[0] === 'old-low', 'gate: aging - a long-waiting low-priority request is not starved by newer important ones', seq.join(','));

  // coalescer
  const co = new R.InflightCoalescer(); let runs = 0;
  const f = () => co.run('k', async () => { runs++; await sleep(30); return 'v'; });
  const rs = await Promise.all([f(), f(), f()]);
  check(runs === 1 && rs.every((x) => x === 'v') && co.size === 0, 'coalescer: three identical concurrent requests run once and the entry is cleaned up');
  await f(); check(runs === 2, 'coalescer: a later identical request runs again (nothing is cached)');
}

// ---------------------------------------------------------------------------------------------- callLlm through a mock provider
type Behaviour = { status: number; promptTokens?: number; completionTokens?: number; delayMs?: number; retryAfter?: string; limitHeader?: string };
let next: Behaviour = { status: 200 };
let providerCalls = 0; const callLog: { sys: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
  const u = typeof input === 'string' ? input : input?.url ?? String(input);
  if (!u.startsWith('https://groq.mock/')) return realFetch(input, init);
  providerCalls++; try { callLog.push({ sys: String(JSON.parse(String(init?.body)).messages[0].content).slice(0, 12) }); } catch { /* */ }
  const b = next; if (b.delayMs) await sleep(b.delayMs);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (b.retryAfter) headers['retry-after'] = b.retryAfter; if (b.limitHeader) headers['x-ratelimit-limit-tokens'] = b.limitHeader;
  if (b.status !== 200) return new Response(JSON.stringify({ error: { message: 'mock error' } }), { status: b.status, headers });
  return new Response(JSON.stringify({ choices: [{ message: { content: 'Mock reply.' }, finish_reason: 'stop' }], usage: { prompt_tokens: b.promptTokens ?? 50, completion_tokens: b.completionTokens ?? 50 } }), { status: 200, headers });
}) as typeof fetch;

const call = (task: any, user: string, maxTokens = 200) => L.callLlm({ task, system: `sys ${task}`, user, maxTokens }).then((r) => ({ ok: true as const, r }), (e) => ({ ok: false as const, kind: (e as any).kind as string }));

async function viaLlm() {
  // a call settles with the REAL usage
  next = { status: 200, promptTokens: 400, completionTokens: 100 };
  const before = L.groqTpm.used();
  const ok = await call('chat', 'first question');
  check(ok.ok && L.groqTpm.used() - before === 500, 'callLlm: the token budget is charged the real usage (500), not the estimate', String(L.groqTpm.used() - before));

  // TPM budget: 3000/min -> 5 x 500 more fits, then it refuses without calling the provider
  const calls0 = providerCalls; let refused = 0;
  for (let i = 0; i < 10; i++) { const x = await call('chat', `distinct question ${i}`); if (!x.ok && x.kind === 'busy') refused++; }
  check(providerCalls - calls0 <= 6 && refused >= 4, 'callLlm: once the minute token budget is used up, calls are refused as "busy" WITHOUT reaching the provider', `calls=${providerCalls - calls0} refused=${refused}`);
  check(L.groqTpm.used() <= 3000 + 600, 'callLlm: the budget is never exceeded by more than the one in-flight reservation', String(L.groqTpm.used()));

  // grading has a reserved share even when chat has exhausted its part
  const g = await call('short_answer_eval', 'grade this');   // 25% of the budget is kept for grading... budget is exhausted by now, so this is also refused honestly
  check(g.ok === false && (g as any).kind === 'busy', 'callLlm: when the whole minute is spent even grading is refused safely (it becomes PROVISIONAL, never a fake grade)');

  // new minute: simulate by waiting out nothing - use a fresh limiter through a time shift is not possible here; instead verify the 429 pause on a clean limiter
  (L.groqTpm as any).entries = [];
  next = { status: 429, retryAfter: '2', limitHeader: '8000' };
  const c0 = providerCalls;
  const r429 = await call('chat', 'rate limited question');
  check(!r429.ok && providerCalls - c0 <= 3, 'callLlm: a 429 is not retried more than the policy allows (bounded)', String(providerCalls - c0));
  const c1 = providerCalls;
  const during = await Promise.all([call('chat', 'during pause A'), call('chat', 'during pause B'), call('personalize', 'during pause C')]);
  check(providerCalls === c1 && during.every((x) => !x.ok && (x as any).kind === 'busy'), 'callLlm: after a 429 every call is refused fast while the provider asked us to wait - no retry storm', `calls=${providerCalls - c1}`);
  check(L.groqTpm.pausedForMs() > 0, 'the pause is visible in the capacity snapshot', JSON.stringify(L.aiCapacitySnapshot()));
  await sleep(2100);
  next = { status: 200 };
  const after = await call('chat', 'after the pause');
  check(after.ok, 'callLlm: after retry-after has passed, calls work again');

  // retries count against the request budget
  (L.groqTpm as any).entries = [];
  const rpmBefore = L.groqRpm.used();
  next = { status: 503 };
  const c2 = providerCalls;
  await call('chat', 'will fail with 503');
  const tookSlots = L.groqRpm.used() - rpmBefore;
  check(providerCalls - c2 === tookSlots && tookSlots >= 2, 'callLlm: every retry takes its own request slot (slots used == provider requests made)', `calls=${providerCalls - c2} slots=${tookSlots}`);
  next = { status: 200 };

  // coalescing
  (L.groqTpm as any).entries = [];
  next = { status: 200, delayMs: 150 };
  const c3 = providerCalls;
  const same = await Promise.all([call('chat', 'identical question'), call('chat', 'identical question'), call('chat', 'identical question')]);
  check(same.every((x) => x.ok) && providerCalls - c3 === 1, 'callLlm: three identical simultaneous requests make ONE provider call', String(providerCalls - c3));

  // priority + queue limit: concurrency 2, queue 3
  (L.groqTpm as any).entries = [];
  next = { status: 200, delayMs: 250, promptTokens: 5, completionTokens: 5 };
  callLog.length = 0;
  const running = [call('analyze', 'run 1'), call('analyze', 'run 2')];
  await sleep(30);
  const queued = [call('personalize', 'queued plan'), call('analyze', 'queued analysis'), call('short_answer_eval', 'queued grading')];
  await sleep(30);
  const results = await Promise.all([...running, ...queued]);
  const order = callLog.map((c) => c.sys.replace('sys ', ''));
  check(results.every((x) => x.ok), 'callLlm: 2 running + 3 queued requests all complete (the queue absorbs a short burst)', JSON.stringify(results.map((x) => x.ok)));
  check(order.indexOf('short_an') !== -1 && order.indexOf('short_an') < order.indexOf('personal') && order.indexOf('personal') < order.lastIndexOf('analyze'), 'callLlm: queued grading is sent before the queued plan, which is sent before queued background analysis', order.join(' > '));
  (L.groqTpm as any).entries = [];
  next = { status: 200, delayMs: 700, promptTokens: 5, completionTokens: 5 };
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => call('analyze', `burst ${i}`)));
  const okN = burst.filter((x) => x.ok).length; const busy = burst.filter((x) => !x.ok && (x as any).kind === 'busy').length;
  check(okN === 5 && busy === 3, 'callLlm: 8 simultaneous requests with concurrency 2 + queue 3: 5 served, 3 refused as busy (capacity exhausted, safe rejection)', `ok=${okN} busy=${busy}`);
}

async function main() {
  await pure();
  await viaLlm();
  say(`\n${passed} passed, ${failed} failed (AI capacity management, mock provider)`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); process.exit(1); });
