/**
 * TOPIC FINAL TEST grading with the optional Groq -> Gemini fallback, end to end on the real Express app + `minova_test`, MOCKS ONLY.
 * Groq and Gemini are fake hosts inside a fetch stub; any other external URL throws. Checks: the actual grader is recorded per answer
 * ('gemini' / 'keyword'), 'source' keeps its historical values, and results stored BEFORE this change (no provider field) still load.
 * Run: npx tsx tests/geminiFallbackExam.test.ts
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import './integration/testEnv';
const VERIFY_FILE = path.join(os.tmpdir(), `gemini-verification-exam-${process.pid}.json`);
Object.assign(process.env, {
  FINAL_TEST_SOURCE: 'bank', FINAL_TEST_DURATION_MODE: 'complexity', FINAL_TEST_BUFFER_PERCENT: '10',
  LLM_PROVIDER: 'xai', XAI_API_KEY: 'fake-groq-key-for-tests', XAI_BASE_URL: 'http://groq.mock.invalid/v1', XAI_MODEL: 'mock-groq',
  GEMINI_API_KEY: 'fake-gemini-key-for-tests', GEMINI_MODEL: 'mock-gemini', GEMINI_BASE_URL: 'http://gemini.mock.invalid/v1beta', GEMINI_VERIFICATION_FILE: VERIFY_FILE,
  GROQ_RPM_LIMIT: '0', GROQ_BREAKER_FAILURES: '100000', GEMINI_BREAKER_FAILURES: '100000',
  GEMINI_FALLBACK_ENABLED: 'true', GEMINI_FALLBACK_TASKS: 'short_answer_eval', GEMINI_FALLBACK_RPM_LIMIT: '100',
});
delete process.env.TIMED_ASSESSMENT_ENABLED;
fs.writeFileSync(VERIFY_FILE, JSON.stringify({ ok: true, model: 'mock-gemini', verifiedAt: '2026-11-09T00:00:00Z' }));
let geminiStatus = 200; const calls = { groq: 0, gemini: 0, other: [] as string[] };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('http://groq.mock.invalid/')) { calls.groq++; return reply(429, { error: 'rate limited (mock)' }); }
  if (u.startsWith('http://gemini.mock.invalid/')) { calls.gemini++; return geminiStatus === 200 ? reply(200, { candidates: [{ content: { parts: [{ text: '{"earnedScore": 1, "matchedConcepts": ["alpha1"], "feedback": "graded by mock gemini"}' }] }, finishReason: 'STOP' }] }) : reply(geminiStatus, { error: 'mock' }); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../src/services/examConfig.service') as typeof import('../src/services/examConfig.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prismaSql } = require('../src/services/v2/sql') as typeof import('../src/services/v2/sql');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const qb = require('../src/services/v2/questionBank.service') as typeof import('../src/services/v2/questionBank.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fx = require('./v2/fixtures') as typeof import('./v2/fixtures');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.error = () => undefined; console.warn = () => undefined;
let base = '';
async function api(method: string, p: string, token: string, body?: unknown) {
  const res = await realFetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'connected to minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sql = prismaSql(prisma as any);
  const course = await prisma.course.create({ data: { code: 'GFX', name: 'Gemini fallback course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Graphs' } });
  for (const [type, n] of [['PROBLEM_SOLVING', 5], ['SHORT_ANSWER', 5]] as const) for (let i = 0; i < n; i++) {
    const marks = type === 'PROBLEM_SOLVING' ? 5 : 2;
    const c = await qb.createQuestion(sql, fx.dev1, { courseId: course.id, topicId: topic.id, subtopic: ['BFS', 'DFS', 'Paths'][i % 3], questionType: type, stem: `Graphs ${type} ${i}: explain and justify your reasoning carefully.`, difficulty: 'HARD', marks, expectedMinutes: type === 'PROBLEM_SOLVING' ? 10 : 3, rubric: fx.rubricForMarks(marks) });
    await qb.verifyVersion(sql, fx.dev2, c.versionId, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); await qb.setOutline(sql, fx.dev2, c.versionId, 'IN_OUTLINE', 'Week 3'); await qb.publishVersion(sql, fx.dev2, c.versionId);
  }
  const student = async (tag: string) => {
    const u = await prisma.user.create({ data: { name: tag, studentId: 'GF' + tag, email: `${tag}@gf.test`, passwordHash: 'x' } });
    for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 60]] as const) await prisma.assessmentAttempt.create({ data: { userId: u.id, courseId: course.id, topicId: topic.id, difficulty: d, questionIds: [], servedQuestions: [], status: 'completed', score: p / 10, maxScore: 10, percentage: p, completedAt: new Date() } });
    return { id: u.id, token: signToken({ userId: u.id, email: u.email }) };
  };
  const runAttempt = async (tag: string) => {
    const s = await student(tag);
    const st = await api('POST', `/api/topics/${topic.id}/exam/start`, s.token, {});
    const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: st.json.attemptId } });
    const served = a.servedQuestions as any[];
    const answered = served.filter((q) => q.questionType !== 'MCQ').slice(0, 2);
    for (const q of answered) await api('PUT', `/api/exam-attempts/${a.id}/answer`, s.token, { questionId: q.id, answerText: 'alpha1 is explained here' });
    const sub = await api('POST', `/api/exam-attempts/${a.id}/submit`, s.token, {});
    for (let i = 0; i < 40; i++) { const x = await prisma.examAttempt.findUniqueOrThrow({ where: { id: a.id } }); if (x.status === 'completed') break; await new Promise((r) => setTimeout(r, 250)); }
    const done = await prisma.examAttempt.findUniqueOrThrow({ where: { id: a.id } });
    return { s, a: done, served, answered, sub };
  };

  // 1. Groq rate-limited, Gemini healthy -> answered questions graded by Gemini
  const r1 = await runAttempt('one');
  const res1 = r1.a.results as any;
  check(r1.sub.status < 300 && r1.a.status === 'completed', 'SUBMIT: the Final Test submits normally while Groq is rate-limited', String(r1.sub.status));
  check(r1.answered.every((q) => res1[q.id]?.provider === 'gemini' && res1[q.id]?.source === 'llm' && res1[q.id]?.earned === 1), 'RECORD: each answered question is stored with provider "gemini" and the historical source value "llm"', JSON.stringify(r1.answered.map((q) => res1[q.id])));
  const unanswered = r1.served.filter((q) => !r1.answered.includes(q) && q.questionType !== 'MCQ');
  check(unanswered.every((q) => res1[q.id] && res1[q.id].provider === undefined && res1[q.id].earned === 0), 'RECORD: an unanswered question has no provider (nothing was graded) and earns 0');

  // 2. both providers down -> keyword grading, recorded as such
  geminiStatus = 503;
  const r2 = await runAttempt('two');
  const res2 = r2.a.results as any;
  // (new rule) a keyword estimate is not an official mark: the attempt is SAVED as pending_regrade (answers kept, no attempt used) instead of completing; the estimate is still recorded as provider "keyword" / source "fallback"
  check(r2.a.status === 'pending_regrade' && r2.answered.every((q) => res2[q.id]?.provider === 'keyword' && res2[q.id]?.source === 'fallback' && /keyword/i.test(res2[q.id]?.feedback || '')), 'BOTH DOWN: the attempt is held as pending_regrade (not completed); answers are keyword-estimated and recorded as provider "keyword" / source "fallback"', JSON.stringify(r2.answered.map((q) => res2[q.id])));

  // 3. historical compatibility: a result stored before this change (no provider) still loads for the student
  const legacy = Object.fromEntries(Object.entries(res1).map(([k, v]: [string, any]) => { const { provider: _p, ...rest } = v || {}; return [k, rest]; }));
  await prisma.examAttempt.update({ where: { id: r1.a.id }, data: { results: legacy } });
  const view = await api('GET', `/api/exam-attempts/${r1.a.id}/result`, r1.s.token);
  const review = await api('GET', `/api/exam-attempts/${r1.a.id}/review`, r1.s.token);
  check(view.status === 200 && [200, 403].includes(review.status), 'HISTORY: an older result without the provider field still loads (result 200; review follows its own release rules)', `${view.status}/${review.status}`);
  const fresh = await api('GET', `/api/exam-attempts/${r2.a.id}/result`, r2.s.token);
  check(fresh.status === 200 && !JSON.stringify(fresh.json).includes('fake-'), 'RESULT: the new result loads and never contains a key');

  check(calls.other.length === 0, 'NO REAL NETWORK: no request left the mock hosts', calls.other.join(', '));
  try { fs.unlinkSync(VERIFY_FILE); } catch { /* none */ }
  server.close(); await prisma.$disconnect();
  console.info(`\n${passed} passed, ${failed} failed (Final Test grading with the optional Gemini fallback, mocks, minova_test)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack || e.message)); process.exit(1); });
