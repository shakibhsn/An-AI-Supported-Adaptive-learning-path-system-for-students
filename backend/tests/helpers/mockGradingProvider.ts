/**
 * Test helper: a MOCK AI grader. Installs a global fetch stub that answers the fake Groq host (https://groq.mock/, set by integration/testEnv)
 * with a valid grading reply whose score equals the deterministic keyword rubric (matched expected concepts / total * maxScore).
 * Older suites relied on the keyword fallback producing an official score; since a keyword estimate is now only PROVISIONAL, they use this instead,
 * so their scoring expectations stay exactly the same. No real provider is ever contacted. Other URLs pass through untouched.
 *
 * Import AFTER './integration/testEnv'.
 */
if (process.env.GROQ_RPM_LIMIT === undefined) process.env.GROQ_RPM_LIMIT = '0';   // the mock has no quota; the limiter has its own tests
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { keywordFallbackScore } = require('../../src/services/assessment.service') as typeof import('../../src/services/assessment.service');

const realFetch = globalThis.fetch;
export const mockGrader = { calls: 0, down: false };

globalThis.fetch = (async (input: any, init?: any) => {
  const u = typeof input === 'string' ? input : input?.url ?? String(input);
  if (!u.startsWith('https://groq.mock/')) return realFetch(input, init);
  mockGrader.calls++;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (mockGrader.down) return json(503, { error: { message: 'unavailable' } });
  let req: any = {}; try { req = JSON.parse(String(init?.body ?? '{}')); } catch { /* */ }
  const user = String(req.messages?.[1]?.content ?? '{}');
  let q: any = {}; try { q = JSON.parse(user); } catch { /* */ }
  if (typeof q.studentAnswer !== 'string') return json(200, { choices: [{ message: { content: 'Mock reply.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } });
  const k = keywordFallbackScore(q.studentAnswer, q.expectedConcepts || [], q.maxScore);
  return json(200, { choices: [{ message: { content: JSON.stringify({ earnedScore: k.earned, matchedConcepts: k.matchedConcepts, feedback: 'Mock AI feedback.' }) }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 20 } });
}) as typeof fetch;
