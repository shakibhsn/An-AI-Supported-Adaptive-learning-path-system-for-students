/**
 * The NEWER exam grading worker (DB queue) with the optional Groq -> Gemini fallback, MOCKS ONLY, in an in-memory PostgreSQL.
 * Proves it works WITHOUT a migration: the job keeps its existing columns (source 'LLM'); the actual provider is written into the existing
 * JSON detail of the GradingEvent row. Groq and Gemini are fake hosts; every other URL throws, so no real request is possible.
 * Run: PGLITE_DIR=<dir> npx tsx tests/v2/geminiFallbackWorker.db.test.ts
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const VERIFY_FILE = path.join(os.tmpdir(), `gemini-verification-worker-${process.pid}.json`);
Object.assign(process.env, {
  LLM_PROVIDER: 'xai', XAI_API_KEY: 'fake-groq-key-for-tests', XAI_BASE_URL: 'http://groq.mock.invalid/v1', XAI_MODEL: 'mock-groq',
  GEMINI_API_KEY: 'fake-gemini-key-for-tests', GEMINI_MODEL: 'mock-gemini', GEMINI_BASE_URL: 'http://gemini.mock.invalid/v1beta', GEMINI_VERIFICATION_FILE: VERIFY_FILE,
  GROQ_RPM_LIMIT: '0', GROQ_BREAKER_FAILURES: '100000', GEMINI_BREAKER_FAILURES: '100000', LOG_LEVEL: 'silent',
});
for (const k of ['GEMINI_FALLBACK_ENABLED', 'GEMINI_FALLBACK_TASKS', 'GEMINI_FALLBACK_RPM_LIMIT']) delete process.env[k];
fs.writeFileSync(VERIFY_FILE, JSON.stringify({ ok: true, model: 'mock-gemini', verifiedAt: '2026-11-09T00:00:00Z' }));

let groqStatus = 429; const calls = { groq: 0, gemini: 0, other: [] as string[] };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const judgement = '{"criteria":[{"id":"c1","awarded":2,"evidence":"alpha1"},{"id":"c2","awarded":2,"evidence":"alpha2"},{"id":"c3","awarded":1,"evidence":"alpha3"}],"confidence":0.95}';
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('http://groq.mock.invalid/')) { calls.groq++; return groqStatus === 200 ? reply(200, { choices: [{ message: { content: judgement }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 20 } }) : reply(groqStatus, { error: 'mock' }); }
  if (u.startsWith('http://gemini.mock.invalid/')) { calls.gemini++; return reply(200, { candidates: [{ content: { parts: [{ text: judgement }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 18 } }); }
  if (!/^https?:\/\//.test(u)) return realFetch(url as any, init);   // PGlite may load local assets
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { check, withDb } = require('./harness') as typeof import('./harness');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { FULL_ANSWER, fakeClock, seedPublished, testCfg } = require('./fixtures') as typeof import('./fixtures');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const W = require('../../src/services/v2/gradingWorker.service') as typeof import('../../src/services/v2/gradingWorker.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { groqGradingProvider } = require('../../src/services/v2/groqTransport') as typeof import('../../src/services/v2/groqTransport');

withDb('newer grading worker with the optional Gemini fallback (mocks, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const seeded = await seedPublished(sql, 'c1', ['t1'], 3, 0, 'gf');
  const [v1, v2, v3] = seeded.byType.PROBLEM_SOLVING;
  const clock = fakeClock(); const cfg = testCfg();
  const mkAttempt = (id: string) => raw.query(`INSERT INTO "CourseExamAttempt"(id,"userId","courseId","isDevTest",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ($1,'u1','c1',true,'grading', now() + interval '1 hour','{}','[]',now())`, [id]);
  const job = async (attempt: string) => (await sql.query<any>(`SELECT id,status,source,"awardedMarks"::float m FROM "AnswerGradingJob" WHERE "courseAttemptId"=$1`, [attempt]))[0];
  const events = async (jobId: string) => sql.query<any>(`SELECT event, detail FROM "GradingEvent" WHERE "jobId"=$1 ORDER BY at, id`, [jobId]);

  // 1. fallback OFF: Groq rate-limited -> exactly today's behaviour (retry scheduled, Gemini never called)
  await mkAttempt('A0'); await W.enqueueJobs(sql, 'COURSE', 'A0', [{ questionVersionId: v1, answerText: FULL_ANSWER, maxMarks: 5 }], cfg, clock.now);
  let s = await W.runOnce(sql, W.makeWorkerDeps(cfg, groqGradingProvider, { clock: clock.now, rand: () => 0.5 }));
  let j = await job('A0');
  check(s.retry === 1 && j.status === 'QUEUED' && calls.gemini === 0, 'OFF: Groq 429 -> the job is re-queued with backoff as before; Gemini never called', JSON.stringify({ s, j, calls }));

  // 2. fallback ON for rubric_grade: Groq rate-limited -> Gemini grades, job DONE, provider recorded in the event JSON
  Object.assign(process.env, { GEMINI_FALLBACK_ENABLED: 'true', GEMINI_FALLBACK_TASKS: 'rubric_grade', GEMINI_FALLBACK_RPM_LIMIT: '100' });
  await mkAttempt('A1'); await W.enqueueJobs(sql, 'COURSE', 'A1', [{ questionVersionId: v2, answerText: FULL_ANSWER, maxMarks: 5 }], cfg, clock.now);
  calls.gemini = 0;
  s = await W.runOnce(sql, W.makeWorkerDeps(cfg, groqGradingProvider, { clock: clock.now, rand: () => 0.5 }));
  j = await job('A1');
  const ev = await events(j.id);
  const done = ev.find((e: any) => e.event === 'DONE' || e.event === 'NEEDS_REVIEW');
  check(['DONE', 'NEEDS_REVIEW'].includes(j.status) && ["LLM", "HYBRID"].includes(j.source) && calls.gemini >= 1, 'ON: Groq 429 -> Gemini grades the queued answer; the job keeps its existing source values (LLM/HYBRID; no new column or constraint)', JSON.stringify({ j, calls }));
  check(done?.detail?.provider === 'gemini', 'ON: the actual provider "gemini" is recorded in the existing GradingEvent JSON detail', JSON.stringify(done));
  check(ev.find((e: any) => e.event === 'CALL')?.detail?.provider === 'groq', 'ON: the CALL event still names the configured primary provider (groq)');

  // 3. Groq healthy -> Groq grades, provider "groq"
  groqStatus = 200; calls.gemini = 0;
  await mkAttempt('A2'); await W.enqueueJobs(sql, 'COURSE', 'A2', [{ questionVersionId: v3, answerText: FULL_ANSWER, maxMarks: 5 }], cfg, clock.now);
  await W.runOnce(sql, W.makeWorkerDeps(cfg, groqGradingProvider, { clock: clock.now, rand: () => 0.5 }));
  j = await job('A2');
  check((await events(j.id)).find((e: any) => e.event === 'DONE' || e.event === 'NEEDS_REVIEW')?.detail?.provider === 'groq' && calls.gemini === 0, 'Groq healthy -> graded by Groq (provider "groq"), Gemini not called');

  // 4. historical rows (no provider in detail) still read fine
  const old = await sql.query<any>(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='RETRY_SCHEDULED' AND (detail->>'provider') IS NULL`);
  check(old[0].n >= 1 && (await W.attemptProgress(sql, 'COURSE', 'A0')).pending >= 0, 'HISTORY: earlier events without a provider field remain valid and readable');
  check(calls.other.length === 0, 'NO REAL NETWORK: no request left the mock hosts', calls.other.join(', '));
  try { fs.unlinkSync(VERIFY_FILE); } catch { /* none */ }
});
