/**
 * OPTIONAL Groq -> Gemini fallback (llm.service callLlm), with MOCKS ONLY. A global fetch stub answers for two fake hosts and throws for
 * every other URL, so no real Groq or Gemini request is possible. Keys are fake strings; the verification record is a temporary file.
 * Run: npx tsx tests/geminiFallback.test.ts
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

// ---- environment BEFORE importing the services (some values are read at module load) -----------------------------------------
const VERIFY_FILE = path.join(os.tmpdir(), `gemini-verification-test-${process.pid}.json`);
Object.assign(process.env, {
  LLM_PROVIDER: 'xai', XAI_API_KEY: 'fake-groq-key-for-tests', XAI_BASE_URL: 'http://groq.mock.invalid/v1', XAI_MODEL: 'mock-groq',
  GEMINI_API_KEY: 'fake-gemini-key-for-tests', GEMINI_MODEL: 'mock-gemini', GEMINI_BASE_URL: 'http://gemini.mock.invalid/v1beta', GEMINI_VERIFICATION_FILE: VERIFY_FILE,
  GROQ_RPM_LIMIT: '0', GROQ_BREAKER_FAILURES: '100000', GEMINI_BREAKER_FAILURES: '100000', GEMINI_MAX_CONCURRENT: '4', GEMINI_MAX_QUEUE: '50',
  ADAPTIVE_PROVIDER: '',   // code default (the owner's .env selects groq; this suite tests the default routing)
  GEMINI_RPM_LIMIT: '0',   // provider-wide Gemini budget off here: this suite measures the fallback's own budget (GEMINI_FALLBACK_RPM_LIMIT)
  LOG_LEVEL: 'silent',
});
for (const k of ['GEMINI_FALLBACK_ENABLED', 'GEMINI_FALLBACK_TASKS', 'GEMINI_FALLBACK_RPM_LIMIT', 'GEMINI_FALLBACK_MIN_MS', 'GEMINI_ADVISOR_ENABLED']) delete process.env[k];

type Mode = { status?: number; body?: unknown; throwNetwork?: boolean; delayMs?: number; hang?: boolean };
const calls = { groq: 0, gemini: 0, other: [] as string[] };
const sent = { geminiBodies: [] as any[], geminiHeaders: [] as Record<string, string>[] };
let groqMode: Mode = { status: 200 }; let geminiMode: Mode = { status: 200 };
let groqText = '{"earnedScore": 4, "matchedConcepts": ["a"], "feedback": "groq ok"}';
let geminiText = '{"earnedScore": 3, "matchedConcepts": ["b"], "feedback": "gemini ok"}';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
async function answer(m: Mode, ok: () => Response, signal?: AbortSignal | null): Promise<Response> {
  if (m.hang) return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  if (m.delayMs) await new Promise((r) => setTimeout(r, m.delayMs));
  if (m.throwNetwork) throw new TypeError('fetch failed (mock network down)');
  if (m.status && m.status !== 200) return json(m.status, m.body ?? { error: 'mock failure' });
  return ok();
}
(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('http://groq.mock.invalid/')) { calls.groq++; return answer(groqMode, () => json(200, { choices: [{ message: { content: groqText }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), init?.signal); }
  if (u.startsWith('http://gemini.mock.invalid/')) {
    calls.gemini++; sent.geminiBodies.push(JSON.parse(String(init?.body ?? '{}'))); sent.geminiHeaders.push(Object.fromEntries(Object.entries((init?.headers as any) ?? {})));
    return answer(geminiMode, () => json(200, { candidates: [{ content: { parts: [{ text: geminiText }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4 } }), init?.signal);
  }
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
const llm = require('../src/services/llm.service') as typeof import('../src/services/llm.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const gem = require('../src/services/geminiClient') as typeof import('../src/services/geminiClient');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const advisor = require('../src/services/advisor.service') as typeof import('../src/services/advisor.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { AiCallError } = require('../src/services/aiReliability') as typeof import('../src/services/aiReliability');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { groqTransport, groqGradingProvider } = require('../src/services/v2/groqTransport') as typeof import('../src/services/v2/groqTransport');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + (extra ? '  ' + extra : '')); } };
console.log = () => undefined; console.warn = () => undefined; console.error = () => undefined;
const reset = (g: Mode, m: Mode) => { groqMode = g; geminiMode = m; calls.groq = 0; calls.gemini = 0; sent.geminiBodies.length = 0; sent.geminiHeaders.length = 0; };
const enable = (tasks: string, extra: Record<string, string> = {}) => { Object.assign(process.env, { GEMINI_FALLBACK_ENABLED: 'true', GEMINI_FALLBACK_TASKS: tasks, GEMINI_FALLBACK_RPM_LIMIT: '1000' }, extra); };
const disable = () => { delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS; delete process.env.GEMINI_FALLBACK_RPM_LIMIT; };
const verify = (model = 'mock-gemini', ok = true) => fs.writeFileSync(VERIFY_FILE, JSON.stringify({ ok, model, verifiedAt: '2026-11-09T00:00:00Z' }));
const unverify = () => { try { fs.unlinkSync(VERIFY_FILE); } catch { /* none */ } };
const SA = { question: 'Explain why BFS finds shortest paths in an unweighted graph.', studentAnswer: 'It explores level by level.', expectedConcepts: ['level by level', 'first visit'], maxScore: 5 };
const chatInput = { course: 'DSA', topic: 'Graphs', mastery: 40, learningPath: ['Graphs'], message: 'What is BFS?', history: [{ role: 'user' as const, content: 'hi' }, { role: 'assistant' as const, content: 'hello' }] };

(async () => {
  // ================= defaults: nothing changes
  unverify(); disable();
  reset({ status: 200 }, { status: 200 });
  let r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'groq' && r.source === 'llm' && r.earnedScore === 4 && calls.groq === 1 && calls.gemini === 0, 'DEFAULT: Groq success - graded by Groq, Gemini never called, source stays "llm"');
  reset({ status: 429 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && r.source === 'fallback' && calls.gemini === 0, 'DEFAULT (fallback OFF): Groq 429 -> the existing failure result (caller applies keyword grading); Gemini never called');
  verify(); reset({ status: 503 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'DEFAULT: even with a verified Gemini model, nothing calls Gemini while GEMINI_FALLBACK_ENABLED is unset');
  check(llm.geminiFallbackDecision('short_answer_eval', new AiCallError('rate_limited', 'x'), 0).use === false, 'DEFAULT: the decision function says "disabled"');

  // ================= enabled for short-answer grading
  enable('short_answer_eval');
  reset({ status: 200 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'groq' && calls.gemini === 0, 'ENABLED: Groq success - Gemini is never called');
  reset({ status: 429 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'gemini' && r.source === 'llm' && r.earnedScore === 3 && calls.groq === 1 && calls.gemini === 1, 'ENABLED: Groq rate limit (429) -> graded by Gemini, recorded as provider "gemini"', JSON.stringify({ r, calls }));
  const body = sent.geminiBodies[0];
  check(body?.generationConfig?.responseMimeType === 'application/json' && /BFS/.test(JSON.stringify(body?.contents)) && body?.system_instruction?.parts?.[0]?.text?.length > 20, 'ENABLED: Gemini receives the SAME grading prompt in JSON mode');
  check(!JSON.stringify(sent.geminiBodies).includes('fake-gemini-key-for-tests') && sent.geminiHeaders[0]?.['x-goog-api-key'] === 'fake-gemini-key-for-tests' && !JSON.stringify(sent.geminiBodies).includes('fake-groq-key'), 'SECURITY: the Gemini key travels only in its header (never in the body/URL); the Groq key is never sent to Gemini');
  reset({ status: 500 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'gemini', 'ENABLED: Groq server error (500) -> Gemini');
  reset({ status: 503 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'gemini', 'ENABLED: Groq unavailable (503) -> Gemini');
  reset({ throwNetwork: true }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'gemini', 'ENABLED: Groq network failure -> Gemini');
  for (const kind of ['timeout', 'busy', 'circuit_open', 'rate_limited', 'unavailable', 'server_error', 'network'] as const) {
    const d = llm.geminiFallbackDecision('short_answer_eval', new AiCallError(kind, 'x'), 1000);
    check(d.use === true, `ELIGIBLE: Groq "${kind}" allows the fallback`);
  }
  for (const kind of ['bad_response', 'truncated_json', 'bad_request', 'invalid_key', 'not_configured'] as const) {
    const d = llm.geminiFallbackDecision('short_answer_eval', new AiCallError(kind, 'x'), 1000);
    check(d.use === false && (d as any).reason === 'not_eligible', `NOT ELIGIBLE: Groq "${kind}" never triggers Gemini (no second opinion on a Groq answer / rejected request)`);
  }
  check((llm.geminiFallbackDecision('short_answer_eval', new Error('plain'), 0) as any).reason === 'not_eligible', 'NOT ELIGIBLE: an unknown error type never triggers Gemini');

  // ================= a valid but "undesirable" Groq answer is never re-asked
  groqText = '{"earnedScore": 0, "matchedConcepts": [], "feedback": "no marks"}';
  reset({ status: 200 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(r.success && r.provider === 'groq' && r.earnedScore === 0 && calls.gemini === 0, 'NEVER RE-ASKED: a valid Groq grade of 0 is kept; Gemini is not consulted for a second opinion');
  groqText = '';
  reset({ status: 200 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'NEVER RE-ASKED: an empty/invalid Groq reply (bad_response) does not trigger Gemini; the keyword fallback applies');
  groqText = '{"earnedScore": 4, "matchedConcepts": ["a"], "feedback": "groq ok"}';
  reset({ status: 401 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'NEVER RE-ASKED: a rejected Groq key (401) does not silently switch providers');

  // ================= Gemini failure / both down
  reset({ status: 429 }, { status: 500 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && r.source === 'fallback' && calls.gemini === 1, 'BOTH DOWN: Groq 429 + Gemini 500 -> the same failure result as today (caller keyword-grades)');
  reset({ status: 503 }, { status: 200 });
  geminiText = 'not json at all';
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 1, 'GEMINI BAD OUTPUT: unparseable Gemini JSON goes through the SAME validation and falls back to keyword grading');
  geminiText = '{"earnedScore": 99, "matchedConcepts": [], "feedback": "too many"}';
  reset({ status: 503 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success, 'SAFEGUARD: a Gemini score above the maximum is rejected (a grading failure, not a guessed or clamped mark) exactly like a Groq score');
  geminiText = '{"earnedScore": 3, "matchedConcepts": ["b"], "feedback": "gemini ok"}';
  reset({ status: 503 }, { status: 200, body: { candidates: [{ content: { parts: [{ text: '{"earnedScore": 2' }] }, finishReason: 'MAX_TOKENS' }] } });
  geminiMode = { status: 200 }; const saveText = geminiText; geminiText = '{"earnedScore": 2';
  r = await llm.evaluateShortAnswer(SA);
  geminiText = saveText;
  check(!r.success, 'SAFEGUARD: a cut-off (invalid) Gemini grade is never used as a score');

  // ================= gating: verification, configuration, tasks
  unverify(); reset({ status: 429 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'UNVERIFIED: without a verification record Gemini is never called, even when enabled');
  verify('some-other-model'); reset({ status: 429 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'UNVERIFIED: a record for a DIFFERENT model does not count');
  verify('mock-gemini', false); reset({ status: 429 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'UNVERIFIED: a failed verification record does not count');
  verify();
  const savedKey = process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY; reset({ status: 429 }, { status: 200 });
  r = await llm.evaluateShortAnswer(SA);
  check(!r.success && calls.gemini === 0, 'NOT CONFIGURED: without GEMINI_API_KEY nothing is attempted');
  process.env.GEMINI_API_KEY = savedKey;
  // per-task selection
  reset({ status: 503 }, { status: 200 });
  const c1 = await llm.chat(chatInput);
  check(!c1.success && calls.gemini === 0, 'PER TASK: chat is NOT listed -> chat never calls Gemini (existing "temporarily unavailable" reply)');
  enable('short_answer_eval,personalize,analyze,advisor_fallback,nonsense');
  check([...llm.geminiFallbackTasks()].join(',') === 'short_answer_eval', 'PER TASK: unsupported/unknown task names in GEMINI_FALLBACK_TASKS are ignored', [...llm.geminiFallbackTasks()].join(','));
  reset({ status: 503 }, { status: 200 });
  const p = await llm.personalize({ course: 'DSA', learningPath: ['Graphs'], weakTopics: [], studyTimeMinutes: 30 } as any);
  check(!p.success && calls.gemini === 0, 'PER TASK: personalize can never use Gemini, even if listed');
  reset({ status: 503 }, { status: 200 });
  const a = await llm.analyzeProgress({ course: 'DSA', topics: [], activityThisWeekMinutes: 0 });
  check(!a.success && calls.gemini === 0, 'PER TASK: progress analysis can never use Gemini, even if listed');

  // ================= chat (when selected): history mapping
  enable('chat');
  reset({ status: 429 }, { status: 200 }); geminiText = 'BFS explores the graph level by level.';
  const c2 = await llm.chat(chatInput);
  check(c2.success && c2.provider === 'gemini' && c2.source === 'llm' && /level by level/.test(c2.reply), 'CHAT: Groq 429 -> Gemini answers, labelled provider "gemini"', JSON.stringify(c2).slice(0, 200));
  const roles = (sent.geminiBodies.at(-1)?.contents ?? []).map((c: any) => c.role).join(',');
  check(roles === 'user,model,user', 'CHAT: the conversation history is sent with Gemini roles (assistant -> model)', roles);
  check(!sent.geminiBodies.at(-1)?.generationConfig?.responseMimeType, 'CHAT: chat is not forced into JSON mode');
  reset({ status: 200 }, { status: 200 });
  const c3 = await llm.chat(chatInput);
  check(c3.success && c3.provider === 'groq' && calls.gemini === 0, 'CHAT: Groq success -> Gemini not called');
  geminiText = '{"earnedScore": 3, "matchedConcepts": ["b"], "feedback": "gemini ok"}';

  // ================= deadlines
  enable('short_answer_eval');
  check((llm.geminiFallbackDecision('short_answer_eval', new AiCallError('timeout', 'x'), 19000) as any).reason === 'no_time', 'DEADLINE: when Groq used up the 20 s grading deadline (19 s gone), Gemini is skipped (no_time)');
  check(llm.geminiFallbackDecision('short_answer_eval', new AiCallError('timeout', 'x'), 15000).use === true && (llm.geminiFallbackDecision('short_answer_eval', new AiCallError('timeout', 'x'), 15000) as any).remainingMs === 5000, 'DEADLINE: after a 15 s Groq timeout Gemini gets only the 5 s left (total stays within the original 20 s)');
  const t0 = Date.now();
  geminiMode = { hang: true };
  const err = await gem.callGemini({ system: 's', user: 'u', maxTokens: 10, attemptTimeoutMs: 300, policy: { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1, deadlineMs: 300 } }).then(() => null, (e) => e);
  check(err instanceof AiCallError && err.kind === 'timeout' && Date.now() - t0 < 2500, 'DEADLINE: Gemini honours the per-call time limit it is given (aborted after ~0.3 s)', String(err?.kind) + ' ' + (Date.now() - t0) + 'ms');
  geminiMode = { status: 200 };

  // ================= budget + concurrency
  enable('short_answer_eval', { GEMINI_FALLBACK_RPM_LIMIT: '5' });
  reset({ status: 429 }, { status: 200, delayMs: 100 });
  const many = await Promise.all(Array.from({ length: 20 }, (_, i) => llm.evaluateShortAnswer({ ...SA, studentAnswer: `${SA.studentAnswer} (student ${i})` })));   // distinct answers: identical in-flight requests are now shared
  const byGemini = many.filter((x) => x.success && x.provider === 'gemini').length, failedSafe = many.filter((x) => !x.success && x.source === 'fallback').length;
  check(calls.gemini === 5 && byGemini === 5 && failedSafe === 15, 'BUDGET: 20 concurrent gradings with Groq rate-limited -> exactly 5 Gemini calls (GEMINI_FALLBACK_RPM_LIMIT=5); the other 15 get the existing keyword path', JSON.stringify({ gem: calls.gemini, byGemini, failedSafe }));
  check(llm.groqRpm.limit === 0, 'GROQ UNCHANGED: the Groq per-minute limiter is untouched by the Gemini settings');

  // ================= newer exam grading worker transport (rubric_grade)
  enable('rubric_grade');
  geminiText = '{"criteria":[{"id":"c1","awarded":2,"evidence":"level by level"}],"confidence":0.9}';
  reset({ status: 429 }, { status: 200 });
  const tr = await groqTransport('system', 'user', 600);
  check(tr.provider === 'gemini' && calls.gemini === 1, 'WORKER TRANSPORT: rubric grading falls back to Gemini when "rubric_grade" is selected and reports provider "gemini"');
  const gr = await groqGradingProvider.grade({ questionStem: 'Q', rubric: [{ id: 'c1', text: 'explains levels', marks: 2 }] as any, answer: 'level by level', maxMarks: 2 });
  check(gr.provider === 'gemini' && gr.judgement.criteria[0].awarded === 2, 'WORKER PROVIDER: the parsed judgement carries the actual provider for the GradingEvent record');
  enable('short_answer_eval');
  reset({ status: 429 }, { status: 200 });
  const tr2 = await groqTransport('system', 'user', 600).then(() => null, (e) => e);
  check(tr2 && tr2.kind === 'rate_limit' && calls.gemini === 0, 'WORKER TRANSPORT: when rubric_grade is NOT selected the queue sees the same Groq rate-limit error as today (its own retry/backoff applies)');
  reset({ status: 200 }, { status: 200 }); groqText = '{"criteria":[{"id":"c1","awarded":1,"evidence":"x"}],"confidence":0.8}';
  const tr3 = await groqTransport('system', 'user', 600);
  check(tr3.provider === 'groq', 'WORKER TRANSPORT: normal Groq grading reports provider "groq"');

  // ================= Advisor unchanged
  delete process.env.GEMINI_ADVISOR_ENABLED;
  check((advisor.advisorGate() as any).reason === 'flag_off', 'ADVISOR UNCHANGED: still off without GEMINI_ADVISOR_ENABLED (fallback settings do not enable it)');
  process.env.GEMINI_ADVISOR_ENABLED = 'true';
  check(advisor.advisorGate().ready === true && advisor.verificationFilePath() === VERIFY_FILE && advisor.readVerification()?.model === 'mock-gemini', 'ADVISOR UNCHANGED: same verification file and rules (shared helper)');
  unverify();
  check((advisor.advisorGate() as any).reason === 'unverified', 'ADVISOR UNCHANGED: unverified model keeps it disabled');
  delete process.env.GEMINI_ADVISOR_ENABLED;

  check(calls.other.length === 0, 'NO REAL NETWORK: no request left the two mock hosts', calls.other.join(', '));
  console.info(`\n${passed} passed, ${failed} failed (optional Groq -> Gemini fallback, mocks only)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack || e.message)); process.exit(1); });
