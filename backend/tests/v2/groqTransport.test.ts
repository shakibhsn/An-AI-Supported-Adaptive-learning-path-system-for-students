/** The real grading transport with a MOCKED fetch and a dummy key: no network, no quota. Run: npx tsx tests/v2/groqTransport.test.ts */
import { check, finish } from './harness';
process.env.XAI_API_KEY = 'DUMMY-KEY-FOR-TESTS-0123456789';
process.env.LLM_PROVIDER = 'xai';
import { groqGradingProvider, groqTransport, mapAiError } from '../../src/services/v2/groqTransport';
import { ProviderError } from '../../src/services/v2/gradingProvider';
import { AiCallError } from '../../src/services/aiReliability';
import { groqTpm } from '../../src/services/llm.service';
import { rubricForMarks } from './fixtures';

const realFetch = globalThis.fetch;
let calls: { url: string; body: any; auth: string }[] = [];
const respond = (status: number, body: unknown, headers: Record<string, string> = {}) => {
  globalThis.fetch = (async (url: any, init: any) => { calls.push({ url: String(url), body: JSON.parse(init.body), auth: init.headers.Authorization }); return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers }); }) as any;
};
const goodReply = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 500, completion_tokens: 120 } });
const logs: string[] = []; const origLog = console.log, origErr = console.error, origWarn = console.warn;
console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); }; console.error = console.log; console.warn = console.log;
const say = origLog;

(async () => {
  const judgement = '{"criteria":[{"id":"c1","awarded":2,"evidence":"alpha1"},{"id":"c2","awarded":2,"evidence":"alpha2"},{"id":"c3","awarded":1,"evidence":"alpha3"}],"confidence":0.9}';
  respond(200, goodReply(judgement), { 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-remaining-tokens': '7000' });
  const rubric = rubricForMarks(5);
  const g = await groqGradingProvider.grade({ questionStem: 'Explain alpha.', rubric, answer: 'alpha1 alpha2 alpha3', maxMarks: 5 });
  check(g.judgement.criteria.length === 3 && g.judgement.confidence === 0.9, 'a Groq-shaped reply is parsed into a judgement');
  check(g.tokens === 620, 'token usage (prompt + completion) is reported to the budget', String(g.tokens));
  check(g.headers?.limitTokens === 8000 && g.headers?.remainingTokens === 7000, 'per-minute token headers are surfaced for autotune');
  check(g.headers?.limitRequests === undefined, 'request-count headers are deliberately not interpreted');
  const sent = calls[0];
  check(sent.body.response_format?.type === 'json_object' && sent.body.messages[0].role === 'system' && /UNTRUSTED DATA/.test(sent.body.messages[0].content), 'the request asks for JSON and carries the injection-safe system prompt');
  check(sent.body.messages[1].content.includes('<student_answer>') && sent.body.max_tokens >= 600, 'the student answer is sent as quoted data with an output budget');
  check(sent.auth === 'Bearer DUMMY-KEY-FOR-TESTS-0123456789', 'the key is sent only in the Authorization header of the provider request');

  // a 429 with retry-after now pauses every provider call until it has passed (no retry storm); each check here is independent, so the pause is cleared
  const kind = async (status: number, body: unknown, headers: Record<string, string> = {}) => { calls = []; groqTpm.clearPause(); respond(status, body, headers); try { await groqTransport('s', 'u', 600); return 'no error'; } catch (e) { return `${(e as ProviderError).kind}${(e as ProviderError).retryAfterMs ? ':' + (e as ProviderError).retryAfterMs : ''}`; } };
  check((await kind(429, 'slow down', { 'retry-after': '7' })) === 'rate_limit:7000', 'HTTP 429 with retry-after 7 s becomes rate_limit with a 7000 ms wait');
  check((await kind(503, 'down')) === 'unavailable', 'HTTP 503 becomes unavailable');
  check((await kind(500, 'oops')) === 'unavailable', 'HTTP 500 becomes unavailable');
  check((await kind(401, 'bad key DUMMY-KEY-FOR-TESTS-0123456789')) === 'not_configured', 'HTTP 401 becomes not_configured (the answer goes to review, not retried forever)');
  check((await kind(200, { choices: [{ message: { content: '' }, finish_reason: 'stop' }] })) === 'bad_output', 'an empty reply becomes bad_output');
  check(calls.length === 1, 'the transport makes exactly one HTTP call per grading attempt (the queue owns retries)', String(calls.length));
  check(mapAiError(new AiCallError('busy', 'gate full')).kind === 'busy' && mapAiError(new AiCallError('timeout', 't')).kind === 'timeout' && mapAiError(new AiCallError('truncated_json', 'x')).kind === 'bad_output' && mapAiError(new AiCallError('not_configured', 'x')).kind === 'not_configured' && mapAiError(new Error('boom')).kind === 'unavailable', 'every shared error kind maps to a queue error kind');

  // not configured at all
  delete process.env.XAI_API_KEY; calls = []; respond(200, goodReply(judgement));
  let nk = ''; try { await groqTransport('s', 'u', 600); } catch (e) { nk = (e as ProviderError).kind; }
  check(nk === 'not_configured' && calls.length === 0, 'without a key no HTTP call is made and the kind is not_configured');
  process.env.XAI_API_KEY = 'DUMMY-KEY-FOR-TESTS-0123456789';
  // key never leaks
  const everything = logs.join('\n');
  check(!everything.includes('DUMMY-KEY-FOR-TESTS-0123456789'), 'the API key never appears in any log line or error message produced during these calls');
  globalThis.fetch = realFetch; console.log = origLog; console.error = origErr; console.warn = origWarn; void say;
  finish('Groq grading transport (mocked fetch)');
})();
