/**
 * Provider-wide Gemini request budget (GEMINI_RPM_LIMIT): every Gemini feature shares it; when it is used up a call fails fast as 'busy'
 * WITHOUT a network request. Mock host only. Run: npx tsx tests/geminiRpm.test.ts
 */
Object.assign(process.env, { GEMINI_API_KEY: 'fake-gemini-key-for-tests', GEMINI_MODEL: 'mock-gemini', GEMINI_BASE_URL: 'http://gemini.mock.invalid/v1beta', GEMINI_RPM_LIMIT: '3', GEMINI_BREAKER_FAILURES: '1000', LOG_LEVEL: 'silent' });
let net = 0; const other: string[] = [];
(globalThis as any).fetch = async (url: string) => {
  if (String(url).startsWith('http://gemini.mock.invalid/')) { net++; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] }), { status: 200 }); }
  other.push(String(url)); throw new Error('REAL NETWORK BLOCKED IN TESTS');
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { callGemini, geminiRpm } = require('../src/services/geminiClient') as typeof import('../src/services/geminiClient');
let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.warn = () => undefined;
(async () => {
  check(geminiRpm.limit === 3, 'GEMINI_RPM_LIMIT is read from the environment (3)');
  const out = await Promise.all(Array.from({ length: 5 }, () => callGemini({ system: 's', user: 'u', maxTokens: 5 }).then(() => 'ok', (e) => e.kind)));
  check(out.filter((x) => x === 'ok').length === 3 && out.filter((x) => x === 'busy').length === 2 && net === 3, 'BUDGET: 5 calls in one minute with a limit of 3 -> 3 reach Gemini, 2 fail fast as "busy" with no network request', JSON.stringify({ out, net }));
  check(other.length === 0, 'NO REAL NETWORK');
  console.info(`\n${passed} passed, ${failed} failed (provider-wide Gemini request budget)`);
  process.exit(failed ? 1 : 0);
})();
