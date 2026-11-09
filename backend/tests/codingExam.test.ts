/**
 * Phase 5c: coding questions in the Full Topic Exam, on the real Express app + real `minova_test` PostgreSQL with the LOCAL FAKE
 * provider. Selection rules, API, limits, ownership, hidden-case non-disclosure (every response is scanned), grading,
 * provisional results when the runner is unavailable, and the normal (non-coding) path staying intact.
 *
 * Run: npm run test:coding
 */
import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';
delete process.env.TIMED_ASSESSMENT_ENABLED;
process.env.DEV_TOOLS_ENABLED = 'true';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../src/services/examConfig.service') as typeof import('../src/services/examConfig.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { setFakeScript } = require('../src/services/codeExecution/fakeProvider') as typeof import('../src/services/codeExecution/fakeProvider');

let passed = 0, failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined;
console.error = () => undefined;

let base = '';
const allResponses: string[] = [];
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  allResponses.push(p + ' ' + text);
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function newUser(tag: string, role?: string) {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `CD ${tag} ${n}`, studentId: `CD-${n}-${Date.now()}`, email: `cd-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}
type U = Awaited<ReturnType<typeof newUser>>;
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];
const HIDDEN_IN = ['HIDDEN_IN_1', 'HIDDEN_IN_2', 'HIDDEN_IN_3'];
const HIDDEN_OUT = ['HIDDEN_OUT_1', 'HIDDEN_OUT_2', 'HIDDEN_OUT_3'];
const SAMPLE_IN = 'hello\n';
const SAMPLE_OUT = 'hello';
const fullScript = { [SAMPLE_IN]: SAMPLE_OUT, HIDDEN_IN_1: 'HIDDEN_OUT_1', HIDDEN_IN_2: 'HIDDEN_OUT_2', HIDDEN_IN_3: 'HIDDEN_OUT_3' };
const partialScript = { [SAMPLE_IN]: SAMPLE_OUT, HIDDEN_IN_1: 'HIDDEN_OUT_1', HIDDEN_IN_2: 'HIDDEN_OUT_2' }; // misses the weight-2 case

async function unlock(u: U, topicId: string, courseId: string) {
  for (const [difficulty, pct] of [['EASY', 85], ['MEDIUM', 90], ['HARD', 30]] as [string, number][]) {
    await prisma.assessmentAttempt.create({ data: { userId: u.user.id, courseId, topicId, difficulty, questionIds: [], servedQuestions: [], status: 'completed', score: pct / 10, maxScore: 10, percentage: pct, completedAt: new Date() } });
  }
}
async function answerMcqs(u: U, attemptId: string) {
  const a = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  for (const q of (a.servedQuestions as any[]).filter((x) => x.questionType === 'MCQ')) await api('PUT', `/api/exam-attempts/${attemptId}/answer`, u.token, { questionId: q.id, selectedAnswer: q.correctAnswer });
}
async function startReal(u: U, topicId: string) { const r = await api('POST', `/api/topics/${topicId}/exam/start`, u.token, {}); return r; }

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'CDC', name: 'Coding Course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Strings' } });
  for (let i = 0; i < 6; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `Strings MCQ ${i}`, difficulty: 'EASY', questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l} ${i}` })), correctAnswer: ['A', 'B', 'C', 'D'][i % 4], maxScore: 1 } });
  await prisma.examConfig.create({ data: { topicId: topic.id, distribution: { MCQ: 3, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0, CODING: 1 } } });
  const mkProblem = async (over: Record<string, unknown>, cases = true) => {
    const p = await prisma.codingProblem.create({ data: { topicId: topic.id, subtopic: 'Traversal', title: 'Echo', statement: 'Print the input line.', inputFormat: 'one line', outputFormat: 'the same line', constraints: 'length <= 100', samples: [{ input: SAMPLE_IN, output: SAMPLE_OUT }], starterCode: { python: '# write code', c: '// write code' }, languages: ['python', 'c'], limits: { timeMs: 1000 }, maxScore: 10, ...over } as never });
    if (cases) for (let i = 0; i < 3; i++) await prisma.codingTestCase.create({ data: { problemId: p.id, position: i, input: HIDDEN_IN[i], expectedOutput: HIDDEN_OUT[i], isHidden: true, weight: i === 2 ? 2 : 1 } });
    return p;
  };

  // ===================== provider NONE: nothing is offered, nothing pretends to run =====================
  process.env.CODE_EXEC_PROVIDER = 'none';
  const good = await mkProblem({});
  const sN = await newUser('none'); await unlock(sN, topic.id, course.id);
  const rN = await startReal(sN, topic.id);
  check(rN.status === 201 && !rN.json.questions.some((q: any) => q.questionType === 'CODING'), 'provider none: the exam starts without a coding question');
  check(rN.json.shortage && rN.json.shortage.CODING && rN.json.shortage.CODING.wanted === 1 && rN.json.shortage.CODING.got === 0, 'provider none: the missing coding question is REPORTED as a shortage, not hidden', JSON.stringify(rN.json.shortage));
  const runN = await api('POST', `/api/exam-attempts/${rN.json.attemptId}/code/run`, sN.token, { questionId: good.id, language: 'python', source: 'x' });
  check(runN.status === 503 && runN.json.code === 'CODE_EXEC_UNAVAILABLE', 'provider none: code/run answers 503 CODE_EXEC_UNAVAILABLE');
  check((await api('POST', `/api/exam-attempts/${rN.json.attemptId}/code/submit`, sN.token, { questionId: good.id, language: 'python', source: 'x' })).status === 503, 'provider none: code/submit answers 503');

  // ===================== provider FAKE: selection rules =====================
  process.env.CODE_EXEC_PROVIDER = 'fake';
  await mkProblem({ title: 'Draft', contentStatus: 'DRAFT' });
  await mkProblem({ title: 'Inactive', isActive: false });
  await mkProblem({ title: 'No cases' }, false);
  const sA = await newUser('good'); await unlock(sA, topic.id, course.id);
  const rA = await startReal(sA, topic.id);
  const coding = (rA.json.questions || []).filter((q: any) => q.questionType === 'CODING');
  check(rA.status === 201 && coding.length === 1 && coding[0].id === good.id, 'fake provider: exactly the one eligible problem is selected (draft, inactive and no-test-case problems are not)', JSON.stringify(coding.map((c: any) => c.coding?.title)));
  check(rA.json.questions.length === 4 && !rA.json.shortage, 'the exam holds 3 MCQ + 1 coding with no shortage');
  const cq = coding[0];
  check(cq.coding && cq.coding.samples.length === 1 && cq.coding.samples[0].input === SAMPLE_IN && cq.coding.starterCode.python && cq.coding.languages.includes('python') && cq.coding.inputFormat && cq.coding.outputFormat && cq.coding.constraints, 'the student receives statement, formats, constraints, starter code and the SAMPLE case');
  check(cq.coding.runner === 'fake', 'the coding question tells the page which runner is active (fake)');
  const attemptA = rA.json.attemptId;
  const snap = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptA } });
  check(!JSON.stringify(snap.servedQuestions).match(/HIDDEN_(IN|OUT)_/), 'the frozen attempt snapshot contains NO hidden test case');

  // ===================== run: samples, custom input, statuses =====================
  const run = (u: U, id: string, body: unknown) => api('POST', `/api/exam-attempts/${id}/code/run`, u.token, body);
  const okRun = await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'FAKE_ECHO' });
  check(okRun.json.runner === 'fake', 'run responses say which runner produced them');
  check(okRun.status === 200 && okRun.json.status === 'OK' && okRun.json.samplesPassed === 1 && okRun.json.samples[0].passed === true, 'run: the sample case passes when the output matches');
  const badRun = await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'FAKE_STDOUT:wrong' });
  check(badRun.json.samplesPassed === 0 && badRun.json.samples[0].status === 'OK' && badRun.json.samples[0].passed === false && badRun.json.samples[0].expected === SAMPLE_OUT, 'run: a wrong answer shows input, expected and actual for the sample');
  for (const [marker, want] of [['FAKE_COMPILE_ERROR', 'COMPILE_ERROR'], ['FAKE_RUNTIME_ERROR', 'RUNTIME_ERROR'], ['FAKE_TIMEOUT', 'TIMEOUT'], ['FAKE_MEMORY', 'MEMORY_LIMIT'], ['FAKE_OUTPUT_LIMIT', 'OUTPUT_LIMIT']]) {
    const r = await run(sA, attemptA, { questionId: good.id, language: 'c', source: marker });
    if (marker === 'FAKE_MEMORY') await sleep(150);
    check(r.status === 200 && r.json.status === want && r.json.samples[0].status === want && r.json.samples[0].passed === false, `run: ${want} is reported per sample`);
  }
  await sleep(200);
  const custom = await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'FAKE_UPPER', stdin: 'abc' });
  check(custom.status === 200 && custom.json.custom && custom.json.custom.actual === 'ABC', 'run: custom stdin runs once and returns the output');

  // ===================== limits and ownership =====================
  await sleep(300);
  check((await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'a'.repeat(51201) })).status === 413, 'limit: source over 50 KB => 413');
  check((await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'x', stdin: 'a'.repeat(10241) })).status === 413, 'limit: stdin over 10 KB => 413');
  check((await run(sA, attemptA, { questionId: good.id, language: 'ruby', source: 'x' })).status === 400, 'limit: a language outside the allow-list => 400');
  check((await run(sA, attemptA, { questionId: good.id, language: 'java', source: 'x' })).json.code === 'LANGUAGE_NOT_ALLOWED', 'limit: java is supported by the fake but not allowed for THIS problem => refused');
  check((await run(sA, attemptA, { questionId: 'no-such-question', language: 'python', source: 'x' })).status === 404, 'a question that is not part of the exam => 404');
  const other = await newUser('other');
  check((await run(other, attemptA, { questionId: good.id, language: 'python', source: 'x' })).status === 404, "another student cannot run code in someone else's attempt");
  check((await api('GET', `/api/exam-attempts/${attemptA}/code/${good.id}`, other.token)).status === 404, "another student cannot read someone else's saved code");
  check((await api('POST', `/api/exam-attempts/${attemptA}/code/run`, null, {})).status === 401, 'no login => 401');
  const used = await prisma.codeSubmission.count({ where: { attemptId: attemptA } });
  const filler = Array.from({ length: 30 - used }, () => ({ attemptId: attemptA, problemId: good.id, userId: sA.user.id, language: 'python', source: 'x', kind: 'RUN', status: 'OK' }));
  await prisma.codeSubmission.createMany({ data: filler });
  const capped = await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'FAKE_ECHO' });
  check(capped.status === 429 && capped.json.code === 'RUN_LIMIT', 'limit: the 31st code run in one exam => 429 RUN_LIMIT');
  await prisma.codeSubmission.deleteMany({ where: { attemptId: attemptA } });

  // ===================== submit: saved answer, hidden counts only =====================
  setFakeScript(fullScript);
  const sub = await api('POST', `/api/exam-attempts/${attemptA}/code/submit`, sA.token, { questionId: good.id, language: 'python', source: 'FAKE_SCRIPTED' });
  check(sub.status === 200 && sub.json.saved === true && sub.json.hidden.passed === 3 && sub.json.hidden.total === 3, 'submit: saved, and hidden cases report ONLY passed/total (3 of 3)', JSON.stringify(sub.json).slice(0, 200));
  check(sub.json.samplesPassed === 1, 'submit: sample results are returned');
  check(!/HIDDEN_(IN|OUT)_/.test(sub.text), 'submit: the response contains no hidden input or expected output');
  const saved = await api('GET', `/api/exam-attempts/${attemptA}/code/${good.id}`, sA.token);
  check(saved.json.source === 'FAKE_SCRIPTED' && saved.json.language === 'python', 'the saved code is restored after a refresh');
  const view = await api('GET', `/api/exam-attempts/${attemptA}`, sA.token);
  check(view.json.savedAnswers[good.id] && view.json.savedAnswers[good.id].answerText === 'FAKE_SCRIPTED', 'the attempt view lists the coding answer as answered');
  await answerMcqs(sA, attemptA);
  // a generic save (blank, or even text) must never touch a coding answer: only code/submit writes it
  const blankPut = await api('PUT', `/api/exam-attempts/${attemptA}/answer`, sA.token, { questionId: good.id, answerText: '' });
  const textPut = await api('PUT', `/api/exam-attempts/${attemptA}/answer`, sA.token, { questionId: good.id, answerText: 'overwritten by a generic save' });
  check(blankPut.status === 200 && textPut.status === 200 && (await api('GET', `/api/exam-attempts/${attemptA}/code/${good.id}`, sA.token)).json.source === 'FAKE_SCRIPTED', 'a generic answer save (blank or text) cannot erase or replace submitted code');
  // the page's final submit used to send a blank entry for every non-MCQ question; that must not erase the code either
  const finalA = await api('POST', `/api/exam-attempts/${attemptA}/submit`, sA.token, { answers: [{ questionId: good.id, answerText: '' }] });
  check(finalA.status === 200 && finalA.json.percentage === 100 && finalA.json.passed === true && !finalA.json.provisional, 'final grading: hidden cases all pass => 100 % and passed', JSON.stringify({ p: finalA.json.percentage, prov: finalA.json.provisional }));
  check(finalA.json.byType && finalA.json.byType.CODING && finalA.json.byType.CODING.earned === 10, 'coding earned its full 10 points in the per-type breakdown');
  check(!!(await prisma.topicMastery.findFirst({ where: { userId: sA.user.id } })) && !!(await prisma.topicExamResult.findFirst({ where: { userId: sA.user.id, passed: true } })), 'a passing REAL attempt with a coding question records mastery and the achievement as usual');
  const rv = await api('GET', `/api/exam-attempts/${attemptA}/review`, sA.token);
  check(rv.status === 200 && (rv.json.questions || []).some((q: any) => q.questionType === 'CODING'), 'the review works with a coding question present');
  check((await run(sA, attemptA, { questionId: good.id, language: 'python', source: 'x' })).status === 409, 'after the exam ended, code/run => 409');

  // ===================== partial credit =====================
  const sB = await newUser('partial'); await unlock(sB, topic.id, course.id);
  const rB = await startReal(sB, topic.id);
  setFakeScript(partialScript);
  const subB = await api('POST', `/api/exam-attempts/${rB.json.attemptId}/code/submit`, sB.token, { questionId: good.id, language: 'c', source: 'FAKE_SCRIPTED' });
  check(subB.json.hidden.passed === 2 && subB.json.hidden.total === 3, 'partial: 2 of 3 hidden cases pass');
  await answerMcqs(sB, rB.json.attemptId);
  const finalB = await api('POST', `/api/exam-attempts/${rB.json.attemptId}/submit`, sB.token, {});
  check(finalB.json.byType.CODING.earned === 5 && Math.abs(finalB.json.percentage - 61.5) < 0.1 && finalB.json.passed === false, 'partial: weights 1+1 of 4 => 5 of 10 points; (3+5)/13 = 61.5 %, not passed', JSON.stringify({ c: finalB.json.byType?.CODING, p: finalB.json.percentage }));
  check(!(await prisma.topicMastery.findFirst({ where: { userId: sB.user.id } })), 'a failing attempt records no mastery');

  // ===================== runner unavailable at grading: provisional, never silently scored =====================
  const sC = await newUser('provisional'); await unlock(sC, topic.id, course.id);
  const rC = await startReal(sC, topic.id);
  setFakeScript(fullScript);
  await api('POST', `/api/exam-attempts/${rC.json.attemptId}/code/submit`, sC.token, { questionId: good.id, language: 'python', source: 'FAKE_SCRIPTED' });
  await answerMcqs(sC, rC.json.attemptId);
  process.env.CODE_EXEC_PROVIDER = 'none'; // the runner disappears before grading
  const finalC = await api('POST', `/api/exam-attempts/${rC.json.attemptId}/submit`, sC.token, {});
  check(finalC.status === 200 && finalC.json.provisional === true && finalC.json.codingNotGraded === 1 && /provisional/i.test(finalC.json.notice || ''), 'runner unavailable at grading: the result is PROVISIONAL and says a coding question was not graded');
  check(finalC.json.masteryApplied === false && !(await prisma.topicMastery.findFirst({ where: { userId: sC.user.id } })) && !(await prisma.topicExamResult.findFirst({ where: { userId: sC.user.id } })), 'a provisional attempt records NO mastery, achievement or exam result');
  const rowC = await prisma.examAttempt.findUniqueOrThrow({ where: { id: rC.json.attemptId } });
  check(JSON.stringify(rowC.results).includes('"notGraded":true') && rowC.maxScore === 3, 'the ungraded question is marked notGraded and left out of the totals (3 MCQ points, not 13)');
  process.env.CODE_EXEC_PROVIDER = 'fake';

  // provider error while grading
  const sD = await newUser('providererror'); await unlock(sD, topic.id, course.id);
  const rD = await startReal(sD, topic.id);
  const subD = await api('POST', `/api/exam-attempts/${rD.json.attemptId}/code/submit`, sD.token, { questionId: good.id, language: 'python', source: 'FAKE_PROVIDER_ERROR' });
  check(subD.status === 200 && subD.json.status === 'PROVIDER_ERROR' && subD.json.saved === true, 'a runner error during submit still saves the student\'s code');
  await answerMcqs(sD, rD.json.attemptId);
  const finalD = await api('POST', `/api/exam-attempts/${rD.json.attemptId}/submit`, sD.token, {});
  check(finalD.json.provisional === true && finalD.json.codingNotGraded === 1 && finalD.json.masteryApplied === false, 'a runner error while grading => provisional, nothing recorded');

  // unanswered coding question
  const sE = await newUser('unanswered'); await unlock(sE, topic.id, course.id);
  const rE = await startReal(sE, topic.id);
  await answerMcqs(sE, rE.json.attemptId);
  const finalE = await api('POST', `/api/exam-attempts/${rE.json.attemptId}/submit`, sE.token, {});
  check(finalE.json.byType.CODING.earned === 0 && !finalE.json.provisional && Math.abs(finalE.json.percentage - 23.1) < 0.1, 'an unanswered coding question scores 0 (not provisional): 3/13 = 23.1 %');

  // ===================== developer test attempts =====================
  const dev = await newUser('dev', 'DEVELOPER');
  await prisma.devExamOverride.create({ data: { userId: dev.user.id, topicId: topic.id, expiresAt: new Date(Date.now() + 3600000) } });
  const dd = await api('POST', `/api/dev/exam/topics/${topic.id}/attempts`, dev.token, { durationSeconds: 120, distribution: { MCQ: 2, CODING: 1 } });
  check(dd.status === 201 && dd.json.isDevTest === true && dd.json.questions.some((q: any) => q.questionType === 'CODING'), 'developer test attempt with the fake provider includes a coding question');
  const devSub = await api('POST', `/api/exam-attempts/${dd.json.attemptId}/code/submit`, dev.token, { questionId: good.id, language: 'python', source: 'FAKE_SCRIPTED' });
  check(devSub.status === 200 && devSub.json.hidden.total === 3, 'a developer can run and submit code in a test attempt');
  const before = await prisma.topicMastery.count();
  await api('POST', `/api/dev/exam/attempts/${dd.json.attemptId}/expire-now`, dev.token, {});
  check((await prisma.topicMastery.count()) === before && (await prisma.topicExamResult.count({ where: { userId: dev.user.id } })) === 0, 'a developer coding test changes no mastery or exam result');
  await api('DELETE', `/api/dev/exam/topics/${topic.id}/attempts`, dev.token, { confirm: true });
  check((await prisma.codeSubmission.count({ where: { userId: dev.user.id } })) === 0, 'resetting developer attempts removes their code submissions (cascade)');
  process.env.CODE_EXEC_PROVIDER = 'none';
  const dn = await api('POST', `/api/dev/exam/topics/${topic.id}/attempts`, dev.token, { durationSeconds: 120, distribution: { MCQ: 2, CODING: 1 } });
  check(dn.status === 201 && !dn.json.questions.some((q: any) => q.questionType === 'CODING'), 'without a provider a developer cannot request coding questions either');
  process.env.CODE_EXEC_PROVIDER = 'fake';

  // ===================== non-disclosure over EVERY response of this whole run =====================
  const leaks = allResponses.filter((t) => /HIDDEN_(IN|OUT)_\d/.test(t));
  check(leaks.length === 0, `no API response in this entire run (${allResponses.length}) contains a hidden test input or expected output`, leaks[0] ? leaks[0].slice(0, 160) : '');
  check(allResponses.every((t) => !/"isHidden"|"expectedOutput"|"testCases"/.test(t)), 'no response exposes test-case fields');

  // ===================== wiring =====================
  const fs = require('fs'), path = require('path');
  const appSrc = fs.readFileSync(path.join(__dirname, '../src/app.ts'), 'utf8');
  check(/CODE_ROUTE/.test(appSrc) && /codeLimiter/.test(appSrc), 'a per-user rate limit is wired for code run/submit');

  setFakeScript(null);
  server.close();
  console.log = (...a: unknown[]) => say(a.join(' '));
  say(`\n${passed} passed, ${failed} failed (coding questions: selection, API, limits, non-disclosure, grading, provisional)`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
main().catch((e) => { say('ERROR ' + (e && e.stack ? e.stack : e)); process.exit(1); });
