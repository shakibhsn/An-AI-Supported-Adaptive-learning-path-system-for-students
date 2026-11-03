/**
 * Deterministic unit tests for the reliability primitives, text-completeness
 * helpers and logger. No network, no database, no API quota.
 */

import { AiCallError, CircuitBreaker, ConcurrencyGate, RetryPolicy, backoffDelay, classifyHttpStatus, clientCodeFor, mapWithConcurrency, parseRetryAfter, withRetry } from '../src/services/aiReliability';
import { trimToCompleteSection, wantsBangla } from '../src/utils/textCompleteness';
import { hashId, logEvent } from '../src/utils/logger';

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}

const policy: RetryPolicy = { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 4000, deadlineMs: 30000 };
const unavailable = () => new AiCallError('unavailable', 'x', 503);

async function main() {
  // --- backoff / jitter ---
  check(backoffDelay(0, policy, () => 0.999999) < 500 && backoffDelay(0, policy, () => 0) === 0, 'full jitter: attempt 0 is within [0, base)');
  check(backoffDelay(2, policy, () => 0.999999) < 2000, 'backoff ceiling doubles per attempt (base*2^2)');
  check(backoffDelay(10, policy, () => 0.999999) < 4000, 'backoff is capped at maxDelayMs');
  check(backoffDelay(0, policy, () => 0, 3000) === 3000, 'Retry-After longer than jitter is honoured');
  check(backoffDelay(0, policy, () => 0, 60000) === 4000, 'Retry-After is still capped at maxDelayMs');
  check(parseRetryAfter('3') === 3000 && parseRetryAfter('999') === 15000 && parseRetryAfter(undefined) === undefined && parseRetryAfter('garbage') === undefined, 'Retry-After header parsing');

  // --- classification ---
  check(classifyHttpStatus('P', 429, '', 1000).kind === 'rate_limited' && classifyHttpStatus('P', 429, '', 1000).retryAfterMs === 1000, 'HTTP 429 -> rate_limited (carries Retry-After)');
  check(classifyHttpStatus('P', 503, '').kind === 'unavailable' && classifyHttpStatus('P', 500, '').kind === 'server_error' && classifyHttpStatus('P', 502, '').kind === 'server_error', 'HTTP 503/500/502 classified');
  check(classifyHttpStatus('P', 401, '').kind === 'invalid_key' && !classifyHttpStatus('P', 401, '').retryable, 'HTTP 401 is invalid_key and NOT retryable');
  check(classifyHttpStatus('P', 400, 'API key not valid').kind === 'invalid_key' && classifyHttpStatus('P', 400, 'bad field').kind === 'bad_request', 'HTTP 400 split into invalid_key vs bad_request');
  check(clientCodeFor('rate_limited') === 'AI_RATE_LIMITED' && clientCodeFor('timeout') === 'AI_TIMEOUT' && clientCodeFor('invalid_key') === 'AI_UNAVAILABLE' && clientCodeFor('busy') === 'AI_BUSY', 'client codes never reveal key/provider details');

  // --- withRetry ---
  let clock = 0; const sleeps: number[] = [];
  const deps = { now: () => clock, sleep: async (ms: number) => { sleeps.push(ms); clock += ms; }, rng: () => 0.5 };
  let calls = 0;
  const ok = await withRetry(async () => { calls++; if (calls < 3) throw unavailable(); return 'done'; }, policy, deps);
  check(ok === 'done' && calls === 3 && sleeps.length === 2, 'retries 503 twice then succeeds (bounded)');
  check(sleeps[0] === 250 && sleeps[1] === 500, 'sleeps follow jittered exponential backoff', JSON.stringify(sleeps));

  calls = 0; let thrown: unknown;
  try { await withRetry(async () => { calls++; throw unavailable(); }, policy, deps); } catch (e) { thrown = e; }
  check(calls === 3 && thrown instanceof AiCallError && (thrown as AiCallError).kind === 'unavailable', 'gives up after maxRetries and rethrows the last error');

  calls = 0;
  try { await withRetry(async () => { calls++; throw new AiCallError('invalid_key', 'k', 401); }, policy, deps); } catch { /* expected */ }
  check(calls === 1, 'non-retryable errors (401) are attempted exactly once');

  calls = 0; clock = 0; sleeps.length = 0;
  try { await withRetry(async () => { calls++; throw new AiCallError('rate_limited', 'r', 429, 4000); }, { ...policy, deadlineMs: 3000 }, deps); } catch { /* expected */ }
  check(calls === 1 && sleeps.length === 0, 'does not wait/retry when the next wait would overrun the total deadline');

  let seenRemaining = -1; clock = 0;
  await withRetry(async (_a, remaining) => { seenRemaining = remaining; return 1; }, policy, deps);
  check(seenRemaining === 30000, 'fn receives remaining deadline budget');

  // --- concurrency gate ---
  const gate = new ConcurrencyGate(2, 1, 50);
  let running = 0; let peak = 0;
  const task = () => gate.run(async () => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 30)); running--; return 'ok'; });
  const results = await Promise.allSettled([task(), task(), task()]);
  check(peak === 2 && results.every((r) => r.status === 'fulfilled'), 'at most `max` calls run at once; the queued one runs afterwards');
  const full = new ConcurrencyGate(1, 0, 50);
  const hold = full.run(() => new Promise((r) => setTimeout(r, 60)));
  const rejected = await full.run(async () => 1).catch((e) => e);
  check(rejected instanceof AiCallError && rejected.kind === 'busy', 'full queue fails fast with a clear busy error');
  await hold;
  const slow = new ConcurrencyGate(1, 5, 20);
  const holdSlow = slow.run(() => new Promise((r) => setTimeout(r, 120)));
  const waited = await slow.run(async () => 1).catch((e) => e);
  check(waited instanceof AiCallError && waited.kind === 'busy' && slow.queued === 0, 'a waiter that waits too long gets busy and leaves the queue');
  await holdSlow;
  check(gate.inFlight === 0, 'slots are always released');

  // --- circuit breaker ---
  let t = 0; const br = new CircuitBreaker(3, 1000, () => t);
  br.recordFailure(); br.recordFailure();
  check(br.state === 'closed', 'breaker stays closed below the threshold');
  br.recordFailure();
  let guardErr: unknown; try { br.guard(); } catch (e) { guardErr = e; }
  check(br.state === 'open' && guardErr instanceof AiCallError && (guardErr as AiCallError).kind === 'circuit_open', 'breaker opens after N consecutive failures and fails fast');
  t = 1500;
  check(br.state === 'half_open', 'breaker half-opens after cooldown');
  br.guard();
  let second: unknown; try { br.guard(); } catch (e) { second = e; }
  check(second instanceof AiCallError, 'only ONE probe is allowed while half-open');
  br.recordSuccess();
  check(br.state === 'closed', 'a successful probe closes the breaker');
  br.recordFailure(); br.recordFailure(); br.recordFailure(); t = 3000; br.guard(); br.recordFailure();
  check(br.state === 'open', 'a failed probe re-opens the breaker');

  // --- mapWithConcurrency ---
  let active = 0; let maxActive = 0;
  const mapped = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => { active++; maxActive = Math.max(maxActive, active); await new Promise((r) => setTimeout(r, 5)); active--; return n * 10; });
  check(maxActive === 2 && mapped.join(',') === '10,20,30,40,50,60', 'mapWithConcurrency bounds parallelism and preserves order');

  // --- text completeness ---
  const para = 'First complete paragraph about linked lists and nodes.\n\nSecond complete paragraph about pointers and traversal.\n\nThird paragraph that gets cut off in the mid';
  const tp = trimToCompleteSection(para);
  check(tp.trimmed && tp.text.endsWith('traversal.') && !tp.text.includes('Third'), 'truncated reply is cut back to the last complete paragraph');
  const oneParaCut = trimToCompleteSection('A stack is LIFO. You push and pop at the top. Queues are different because the second sentence was cut off aro');
  check(oneParaCut.trimmed && oneParaCut.text.endsWith('top.'), 'falls back to the last complete sentence');
  const bn = trimToCompleteSection('লিংকড লিস্ট হলো একটি ডেটা স্ট্রাকচার। এতে নোড থাকে। প্রতিটি নোডে পরবর্তী নোডের ঠিকানা থাকে এবং শেষ নো');
  check(bn.trimmed && bn.text.endsWith('থাকে।'), 'Bengali danda (।) is recognised as a sentence end');
  const fence = trimToCompleteSection('Here is the idea.\n\n```java\nclass A {\n  int x;');
  check(!fence.text.includes('```') && fence.text.endsWith('idea.'), 'an unclosed code fence is removed');
  const complete = trimToCompleteSection('Everything here is complete.');
  check(!complete.trimmed && complete.text === 'Everything here is complete.', 'complete text is returned untouched');
  check(wantsBangla('Explain Linked List in Bangla with a simple example.') && wantsBangla('লিংকড লিস্ট কী?') && !wantsBangla('What is a stack?') && wantsBangla('explain in bengali'), 'Bangla request detection (keyword and script)');

  // --- logger privacy ---
  const captured: string[] = [];
  const origLog = console.log; console.log = (s: string) => { captured.push(String(s)); };
  process.env.LOG_IN_TESTS = 'true'; const origNode = process.env.NODE_ENV; process.env.NODE_ENV = 'development'; process.env.XAI_API_KEY = 'gsk_SECRET_logger_test_key';
  logEvent('info', 'ai.call', { requestId: 'abc', message: 'my private question', reply: 'private reply', email: 'a@b.c', note: 'contains gsk_SECRET_logger_test_key inside', uid: hashId('user-123') });
  console.log = origLog; process.env.NODE_ENV = origNode; delete process.env.LOG_IN_TESTS;
  const line = captured[0] || '';
  check(!line.includes('private') && !line.includes('a@b.c') && !line.includes('gsk_SECRET_logger_test_key') && line.includes('[REDACTED]') && line.includes('"requestId":"abc"'), 'logger drops message/reply/email fields and redacts secrets');
  check(!line.includes('user-123') && hashId('user-123')!.length === 10, 'student identity is logged only as a short hash');
}

main()
  .catch((e) => { failed++; console.log('FAIL: unexpected exception', e); })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed (reliability)`);
    if (failed > 0) process.exit(1);
  });
