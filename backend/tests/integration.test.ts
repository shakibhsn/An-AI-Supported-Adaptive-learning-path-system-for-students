/**
 * Integration tests: the real Express app + the real `minova_test` PostgreSQL
 * database, with provider HTTP (Groq/Gemini) MOCKED. No API quota is used and
 * no dev/student data is touched (testEnv.ts hard-guards the database name).
 *
 * Run: npm run test:integration
 */

import './integration/testEnv';
// Every provider request (retries included) now counts against GROQ_RPM_LIMIT; this suite makes far more than 28 mock requests a minute and has no RPM
// assertions (the limiter has its own tests: reliability.test.ts, aiCapacity.test.ts).
if (process.env.GROQ_RPM_LIMIT === undefined) process.env.GROQ_RPM_LIMIT = '0';
import fs from 'fs';
import http from 'http';
import express from 'express';
import type { AddressInfo } from 'net';

// Loaded only AFTER testEnv has pointed the process at minova_test.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { dedupeSubmissions } = require('../src/middleware/idempotency.middleware') as typeof import('../src/middleware/idempotency.middleware');

// --- tiny harness -------------------------------------------------------------

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Capture structured logs so we can prove they contain no student text or secrets.
const logLines: string[] = [];
console.log = (...a: unknown[]) => { logLines.push(a.map(String).join(' ')); };
console.error = (...a: unknown[]) => { logLines.push(a.map(String).join(' ')); };

// --- provider mocks -----------------------------------------------------------

type Handler = (url: string, init: RequestInit, body: any) => Response | Promise<Response>;
const mocks: { groq: Handler | null; gemini: Handler | null } = { groq: null, gemini: null };
const groqCalls: any[] = [];
const geminiCalls: { body: any; headers: any; url: string }[] = [];
const realFetch = globalThis.fetch;
(globalThis as { fetch: unknown }).fetch = async (input: any, init: RequestInit = {}) => {
  const url = String(input);
  if (url.startsWith('https://groq.mock')) {
    const body = JSON.parse(String(init.body));
    groqCalls.push(body);
    if (!mocks.groq) throw new Error('unexpected Groq call');
    return mocks.groq(url, init, body);
  }
  if (url.startsWith('https://gemini.mock')) {
    const body = JSON.parse(String(init.body));
    geminiCalls.push({ body, headers: init.headers, url });
    if (!mocks.gemini) throw new Error('unexpected Gemini call');
    return mocks.gemini(url, init, body);
  }
  return realFetch(input, init);
};
const jsonRes = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const groqText = (text: string, finish = 'stop') => jsonRes(200, { choices: [{ message: { content: text }, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 50 } });
const geminiJson = (obj: unknown, finishReason = 'STOP') => jsonRes(200, { candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] }, finishReason }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 100 } });
const resetCalls = () => { groqCalls.length = 0; geminiCalls.length = 0; };

// --- app server + fixtures ----------------------------------------------------

let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await realFetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

let seq = 0;
async function newStudent(tag: string) {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `Test ${tag} ${n}`, studentId: `ITEST-${n}-${Date.now()}`, email: `itest-${n}-${Date.now()}@example.test`, passwordHash: 'not-a-real-hash' } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}

async function resetTestDb() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  return current_database;
}

async function main() {
  // ===== 0. database isolation guard =====
  const db = await resetTestDb();
  check(db === 'minova_test', `tests are connected to "${db}" (must be minova_test)`);
  check(new URL(process.env.DATABASE_URL as string).pathname.slice(1) === 'minova_test', 'DATABASE_URL in this process targets minova_test');

  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'ITEST', name: 'Integration Test Course' } });
  const topicLL = await prisma.topic.create({ data: { courseId: course.id, name: 'Linked Lists' } });
  const topicRec = await prisma.topic.create({ data: { courseId: course.id, name: 'Recursion' } });
  await prisma.topic.update({ where: { id: topicLL.id }, data: { prerequisiteTopicId: topicRec.id } });

  // ===== 1. health / existing routes unaffected =====
  const health = await api('GET', '/health', null);
  check(health.status === 200 && health.json?.status === 'healthy', 'GET /health still works');
  check(health.headers.get('x-request-id') !== null, 'every response carries an X-Request-Id');
  check((await api('GET', '/api/ai-compare/status', null)).status === 404, 'dev comparison route stays hidden (COMPARE_ENABLED unset)');

  // ===== 2. assessment: duplicate submit =====
  const A = await newStudent('A');
  const q1 = await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topicLL.id, question: 'MCQ q', options: [{ letter: 'A', text: 'x' }, { letter: 'B', text: 'y' }], correctAnswer: 'A', subtopic: 'Traversal', difficulty: 'EASY', questionType: 'MCQ' } });
  const q2 = await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topicLL.id, question: 'Short q', options: [], correctAnswer: '', subtopic: 'Insertion', difficulty: 'EASY', questionType: 'SHORT_ANSWER', expectedConcepts: ['node', 'pointer'] } });
  const served = [
    { id: q1.id, questionType: 'MCQ', question: 'MCQ q', subtopic: 'Traversal', options: [{ letter: 'A', text: 'x' }, { letter: 'B', text: 'y' }], correctAnswer: 'A', maxScore: 1 },
    { id: q2.id, questionType: 'SHORT_ANSWER', question: 'Short q', subtopic: 'Insertion', maxScore: 1 },
  ];
  const makeAttempt = (userId: string, servedQuestions: unknown = served) =>
    prisma.assessmentAttempt.create({ data: { userId, courseId: course.id, topicId: topicLL.id, difficulty: 'EASY', questionIds: [q1.id, q2.id], servedQuestions: servedQuestions as never, status: 'in_progress' } });
  const answers = [{ questionId: q1.id, selectedAnswer: 'A' }, { questionId: q2.id, answerText: 'A node holds data and a pointer to the next node' }];

  let evalCalls = 0;
  mocks.groq = async () => { evalCalls++; await sleep(400); return groqText('{"earnedScore":1,"matchedConcepts":["node","pointer"],"feedback":"Good."}'); };
  const attemptA = await makeAttempt(A.user.id);
  const [r1, r2] = await Promise.all([
    api('POST', `/api/assessment-attempts/${attemptA.id}/submit`, A.token, { answers }),
    api('POST', `/api/assessment-attempts/${attemptA.id}/submit`, A.token, { answers }),
  ]);
  const codes = [r1.status, r2.status].sort();
  check(codes[0] === 200 && codes[1] === 409, 'two simultaneous submits of one attempt: exactly one succeeds, the other gets 409', JSON.stringify(codes));
  check(evalCalls === 1, 'the AI grader was called once, not twice', `calls=${evalCalls}`);
  const masteryRows = await prisma.topicMastery.findMany({ where: { userId: A.user.id } });
  check(masteryRows.length === 1 && masteryRows[0].attempts === 1 && masteryRows[0].masteryPercentage === 100, 'mastery was blended exactly once (attempts=1, 100%)', JSON.stringify(masteryRows.map((m) => [m.attempts, m.masteryPercentage])));
  const doneAttempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptA.id } });
  check(doneAttempt?.status === 'completed' && doneAttempt.percentage === 100, 'attempt finalised once as completed');
  check((await api('POST', `/api/assessment-attempts/${attemptA.id}/submit`, A.token, { answers })).status === 409, 'a later resubmit of a completed attempt is rejected (409)');
  check((await prisma.learningPath.count({ where: { userId: A.user.id, status: 'active' } })) <= 1, 'at most one active learning path');

  // claim released when grading blows up (nothing half-written)
  const A2 = await newStudent('A2');
  const brokenAttempt = await makeAttempt(A2.user.id, null);
  const fail = await api('POST', `/api/assessment-attempts/${brokenAttempt.id}/submit`, A2.token, { answers });
  const afterFail = await prisma.assessmentAttempt.findUnique({ where: { id: brokenAttempt.id } });
  check(fail.status === 500 && !!fail.json?.requestId, 'a grading failure returns a safe 500 with a request id');
  check(afterFail?.status === 'in_progress' && afterFail.score === null && (await prisma.topicMastery.count({ where: { userId: A2.user.id } })) === 0, 'failed grading releases the claim and writes nothing (student can resubmit)');

  // ===== 3. student data isolation =====
  const B = await newStudent('B');
  const attemptOfA = await makeAttempt(A.user.id);
  const stolen = await api('POST', `/api/assessment-attempts/${attemptOfA.id}/submit`, B.token, { answers });
  check(stolen.status === 404 && (await prisma.assessmentAttempt.findUnique({ where: { id: attemptOfA.id } }))?.status === 'in_progress', "student B cannot submit student A's attempt (404, untouched)");

  // ===== 4. chat: truncation, Continue, history =====
  const C = await newStudent('C');
  const P1 = 'First paragraph is complete and explains the main idea of a linked list clearly.';
  const P2 = 'Second paragraph is also complete and gives a small worked example of the nodes.';
  const chatBody = (message: string, extra: object = {}) => ({ courseId: course.id, topic: 'Linked Lists', message, ...extra });

  resetCalls();
  mocks.groq = () => groqText(`${P1}\n\n${P2}\n\nThird paragraph that was cut o`, 'length');
  const t1 = await api('POST', '/api/ai/chat', C.token, chatBody('Explain linked list'));
  check(t1.json?.success === true && t1.json.truncated === true && t1.json.canContinue === true, 'a reply cut off by the token limit is flagged truncated + canContinue');
  check(t1.json?.reply?.endsWith('nodes.') && !t1.json.reply.includes('Third'), 'the cut-off reply is trimmed back to its last complete section');
  check(typeof t1.json?.interactionId === 'string' && !('error' in (t1.json ?? {})) && !!t1.json?.requestId, 'response has interactionId + requestId and no internal `error` field');
  check(groqCalls[0].max_tokens === 1400, 'English chat uses the 1,400-token budget (was 700)', `got ${groqCalls[0].max_tokens}`);
  const partialRow = await prisma.aIInteraction.findUnique({ where: { id: t1.json.interactionId } });
  check(partialRow?.interactionType === 'chat_partial' && partialRow.userId === C.user.id, "the partial reply is stored as 'chat_partial' for this student");

  resetCalls();
  mocks.groq = () => groqText('Here is the rest of the explanation, finished.');
  const cont = await api('POST', '/api/ai/chat', C.token, chatBody('', { continueInteractionId: t1.json.interactionId }));
  check(cont.status === 200 && cont.json?.success === true && cont.json.canContinue === false && cont.json.reply.includes('rest of the explanation'), 'Continue returns the remaining explanation and no further Continue');
  const contMsgs = groqCalls[0].messages;
  check(contMsgs.some((m: any) => m.role === 'user' && m.content === 'Explain linked list') && contMsgs.some((m: any) => m.role === 'assistant' && m.content.includes('Second paragraph')), 'Continue preserves conversation context (original question + the partial answer)');
  check(/continue your previous answer/i.test(contMsgs[contMsgs.length - 1].content), 'the continuation instruction is sent as the final user turn');
  check((await prisma.aIInteraction.findUnique({ where: { id: t1.json.interactionId } }))?.interactionType === 'chat_continued', 'the original partial is marked continued (Continue disappears)');
  const again = await api('POST', '/api/ai/chat', C.token, chatBody('', { continueInteractionId: t1.json.interactionId }));
  check(again.status === 409 && groqCalls.length === 1, 'continuing an already-continued reply is rejected with 409 and makes no API call');

  // concurrent double-click on Continue
  const C2 = await newStudent('C2');
  mocks.groq = () => groqText(`${P1}\n\n${P2}\n\nThird cut`, 'length');
  const t2 = await api('POST', '/api/ai/chat', C2.token, chatBody('Explain stacks'));
  resetCalls();
  mocks.groq = async () => { await sleep(300); return groqText('Finished the remaining part.'); };
  const [c1, c2] = await Promise.all([
    api('POST', '/api/ai/chat', C2.token, chatBody('', { continueInteractionId: t2.json.interactionId })),
    api('POST', '/api/ai/chat', C2.token, chatBody('', { continueInteractionId: t2.json.interactionId })),
  ]);
  check([c1.status, c2.status].sort().join() === '200,409' && groqCalls.length === 1, 'double-clicking Continue makes exactly ONE paid API call (the other gets 409)', JSON.stringify([c1.status, c2.status, groqCalls.length]));

  // failed continuation hands the Continue back
  const C3 = await newStudent('C3');
  mocks.groq = () => groqText(`${P1}\n\n${P2}\n\nThird cut`, 'length');
  const t3 = await api('POST', '/api/ai/chat', C3.token, chatBody('Explain queues'));
  mocks.groq = () => jsonRes(503, { error: { message: 'high demand' } });
  const failedCont = await api('POST', '/api/ai/chat', C3.token, chatBody('', { continueInteractionId: t3.json.interactionId }));
  check(failedCont.json?.source === 'fallback' && (await prisma.aIInteraction.findUnique({ where: { id: t3.json.interactionId } }))?.interactionType === 'chat_partial', 'if the continuation fails, the Continue claim is returned so the student can try again');

  // another student cannot continue it
  const D = await newStudent('D');
  resetCalls();
  const foreign = await api('POST', '/api/ai/chat', D.token, chatBody('', { continueInteractionId: t3.json.interactionId }));
  check(foreign.status === 409 && groqCalls.length === 0 && (await prisma.aIInteraction.findUnique({ where: { id: t3.json.interactionId } }))?.interactionType === 'chat_partial', "student D cannot continue student C's reply (409, no API call, row untouched)");

  // Bangla budget
  const E = await newStudent('E');
  resetCalls();
  mocks.groq = () => groqText('ঠিক আছে।');
  await api('POST', '/api/ai/chat', E.token, chatBody('লিংকড লিস্ট কী? বাংলায় বুঝিয়ে দাও'));
  await api('POST', '/api/ai/chat', E.token, chatBody('Explain linked list in Bangla'));
  check(groqCalls[0].max_tokens === 2000 && groqCalls[1].max_tokens === 2000, 'Bangla requests (script or keyword) get the larger 2,000-token budget');

  // follow-up context + isolation
  const F = await newStudent('F');
  mocks.groq = () => groqText('A stack is LIFO.');
  await api('POST', '/api/ai/chat', F.token, chatBody('What is a stack?'));
  resetCalls();
  mocks.groq = () => groqText('Used in undo and call stacks.');
  await api('POST', '/api/ai/chat', F.token, chatBody('Where is it used?'));
  const m = groqCalls[0].messages;
  check(m[1]?.role === 'user' && m[1].content === 'What is a stack?' && m[2]?.role === 'assistant' && m[2].content === 'A stack is LIFO.' && m[m.length - 1].content.includes('Where is it used?'), 'a follow-up carries the previous question and answer as conversation context');
  const G = await newStudent('G');
  resetCalls();
  await api('POST', '/api/ai/chat', G.token, chatBody('Where is it used?'));
  check(!JSON.stringify(groqCalls[0].messages).includes('What is a stack?'), "another student's conversation never appears in this student's context");

  // ===== 5. failure handling =====
  const H = await newStudent('H');
  resetCalls();
  mocks.groq = () => jsonRes(503, { error: { message: 'Provider-internal high demand detail', mockSecretDetail: 'xyz' } });
  const down = await api('POST', '/api/ai/chat', H.token, chatBody('hello'));
  check(down.status === 200 && down.json?.source === 'fallback' && down.json.errorCode === 'AI_UNAVAILABLE' && !!down.json.requestId, 'provider 503: the app returns a friendly fallback with a safe error code and request id');
  check(!('error' in down.json) && !down.text.includes('Provider-internal') && !down.text.includes('mock-groq'), 'raw provider error text never reaches the browser');
  check(groqCalls.length === 3, 'a persistent 503 is retried a bounded number of times (1 + 2 retries)', `calls=${groqCalls.length}`);

  const H2 = await newStudent('H2');
  resetCalls();
  let n429 = 0;
  mocks.groq = () => (++n429 === 1 ? jsonRes(429, { error: 'rate' }, { 'Retry-After': '1' }) : groqText('Recovered after the rate limit.'));
  const t0 = Date.now();
  const rl = await api('POST', '/api/ai/chat', H2.token, chatBody('hello'));
  check(rl.json?.source === 'llm' && rl.json.reply.includes('Recovered') && Date.now() - t0 >= 900, 'HTTP 429 is retried after honouring Retry-After and then succeeds');

  const H3 = await newStudent('H3');
  resetCalls();
  mocks.groq = () => jsonRes(401, { error: 'bad key' });
  const badKey = await api('POST', '/api/ai/chat', H3.token, chatBody('hello'));
  check(groqCalls.length === 1 && badKey.json?.source === 'fallback' && !badKey.text.includes('itest-groq-key'), 'an invalid-key error is not retried and never exposes the key');

  // privacy of logs so far
  const logs = logLines.join('\n');
  check(logs.includes('"event":"ai.call"') && logs.includes('"requestId"'), 'structured logs with request ids are produced');
  check(!logs.includes('Explain linked list') && !logs.includes('What is a stack?') && !logs.includes('Where is it used?'), 'logs contain no student message text');
  check(!logs.includes('itest-groq-key') && !logs.includes('itest-gemini-key'), 'logs contain no API keys');

  // circuit breaker: 5 consecutive health failures open it, then it recovers
  mocks.groq = () => jsonRes(503, { error: 'down' });
  for (let i = 0; i < 5; i++) { const s = await newStudent(`brk${i}`); await api('POST', '/api/ai/chat', s.token, chatBody('hi')); }
  resetCalls();
  const sOpen = await newStudent('brkOpen');
  const open = await api('POST', '/api/ai/chat', sOpen.token, chatBody('hi'));
  check(groqCalls.length === 0 && open.json?.errorCode === 'AI_BUSY', 'after repeated failures the breaker fails fast without calling the provider');
  await sleep(1700);
  mocks.groq = () => groqText('Back online.');
  const sProbe = await newStudent('brkProbe');
  const probe = await api('POST', '/api/ai/chat', sProbe.token, chatBody('hi'));
  check(probe.json?.source === 'llm', 'after the cooldown one probe succeeds and the breaker closes');

  // ===== 6. rate limiting per student =====
  const R = await newStudent('R');
  const S = await newStudent('S');
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await api('POST', '/api/ai/chat', R.token, {})).status); // invalid body -> 400, still counted
  check(statuses.slice(0, 5).every((s) => s === 400) && statuses[5] === 429, 'the AI limit is per student: the 6th request in a minute is throttled (429)', JSON.stringify(statuses));
  check((await api('POST', '/api/ai/chat', S.token, {})).status === 400, "another student is not affected by R's throttling (shared network/IP no longer shares one bucket)");

  // ===== 7. idempotent submits (diagnostic/practice/follow-up middleware) =====
  const mini = express();
  mini.use(express.json());
  let handled = 0; let failNext = false;
  mini.post('/submit', (req: any, _res, next) => { req.user = { userId: String(req.headers['x-user'] || 'u1'), email: 'x' }; next(); }, dedupeSubmissions(5000), async (req, res) => {
    handled++;
    await sleep(150);
    if (failNext) { failNext = false; return res.status(500).json({ error: 'boom' }); }
    return res.json({ ok: true, n: handled, echo: req.body.v });
  });
  const miniServer = http.createServer(mini);
  await new Promise<void>((r) => miniServer.listen(0, r));
  const miniBase = `http://127.0.0.1:${(miniServer.address() as AddressInfo).port}`;
  const post = (v: unknown, user = 'u1') => realFetch(`${miniBase}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-user': user }, body: JSON.stringify({ v }) });
  const [d1, d2] = await Promise.all([post(1), post(1)]);
  check([d1.status, d2.status].sort().join() === '200,409' && handled === 1, 'identical simultaneous submits run the handler once (the duplicate gets 409)', `handled=${handled}`);
  const replay = await post(1);
  check(replay.status === 200 && replay.headers.get('x-idempotent-replay') === 'true' && handled === 1, 'an identical resubmit within the window replays the first result and writes nothing');
  await post(2);
  check(handled === 2, 'a different payload is processed normally');
  await post(3, 'u2'); await post(3, 'u3');
  check(handled === 4, 'the same payload from a different student is not deduplicated');
  failNext = true; const bad = await post(9); const retry = await post(9);
  check(bad.status === 500 && retry.status === 200 && handled === 6, 'failed submissions are not remembered, so a genuine retry works');
  await new Promise<void>((r) => miniServer.close(() => r()));

  // ===== 8. AI Learning Advisor =====
  const verifyFile = process.env.GEMINI_VERIFICATION_FILE as string;
  const writeVerification = (model: string) => fs.writeFileSync(verifyFile, JSON.stringify({ ok: true, model, verifiedAt: new Date().toISOString() }));
  const validReport = {
    summary: 'Your Linked Lists mastery is 30% and Recursion is 25%.',
    priorityTopics: ['Recursion', 'Linked Lists', 'Totally Made Up Topic'],
    weakTopicRelationships: [{ topic: 'Linked Lists', relatedTopic: 'Recursion', explanation: 'Recursion is the prerequisite; see https://evil.example/x for more' }, { topic: 'Nope', relatedTopic: 'Recursion', explanation: 'invented' }],
    studyPlan: [{ topic: 'Recursion', activity: 'Trace factorial by hand', minutes: 20 }],
    encouragement: 'Keep going.',
  };
  async function advisorStudent(tag: string) {
    const st = await newStudent(tag);
    await prisma.topicMastery.create({ data: { userId: st.user.id, courseId: course.id, topicId: topicLL.id, masteryPercentage: 30, status: 'Weak/Critical' } });
    await prisma.topicMastery.create({ data: { userId: st.user.id, courseId: course.id, topicId: topicRec.id, masteryPercentage: 25, status: 'Weak/Critical' } });
    await prisma.practiceQuestionAttempt.create({ data: { userId: st.user.id, questionId: q1.id, topicId: topicLL.id, difficulty: 'EASY', isCorrect: false } });
    return st;
  }

  // gating: flag off / unverified / model mismatch
  const Vg = await advisorStudent('Vg'); // gating checks (own per-minute budget)
  const V = await advisorStudent('V');
  resetCalls();
  process.env.GEMINI_ADVISOR_ENABLED = 'false';
  let adv = await api('POST', '/api/ai/advisor', Vg.token, { courseId: course.id });
  check(adv.json?.enabled === false && adv.json.code === 'ADVISOR_DISABLED' && geminiCalls.length + groqCalls.length === 0, 'advisor is disabled by default (flag off): no provider is called');
  process.env.GEMINI_ADVISOR_ENABLED = 'true';
  if (fs.existsSync(verifyFile)) fs.unlinkSync(verifyFile);
  adv = await api('POST', '/api/ai/advisor', Vg.token, { courseId: course.id });
  check(adv.json?.enabled === false && geminiCalls.length + groqCalls.length === 0, 'advisor stays disabled until the model has been verified (no record)');
  writeVerification('some-other-model');
  adv = await api('POST', '/api/ai/advisor', Vg.token, { courseId: course.id });
  check(adv.json?.enabled === false && geminiCalls.length === 0, 'a verification record for a different model does not enable the advisor');
  writeVerification('mock-gemini');
  check((await api('GET', '/api/ai/advisor/status', Vg.token)).json?.enabled === true, 'advisor status becomes enabled once flag + verification match');

  // happy path
  const beforeMastery = JSON.stringify(await prisma.topicMastery.findMany({ where: { userId: V.user.id }, orderBy: { topicId: 'asc' } }));
  const beforePaths = await prisma.learningPath.count({ where: { userId: V.user.id } });
  const beforeAttempts = await prisma.assessmentAttempt.count({ where: { userId: V.user.id } });
  mocks.gemini = () => geminiJson(validReport);
  resetCalls();
  adv = await api('POST', '/api/ai/advisor', V.token, { courseId: course.id });
  check(adv.json?.success === true && adv.json.provider === 'gemini' && adv.json.fallback === false && !adv.json.notice && adv.json.cached === false, 'Gemini advisor returns a report labeled as Gemini, no fallback notice');
  check(adv.json?.report?.priorityTopics.join() === 'Recursion,Linked Lists', 'topics not present in the student data are removed from the advice');
  check(!JSON.stringify(adv.json.report).includes('http') && JSON.stringify(adv.json.report).includes('[link removed]') && adv.json.report.weakTopicRelationships.length === 1, 'URLs are stripped and invented relationships are dropped');
  const sent = JSON.stringify(geminiCalls[0].body);
  const digestSent = JSON.parse(geminiCalls[0].body.contents[0].parts[0].text) as { topics: { topic: string; mastery: number; prerequisite: string | null }[] };
  check(!sent.includes(V.user.id) && !sent.includes(V.user.email) && !sent.includes(V.user.name) && !sent.includes(V.user.studentId as string), 'only a de-identified digest is sent to Gemini (no id, email, name or student id)');
  check(digestSent.topics.find((t) => t.topic === 'Linked Lists')?.mastery === 30 && digestSent.topics.find((t) => t.topic === 'Linked Lists')?.prerequisite === 'Recursion' && digestSent.topics.find((t) => t.topic === 'Recursion')?.mastery === 25, 'the digest contains the real stored mastery numbers and the prerequisite link');
  check(geminiCalls[0].headers['x-goog-api-key'] === 'itest-gemini-key-SECRET-654321' && !geminiCalls[0].url.includes('itest-gemini-key'), 'the Gemini key travels in a header, never in the URL');
  check(!adv.text.includes('itest-gemini-key') && !adv.text.includes('itest-groq-key'), 'no API key appears in the advisor response');
  const afterMastery = JSON.stringify(await prisma.topicMastery.findMany({ where: { userId: V.user.id }, orderBy: { topicId: 'asc' } }));
  check(afterMastery === beforeMastery && (await prisma.learningPath.count({ where: { userId: V.user.id } })) === beforePaths && (await prisma.assessmentAttempt.count({ where: { userId: V.user.id } })) === beforeAttempts, 'the advisor changed NO mastery, learning path or assessment record');
  resetCalls();
  const cached = await api('POST', '/api/ai/advisor', V.token, { courseId: course.id });
  check(cached.json?.cached === true && geminiCalls.length === 0 && groqCalls.length === 0, 'the same data within 30 minutes is served from cache with no API call', `status=${cached.status} cached=${cached.json?.cached} gemini=${geminiCalls.length}`);

  // Gemini output cut off -> labeled Groq fallback (Groq answers advisor requests only when explicitly opted in)
  process.env.ADVISOR_GROQ_FALLBACK = 'true';
  const W = await advisorStudent('W');
  resetCalls();
  mocks.gemini = () => geminiJson('{"summary":"cut', 'MAX_TOKENS');
  mocks.groq = () => groqText(JSON.stringify(validReport));
  adv = await api('POST', '/api/ai/advisor', W.token, { courseId: course.id });
  check(adv.json?.success === true && adv.json.provider === 'groq' && adv.json.fallback === true && /Groq/.test(adv.json.notice ?? '') && /Gemini/.test(adv.json.notice ?? ''), 'if Gemini fails, Groq answers and the student is told which assistant answered');

  // Gemini 503 persistently -> bounded retries -> labeled fallback
  const X = await advisorStudent('X');
  resetCalls();
  mocks.gemini = () => jsonRes(503, { error: { message: 'high demand' } });
  mocks.groq = () => groqText(JSON.stringify(validReport));
  adv = await api('POST', '/api/ai/advisor', X.token, { courseId: course.id });
  check(adv.json?.fallback === true && adv.json.provider === 'groq' && geminiCalls.length === 2 && groqCalls.length === 1, 'Gemini 503: bounded retries (1 + 1), then ONE labeled Groq call', `gemini=${geminiCalls.length} groq=${groqCalls.length}`);

  // both fail -> friendly error
  const Y = await advisorStudent('Y');
  mocks.groq = () => jsonRes(503, { error: 'down' });
  adv = await api('POST', '/api/ai/advisor', Y.token, { courseId: course.id });
  check(adv.status === 503 && adv.json?.code === 'ADVISOR_UNAVAILABLE' && /temporarily unavailable/i.test(adv.json.message) && !adv.text.includes('high demand'), 'if both providers fail the student sees a friendly message, not a raw error');
  check((await prisma.aIInteraction.count({ where: { userId: Y.user.id, interactionType: 'advisor' } })) === 0, 'a failed advisor request stores no record');

  // fallback can be switched off
  await sleep(1700);
  mocks.gemini = () => jsonRes(503, { error: 'x' });
  const Z = await advisorStudent('Z');
  process.env.ADVISOR_GROQ_FALLBACK = 'false';
  resetCalls();
  adv = await api('POST', '/api/ai/advisor', Z.token, { courseId: course.id });
  process.env.ADVISOR_GROQ_FALLBACK = '';
  check(adv.status === 503 && groqCalls.length === 0, 'with ADVISOR_GROQ_FALLBACK=false Groq is never used for the advisor');
  const Z2 = await advisorStudent('Z2');
  delete process.env.ADVISOR_GROQ_FALLBACK;
  resetCalls();
  adv = await api('POST', '/api/ai/advisor', Z2.token, { courseId: course.id });
  check(adv.status === 503 && groqCalls.length === 0 && Array.isArray(adv.json?.insights?.weakTopics), 'DEFAULT (unset): Groq is never used for adaptive recommendations; the student still gets the result-based insights');

  // hourly cap + isolation
  const K = await advisorStudent('K');
  for (let i = 0; i < 3; i++) await prisma.aIInteraction.create({ data: { userId: K.user.id, courseId: course.id, interactionType: 'advisor', userMessage: `digest:old${i}`, aiResponse: JSON.stringify({ provider: 'gemini', fallback: false, report: validReport }) } });
  mocks.gemini = () => geminiJson(validReport);
  resetCalls();
  adv = await api('POST', '/api/ai/advisor', K.token, { courseId: course.id, refresh: true });
  check(adv.status === 429 && adv.json?.code === 'ADVISOR_RATE_LIMITED' && geminiCalls.length === 0, 'at most 3 new advisor reports per hour per student');
  const empty = await newStudent('empty');
  resetCalls();
  adv = await api('POST', '/api/ai/advisor', empty.token, { courseId: course.id });
  check(adv.json?.success === true && adv.json.report === null && geminiCalls.length === 0, 'a student with no progress gets a gentle message and no (paid) API call');
  check((await api('POST', '/api/ai/advisor', null, { courseId: course.id })).status === 401, 'the advisor requires authentication');

  // ===== cleanup =====
  await new Promise<void>((r) => server.close(() => r()));
  await resetTestDb(); // test database only (guard re-checked inside)
  if (fs.existsSync(verifyFile)) fs.unlinkSync(verifyFile);
  await prisma.$disconnect();
}

main()
  .catch((e) => { failed++; say(`FAIL: unexpected exception ${e instanceof Error ? e.stack : e}`); })
  .finally(() => {
    (globalThis as { fetch: unknown }).fetch = realFetch;
    say(`\n${passed} passed, ${failed} failed (integration on minova_test)`);
    process.exit(failed > 0 ? 1 : 0);
  });
