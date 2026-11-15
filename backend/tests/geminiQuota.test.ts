/**
 * Gemini FREE TIER safeguards (mocks only; NO real Gemini request is ever made):
 *   1. the daily request budget (default, limit, Pacific-day rollover, persistence, mock endpoints not counted);
 *   2. callGemini: counts every real request, stops at the limit, stops at once on a DAILY-quota HTTP 429, keeps per-minute 429 as a small retry;
 *   3. the Final Test grader: quota -> teacher at once, a few rate-limit waits -> teacher, local waits unchanged, the gate refuses when exhausted;
 *   4. scripts/verifyGemini.ts and scripts/gradingEvalReal.ts refuse before ANY request without --confirm-free-tier-project (and the gold set
 *      refuses a plan that does not fit today's budget). Children run with a fetch blocker preloaded, so even a bug cannot reach the network.
 * Run: npx tsx tests/geminiQuota.test.ts
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';

process.env.DATABASE_URL = 'postgresql://eval:eval@127.0.0.1:1/eval_none';
process.env.GEMINI_API_KEY = 'fake-key-for-mock-only';
process.env.GEMINI_MODEL = 'quota-test-model';
process.env.GEMINI_RPM_LIMIT = '0';
delete process.env.GEMINI_BASE_URL;                                  // the REAL host name, so the budget counts (fetch is stubbed below)
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-quota-'));
process.env.GEMINI_DAILY_FILE = path.join(TMP, 'daily.json');
process.env.GEMINI_VERIFICATION_FILE = path.join(TMP, 'verification.json');
process.env.FINAL_TEST_GRADING_PROVIDER = 'gemini';
process.env.GEMINI_BREAKER_FAILURES = '1000';

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + '  ' + extra); } };

// ---- the only network function in this process is this stub ----
const realFetch = globalThis.fetch;
let fetchCalls = 0; let nextReply: () => { status: number; body: unknown; headers?: Record<string, string> } = () => ({ status: 200, body: {} });
const okBody = { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 } };
globalThis.fetch = (async (url: any) => {
  const u = String(url);
  if (!u.startsWith('https://generativelanguage.googleapis.com/')) throw new Error('UNEXPECTED REAL NETWORK TARGET: ' + u);   // never reached by a real socket: this stub is the only fetch
  fetchCalls++;
  const r = nextReply();
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', ...(r.headers ?? {}) } });
}) as typeof fetch;

const reset = () => { try { fs.unlinkSync(process.env.GEMINI_DAILY_FILE as string); } catch { /* none */ } fetchCalls = 0; };

(async () => {
  const budget = await import('../src/services/geminiDailyBudget');
  const { callGemini } = await import('../src/services/geminiClient');
  const { AiCallError } = await import('../src/services/aiReliability');

  // ---------------------------------------------------------------- 1. the budget module
  delete process.env.GEMINI_DAILY_REQUEST_LIMIT;
  check(budget.geminiDailyLimit() === 100, 'BUDGET: the default daily limit is 100 (a small pilot)');
  for (const bad of ['0', '-5', 'abc', '1.5', '']) { process.env.GEMINI_DAILY_REQUEST_LIMIT = bad; if (budget.geminiDailyLimit() !== 100) check(false, 'BUDGET: bad value falls back to the default: ' + bad); }
  check(true, 'BUDGET: zero, negative, fractional, non-numeric and empty values fall back to the default (the limit cannot be switched off)');
  process.env.GEMINI_DAILY_REQUEST_LIMIT = '3';
  check(budget.geminiDailyLimit() === 3, 'BUDGET: a configured limit is used');

  reset();
  const t0 = Date.parse('2026-11-12T07:59:00Z');                    // 23:59 Pacific on 11 November
  check(budget.pacificDay(t0) === '2026-11-11' && budget.pacificDay(Date.parse('2026-11-12T08:01:00Z')) === '2026-11-12', 'BUDGET: the day changes at midnight Pacific time, not at UTC midnight');
  check(budget.takeGeminiDaily(t0) && budget.takeGeminiDaily(t0) && budget.takeGeminiDaily(t0), 'BUDGET: three requests are allowed');
  check(!budget.takeGeminiDaily(t0) && budget.geminiDailyUsed(t0) === 3 && budget.geminiDailyExhausted(t0), 'BUDGET: the fourth is refused and not counted; exhausted');
  budget.resetGeminiDailyMemory();
  check(budget.geminiDailyExhausted(t0) && JSON.parse(fs.readFileSync(process.env.GEMINI_DAILY_FILE as string, 'utf8')).count === 3, 'BUDGET: the count survives a restart (kept in a small file, no database)');
  const t1 = Date.parse('2026-11-12T08:01:00Z');
  check(!budget.geminiDailyExhausted(t1) && budget.geminiDailyRemaining(t1) === 3 && budget.takeGeminiDaily(t1), 'BUDGET: a new Pacific day starts at zero');
  reset(); budget.resetGeminiDailyMemory();
  budget.markGeminiDailyExhausted(t0);
  check(budget.geminiDailyExhausted(t0) && !budget.takeGeminiDaily(t0), 'BUDGET: "Google says the daily quota is gone" stops everything for the rest of the day');
  check(budget.isDailyQuota429('{"error":{"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}') && budget.isDailyQuota429('You exceeded your current daily quota')
    && !budget.isDailyQuota429('{"error":{"message":"Resource has been exhausted (e.g. check quota)."}}') && !budget.isDailyQuota429('quotaId: GenerateRequestsPerMinutePerProjectPerModel-FreeTier'), 'BUDGET: a daily-quota 429 is told apart from a per-minute one');
  reset(); budget.resetGeminiDailyMemory();
  const saved = process.env.GEMINI_BASE_URL; process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9/v1beta';
  for (let i = 0; i < 10; i++) budget.takeGeminiDaily();
  check(budget.geminiDailyUsed() === 0 && !budget.geminiDailyExhausted() && !budget.isRealGeminiEndpoint(), 'BUDGET: a mock / proxy endpoint is never counted (it uses no Free Tier quota)');
  if (saved === undefined) delete process.env.GEMINI_BASE_URL; else process.env.GEMINI_BASE_URL = saved;

  // ---------------------------------------------------------------- 2. callGemini
  reset(); budget.resetGeminiDailyMemory(); process.env.GEMINI_DAILY_REQUEST_LIMIT = '3';
  const req = { system: 's', user: 'u', maxTokens: 50, policy: { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1, deadlineMs: 5000 } };
  nextReply = () => ({ status: 200, body: okBody });
  for (let i = 0; i < 3; i++) await callGemini(req);
  check(fetchCalls === 3 && budget.geminiDailyUsed() === 3, 'CLIENT: every real request is counted (3 sent, 3 counted)');
  let err: any = null; try { await callGemini(req); } catch (e) { err = e; }
  check(err instanceof AiCallError && err.kind === 'quota_exhausted' && !err.retryable && fetchCalls === 3, 'CLIENT: at the limit nothing is sent (still 3 requests) and the error is quota_exhausted, not retryable');

  reset(); budget.resetGeminiDailyMemory(); process.env.GEMINI_DAILY_REQUEST_LIMIT = '50';
  nextReply = () => ({ status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } } });
  err = null; try { await callGemini({ ...req, policy: { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 1, deadlineMs: 5000 } }); } catch (e) { err = e; }
  check(err?.kind === 'quota_exhausted' && fetchCalls === 1, 'HTTP 429 DAILY: stops immediately (1 request even though 3 retries were allowed)', `calls=${fetchCalls} kind=${err?.kind}`);
  err = null; const before = fetchCalls; try { await callGemini(req); } catch (e) { err = e; }
  check(err?.kind === 'quota_exhausted' && fetchCalls === before && budget.geminiDailyExhausted(), 'HTTP 429 DAILY: no further request is sent for the rest of the day');

  reset(); budget.resetGeminiDailyMemory();
  nextReply = () => ({ status: 429, body: { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).' } }, headers: { 'retry-after': '0' } });
  err = null; try { await callGemini({ ...req, policy: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 1, deadlineMs: 5000 } }); } catch (e) { err = e; }
  check(err?.kind === 'rate_limited' && fetchCalls === 3 && !budget.geminiDailyExhausted(), 'HTTP 429 per-minute: only the few allowed retries (3 requests), then rate_limited; the day is not marked exhausted', `calls=${fetchCalls} kind=${err?.kind}`);

  // ---------------------------------------------------------------- 3. the Final Test grader
  const { gradeOneAnswer, finalTestGeminiGate } = await import('../src/services/finalTestGrading.service');
  const { newPendingGrading } = await import('../src/services/finalTestGradingCore');
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'gradingEval', 'cases.json'), 'utf8'));
  const q0 = data.questions[0];
  const served: any = { id: 'q1', questionType: q0.questionType, question: q0.stem, subtopic: null, maxScore: q0.marks, rubric: q0.rubric, reference: { modelAnswer: q0.modelAnswer } };
  const now = '2026-11-11T10:00:00.000Z';
  const throwing = (kind: any, retryAfterMs?: number) => (async () => { throw new AiCallError(kind, 'mock ' + kind, kind === 'rate_limited' ? 429 : undefined, retryAfterMs); }) as any;
  let prev = newPendingGrading(q0.marks, now);

  let out = await gradeOneAnswer(served, 'an answer', prev, { call: throwing('quota_exhausted'), nowMs: () => Date.parse(now) });
  check(out.kind === 'final' && out.grading.state === 'NEEDS_REVIEW' && out.grading.reviewReasons.includes('QUOTA_EXHAUSTED') && out.grading.awarded === null, 'GRADER: a quota error sends the answer to a teacher at once (QUOTA_EXHAUSTED), no mark invented');

  for (let i = 1; i <= 3; i++) {
    out = await gradeOneAnswer(served, 'an answer', prev, { call: throwing('rate_limited', 1000), nowMs: () => Date.parse(now) });
    check(out.kind === 'retry' && out.grading.rateLimitRetries === i && out.grading.attempts === 0, `GRADER: rate-limit wait ${i} of 3 is a retry (does not use a real failure attempt)`);
    if (out.kind === 'retry') prev = out.grading;
  }
  out = await gradeOneAnswer(served, 'an answer', prev, { call: throwing('rate_limited', 1000), nowMs: () => Date.parse(now) });
  check(out.kind === 'final' && out.grading.state === 'NEEDS_REVIEW' && out.grading.reviewReasons.includes('RATE_LIMITED'), 'GRADER: the 4th rate limit stops retrying and goes to a teacher (RATE_LIMITED)');

  process.env.FINAL_TEST_GRADING_MAX_RATE_LIMIT_RETRIES = '0';
  out = await gradeOneAnswer(served, 'an answer', newPendingGrading(q0.marks, now), { call: throwing('rate_limited'), nowMs: () => Date.parse(now) });
  check(out.kind === 'final' && out.grading.reviewReasons.includes('RATE_LIMITED'), 'GRADER: the retry count is configurable (0 = straight to a teacher)');
  delete process.env.FINAL_TEST_GRADING_MAX_RATE_LIMIT_RETRIES;

  out = await gradeOneAnswer(served, 'an answer', newPendingGrading(q0.marks, now), { call: throwing('busy'), nowMs: () => Date.parse(now) });
  check(out.kind === 'retry' && (out.grading.rateLimitRetries ?? 0) === 0, 'GRADER: a LOCAL wait (busy: nothing was sent) is unchanged and does not count as a rate limit');
  out = await gradeOneAnswer(served, 'an answer', newPendingGrading(q0.marks, now), { call: throwing('timeout'), nowMs: () => Date.parse(now) });
  check(out.kind === 'retry' && out.grading.attempts === 1, 'GRADER: a real failure still uses an attempt exactly as before (3 attempts, then a teacher)');

  fs.writeFileSync(process.env.GEMINI_VERIFICATION_FILE as string, JSON.stringify({ ok: true, model: 'quota-test-model', verifiedAt: now }));
  reset(); budget.resetGeminiDailyMemory(); process.env.GEMINI_DAILY_REQUEST_LIMIT = '2';
  check(finalTestGeminiGate().ready === true, 'GATE: ready with budget left');
  budget.takeGeminiDaily(); budget.takeGeminiDaily();
  const g = finalTestGeminiGate();
  check(!g.ready && g.reason === 'quota_exhausted', 'GATE: refuses (quota_exhausted) once the day\'s budget is used up, so queued answers go to a teacher without another request');
  process.env.FINAL_TEST_GRADING_PROVIDER = 'review_only';
  check(!finalTestGeminiGate().ready, 'GATE: review_only still never uses Gemini');
  process.env.FINAL_TEST_GRADING_PROVIDER = 'gemini';

  // ---------------------------------------------------------------- 4. scripts refuse before any request
  const blocker = path.join(TMP, 'blockFetch.cjs'); const marker = path.join(TMP, 'FETCH_WAS_CALLED');
  fs.writeFileSync(blocker, `const fs=require('fs');globalThis.fetch=async()=>{fs.writeFileSync(${JSON.stringify(marker)},'x');throw new Error('network blocked by the test');};`);
  const run = (script: string, args: string[], extraEnv: Record<string, string> = {}) => new Promise<{ code: number | null; out: string }>((resolve) => {
    const env: Record<string, string | undefined> = { ...process.env, ...extraEnv, NODE_OPTIONS: `--require ${blocker}`, LOG_LEVEL: 'silent' }; delete env.GEMINI_BASE_URL;
    const c = spawn(process.execPath, [require.resolve('tsx/cli'), path.join(__dirname, '..', 'scripts', script), ...args], { cwd: path.join(__dirname, '..'), env: env as NodeJS.ProcessEnv });
    let so = ''; c.stdout.on('data', (d) => (so += d)); c.stderr.on('data', (d) => (so += d));
    const k = setTimeout(() => c.kill(), 60000); c.on('close', (code) => { clearTimeout(k); resolve({ code, out: so }); });
  });
  let r = await run('verifyGemini.ts', []);
  check(r.code === 2 && /REFUSING/.test(r.out) && /--confirm-free-tier-project/.test(r.out) && /daily limit of 2/.test(r.out) && !fs.existsSync(marker), 'VERIFY SCRIPT: refuses without --confirm-free-tier-project, before any request');
  check(!r.out.includes('fake-key-for-mock-only'), 'VERIFY SCRIPT: the key is not printed');
  reset();                                                          // a clean daily file for the gold-set checks
  const today = new Date().toISOString().slice(0, 10);
  const gold = ['--provider=gemini', `--approved-by-owner=${today}`, '--approved-calls=88', '--confirm-gemini-model=quota-test-model'];
  r = await run('gradingEvalReal.ts', gold, { GEMINI_DAILY_REQUEST_LIMIT: '100' });
  check(r.code === 2 && /--confirm-free-tier-project is required/.test(r.out) && !fs.existsSync(marker), 'GOLD SET: refuses without --confirm-free-tier-project, before any request', r.out);
  r = await run('gradingEvalReal.ts', [...gold, '--confirm-free-tier-project'], { GEMINI_DAILY_REQUEST_LIMIT: '50' });
  check(r.code === 2 && /needs 88 requests but only 50 remain/.test(r.out) && !fs.existsSync(marker), 'GOLD SET: the quota check refuses a plan that does not fit today\'s budget (88 needed, 50 left)', r.out);
  r = await run('gradingEvalReal.ts', []);
  check(r.code === 0 && /Free Tier daily budget: limit/.test(r.out) && /NOT RUN/.test(r.out) && !fs.existsSync(marker), 'GOLD SET: the plan print shows the daily budget and calls nothing', r.out);
  check(!fs.existsSync(marker), 'NETWORK: no child process ever tried to reach the network');

  globalThis.fetch = realFetch;
  fs.rmSync(TMP, { recursive: true, force: true });
  console.info(`\n${passed} passed, ${failed} failed (Gemini Free Tier safeguards, mocks only)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
