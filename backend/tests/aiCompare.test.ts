/**
 * Reliability tests for the dev-only comparison transport. `fetch` is stubbed
 * ONLY to simulate failure modes (bad key, 429, timeout, malformed body) and
 * to inspect what would be sent; no real API is called and none of the
 * product code is faked. Run with: npm test
 */

import { runProvider, runComparison, redactSecrets, getProviderStatus, CompareRequest } from '../src/services/aiCompare.service';
import { weightedScore, emptyScores } from '../scripts/aiCompareScoring';
import { buildRequest, buildUserMessage, ComparisonCase } from './aiCompare/buildPrompt';

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}

const FAKE_GROQ_KEY = 'gsk_test_SECRET_groq_key_123456';
const FAKE_GEMINI_KEY = 'AIza_test_SECRET_gemini_key_654321';
const req: CompareRequest = { system: 'sys', history: [{ role: 'user', content: 'q1' }, { role: 'assistant', content: 'a1' }], user: 'q2', maxTokens: 500, temperature: 0.4 };

const realFetch = globalThis.fetch;
type Handler = (url: string, init: RequestInit) => Promise<Response> | Response;
function stubFetch(h: Handler) { (globalThis as { fetch: unknown }).fetch = async (url: string, init: RequestInit) => h(String(url), init); }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const groqOk = () => json(200, { choices: [{ message: { content: 'groq answer' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 30, total_tokens: 40, completion_tokens_details: { reasoning_tokens: 12 } } });
const geminiOk = () => json(200, { candidates: [{ content: { parts: [{ text: 'gemini answer' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 20, thoughtsTokenCount: 5, totalTokenCount: 36 } });

async function main() {
  process.env.XAI_API_KEY = FAKE_GROQ_KEY;
  process.env.XAI_BASE_URL = 'https://groq.example/v1';
  process.env.XAI_MODEL = 'groq-model';
  process.env.GEMINI_API_KEY = FAKE_GEMINI_KEY;
  process.env.GEMINI_MODEL = 'gemini-test-model';
  process.env.GEMINI_BASE_URL = 'https://gemini.example/v1beta';
  delete process.env.GROQ_PRICE_INPUT_PER_M; delete process.env.GEMINI_PRICE_INPUT_PER_M;

  // --- request shape / key placement / identical inputs ---
  let groqBody: any; let geminiBody: any; let geminiUrl = ''; let geminiHeaders: any; let groqHeaders: any;
  stubFetch((url, init) => {
    if (url.startsWith('https://groq.example')) { groqBody = JSON.parse(String(init.body)); groqHeaders = init.headers; return groqOk(); }
    geminiBody = JSON.parse(String(init.body)); geminiUrl = url; geminiHeaders = init.headers; return geminiOk();
  });
  const both = await runComparison(req);
  check(both.every((r) => r.ok), 'both providers succeed on valid input');
  check(groqBody.messages.map((m: any) => m.content).join('|') === 'sys|q1|a1|q2', 'Groq receives system + shared history + user message in order');
  check(geminiBody.system_instruction.parts[0].text === 'sys' && geminiBody.contents.map((c: any) => c.parts[0].text).join('|') === 'q1|a1|q2', 'Gemini receives the identical system, history and user text');
  check(geminiBody.contents.map((c: any) => c.role).join(',') === 'user,model,user', 'Gemini history uses user/model roles');
  check(groqBody.max_tokens === geminiBody.generationConfig.maxOutputTokens && groqBody.temperature === geminiBody.generationConfig.temperature, 'same output cap and temperature sent to both');
  check(!geminiUrl.includes(FAKE_GEMINI_KEY) && geminiHeaders['x-goog-api-key'] === FAKE_GEMINI_KEY, 'Gemini key is sent in a header, never in the URL');
  check(groqHeaders.Authorization === `Bearer ${FAKE_GROQ_KEY}`, 'Groq key sent as bearer header');
  check(geminiUrl === 'https://gemini.example/v1beta/models/gemini-test-model:generateContent', 'Gemini REST endpoint shape');
  check(both[0].usage?.outputTokens === 18 && both[0].usage?.reasoningTokens === 12, 'Groq usage: reasoning tokens split out of completion tokens');
  check(both[1].usage?.outputTokens === 20 && both[1].usage?.reasoningTokens === 5, 'Gemini usage mapped (output excludes thoughts)');
  check(both.every((r) => r.estimatedCostUsd === null), 'cost is null (unavailable) when no prices are configured - never guessed');
  process.env.GEMINI_PRICE_INPUT_PER_M = '1'; process.env.GEMINI_PRICE_OUTPUT_PER_M = '2';
  const priced = await runProvider('gemini', req);
  check(priced.estimatedCostUsd !== null && Math.abs((priced.estimatedCostUsd as number) - (11 * 1 + 25 * 2) / 1e6) < 1e-12, 'cost computed only from operator-supplied prices (output + reasoning billed as output)');
  delete process.env.GEMINI_PRICE_INPUT_PER_M; delete process.env.GEMINI_PRICE_OUTPUT_PER_M;

  // --- isolation: one provider failing never affects the other, no fallback ---
  let geminiCalls = 0; let groqCalls = 0;
  stubFetch((url) => { if (url.startsWith('https://groq.example')) { groqCalls++; return json(500, { error: 'boom' }); } geminiCalls++; return geminiOk(); });
  const r1 = await runComparison(req);
  check(!r1[0].ok && r1[1].ok && r1[1].text === 'gemini answer', 'Groq failure does not break Gemini');
  check(groqCalls === 1 && geminiCalls === 1, 'no silent retry or provider switching on failure');
  stubFetch((url) => (url.startsWith('https://groq.example') ? groqOk() : json(503, { error: 'down' })));
  const r2 = await runComparison(req);
  check(r2[0].ok && !r2[1].ok, 'Gemini failure does not break Groq');

  // --- error classification ---
  stubFetch(() => json(401, { error: { message: 'bad key' } }));
  check((await runProvider('gemini', req)).errorKind === 'invalid_key', 'HTTP 401 -> invalid_key with an understandable message');
  stubFetch(() => json(400, { error: { message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }));
  check((await runProvider('gemini', req)).errorKind === 'invalid_key', 'Gemini HTTP 400 "API key not valid" -> invalid_key');
  stubFetch(() => json(429, { error: 'quota' }));
  const rl = await runProvider('groq', req);
  check(rl.errorKind === 'rate_limited' && /rate limited/i.test(rl.error ?? ''), 'HTTP 429 -> rate_limited');
  stubFetch(() => json(200, { choices: [] }));
  check((await runProvider('groq', req)).errorKind === 'bad_response', 'malformed Groq body -> bad_response');
  stubFetch(() => json(200, { candidates: [{ finishReason: 'SAFETY' }] }));
  check((await runProvider('gemini', req)).errorKind === 'bad_response', 'Gemini response with no text -> bad_response');
  stubFetch(() => { throw new Error('ECONNRESET'); });
  check((await runProvider('gemini', req)).errorKind === 'network', 'network error -> network');
  // A hung connection must end in a clean timeout result, not hang forever.
  process.env.COMPARE_TIMEOUT_MS = '80';
  stubFetch((_u, init) => new Promise<Response>((_res, rej) => { init.signal?.addEventListener('abort', () => rej(new Error('aborted'))); }));
  const t0 = Date.now();
  const to = await runProvider('gemini', req);
  check(to.errorKind === 'timeout' && Date.now() - t0 < 2000, 'hung request -> timeout result within the configured limit');
  // The timer must also cover the BODY read (production's callXai does not): headers arrive, body never finishes.
  stubFetch((_u, init) => {
    const body = new ReadableStream({ start(ctrl) { init.signal?.addEventListener('abort', () => ctrl.error(new Error('aborted'))); } });
    return new Response(body, { status: 200 });
  });
  const tb = await runProvider('groq', req);
  check(tb.errorKind === 'timeout', 'stalled response body ends in a timeout result (timer covers the body read)', `got ${tb.errorKind}`);
  delete process.env.COMPARE_TIMEOUT_MS;

  // --- truncation flag ---
  stubFetch(() => json(200, { candidates: [{ content: { parts: [{ text: 'cut' }] }, finishReason: 'MAX_TOKENS' }] }));
  check((await runProvider('gemini', req)).truncated === true, 'MAX_TOKENS marks the Gemini result truncated');
  stubFetch(() => json(200, { choices: [{ message: { content: 'cut' }, finish_reason: 'length' }] }));
  check((await runProvider('groq', req)).truncated === true, 'finish_reason=length marks the Groq result truncated');

  // --- secrets never appear in errors ---
  stubFetch(() => json(403, { error: `denied for key ${FAKE_GEMINI_KEY} and ${FAKE_GROQ_KEY}` }));
  const leak = await runProvider('gemini', req);
  check(!!leak.error && !leak.error.includes(FAKE_GEMINI_KEY) && !leak.error.includes(FAKE_GROQ_KEY), 'API keys echoed by an upstream error are redacted');
  check(!JSON.stringify(leak).includes(FAKE_GEMINI_KEY), 'serialised result contains no key');
  check(redactSecrets('https://x/y?key=abc123&z=1', []) === 'https://x/y?key=[REDACTED]&z=1', 'key= query parameters are scrubbed');
  const st = JSON.stringify(getProviderStatus());
  check(!st.includes(FAKE_GEMINI_KEY) && !st.includes(FAKE_GROQ_KEY), 'status endpoint payload contains no key');

  // --- not configured: explicit error, no fallback, no network call ---
  let called = false;
  stubFetch(() => { called = true; return geminiOk(); });
  delete process.env.GEMINI_API_KEY;
  const nk = await runProvider('gemini', req);
  check(!nk.ok && nk.errorKind === 'not_configured' && !called, 'missing GEMINI_API_KEY -> not_configured, no request made, no mock');
  process.env.GEMINI_API_KEY = FAKE_GEMINI_KEY; delete process.env.GEMINI_MODEL;
  const nm = await runProvider('gemini', req);
  check(!nm.ok && /GEMINI_MODEL/.test(nm.error ?? '') && !called, 'missing GEMINI_MODEL -> explicit error (no default model assumed)');
  check(getProviderStatus().gemini.configured === false, 'Gemini reports unconfigured without a model');

  // --- identical-input builder & scoring math ---
  const c: ComparisonCase = { id: 'X', title: 't', context: { course: 'DSA', topic: 'Stacks', mastery: 50, learningPath: ['Arrays', 'Stacks'] }, history: [], message: 'hi', reviewerChecks: [] };
  const a = buildRequest(c, { maxTokens: 100, temperature: 0.4 });
  const b = buildRequest(c, { maxTokens: 100, temperature: 0.4 });
  check(JSON.stringify(a) === JSON.stringify(b), 'buildRequest is deterministic (identical input for both providers)');
  check(buildUserMessage(c.context, 'hi').includes('do not invent one'), 'resource block tells the model there are no resources to cite');
  const full = { factual: 10, clarity: 10, usefulness: 10, bangla: 10, personalization: 10, instructions: 10, uncertainty: 10 };
  check(weightedScore(full) === 100, 'weights sum to 100');
  check(weightedScore({ ...emptyScores(), factual: 10 }) === 100 && weightedScore(emptyScores()) === null, 'null criteria are excluded and weights renormalised; nothing assessed -> null');
  check(weightedScore({ ...full, factual: 0 }) === 70, 'factual correctness carries 30% of the score');
  check(weightedScore({ ...full, factual: 11 }) === null, 'out-of-range score is rejected, not clamped');
}

main()
  .catch((e) => { failed++; console.log('FAIL: unexpected exception', e); })
  .finally(() => {
    (globalThis as { fetch: unknown }).fetch = realFetch;
    console.log(`\n${passed} passed, ${failed} failed (aiCompare)`);
    if (failed > 0) process.exit(1);
  });
