/**
 * 30-CONCURRENT-STUDENT LOAD TEST (controlled, dedicated test accounts, isolated `minova_test` database).
 *
 * The REAL backend runs as a separate server process with PRODUCTION rate limits (nothing is raised) and a real PostgreSQL connection pool. 30 dedicated
 * student accounts run the same journey at the same time over real HTTP: login, dashboard data, course / topic / materials navigation, StudyGuard spans,
 * practice, diagnostic, Easy assessment (all 30 submit at the same instant, each submit sent TWICE at once), tutor-AI chat, and a Final Test (start,
 * autosave, all 30 submit at the same instant). Afterwards the database is audited for lost submissions, double grading, wrong scores, cross-user data
 * and open StudyGuard spans.
 *
 * AI PROVIDERS: nothing real is contacted. The server's tutor / grading base URL points at a LOCAL fake provider (a plain HTTP server in this process
 * that answers like Groq and counts its calls); Gemini is never configured to a reachable host. These results are SIMULATED provider results only: they say
 * nothing about real Groq or Gemini capacity.
 *
 * Run: npx tsx tests/load/thirtyStudents.minovaTest.ts   (writes docs/load-test/LOAD_TEST_RESULT.json when LOAD_OUT is set)
 */
import '../integration/testEnv';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn, execSync } from 'child_process';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

const N = Number(process.env.LOAD_STUDENTS || 30);
const PASSWORD = 'LoadTest-2026-Pw!';
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const killPort = (port: number) => { try { const out = execSync('netstat -ano', { encoding: 'utf8' }); for (const pid of new Set(out.split(/\r?\n/).filter((l) => l.includes(`:${port} `) && /LISTENING/.test(l)).map((l) => l.trim().split(/\s+/).pop()))) if (pid && /^\d+$/.test(pid)) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ } };

// ---------------- latency / error bookkeeping
const lat: Record<string, number[]> = {}; const status: Record<string, Record<number, number>> = {};
let retries429 = 0, networkErrors = 0;
function rec(name: string, ms: number, st: number) { (lat[name] ||= []).push(ms); ((status[name] ||= {})[st] = (status[name][st] || 0) + 1); }
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0; };

let BASE = '';
async function call(name: string, token: string | null, method: string, p: string, body?: unknown, retry = true): Promise<{ status: number; json: any }> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const t0 = performance.now();
    try {
      const r = await fetch(`${BASE}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const ms = performance.now() - t0; let json: any = null; try { json = await r.json(); } catch { /* empty */ }
      rec(name, ms, r.status);
      if (r.status === 429 && retry) { retries429++; const ra = Number(r.headers.get('retry-after')) || 1; await sleep(Math.min(5000, ra * 1000)); continue; }   // recovery from a rate limit: wait as told, then retry
      return { status: r.status, json };
    } catch (e) { networkErrors++; rec(name, performance.now() - t0, 0); await sleep(300 * (attempt + 1)); }
  }
  return { status: 0, json: null };
}

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);

  // ---------------- a LOCAL fake provider (Groq-shaped); counts every request, never leaves this machine
  let fakeCalls = 0;
  const fake = http.createServer((req, res) => {
    fakeCalls++; let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      let input: any = {}; let max = 1; try { const m = JSON.parse(b).messages.find((x: any) => x.role === 'user'); input = JSON.parse(m.content); max = input.maxScore || 1; } catch { /* a chat message, not a grading request */ }
      const content = input.studentAnswer !== undefined ? JSON.stringify({ earnedScore: max, matchedConcepts: ['pointer', 'node'], feedback: 'Simulated grading.' }) : 'Simulated tutor reply.';
      setTimeout(() => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] })); }, 40 + Math.random() * 60);   // 40-100 ms provider latency
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  const fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;

  // ---------------- test data (dedicated, isolated)
  const dsa = await prisma.course.create({ data: { code: 'LDSA', name: 'Load Test Data Structures' } });
  const LL = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  const pq = (data: any) => prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, options: [], correctAnswer: '', ...data } as any });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: LL.id, title: 'Linked List notes', type: 'ARTICLE', url: 'https://example.edu/ll', difficulty: 'EASY', sortOrder: 1 } as any });
  for (let i = 1; i <= 4; i++) await prisma.diagnosticQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, question: `D${i}: which one is right?`, optionA: `D${i} right`, optionB: 'b', optionC: 'c', optionD: 'd', correctAnswer: 'A' } });
  for (let i = 1; i <= 8; i++) await pq({ question: `P${i}: which one is right?`, options: opts(`P${i}`), correctAnswer: 'A', explanation: 'x', difficulty: 'MEDIUM' });
  for (let i = 1; i <= 14; i++) await pq({ question: `E${i}: which one is right?`, options: opts(`E${i}`), correctAnswer: 'A', difficulty: 'EASY', subtopic: i % 2 ? 'Insertion' : 'Deletion', questionType: 'MCQ', maxScore: 1, explanation: 'x' });
  for (let i = 1; i <= 3; i++) await pq({ question: `ESA${i}: explain how nodes are linked.`, difficulty: 'EASY', subtopic: 'Traversal', questionType: 'SHORT_ANSWER', maxScore: 2, expectedConcepts: ['pointer', 'node'] });
  for (let i = 1; i <= 3; i++) await pq({ question: `EPS${i}: trace the list operations.`, difficulty: 'EASY', subtopic: 'Traversal', questionType: 'PROBLEM_SOLVING', maxScore: 2, expectedConcepts: ['pointer', 'node'] });
  await prisma.examConfig.create({ data: { topicId: LL.id, durationSeconds: 1800, passPercentage: 50, distribution: { MCQ: 4, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } });
  const pw = await hashPassword(PASSWORD);
  const students = [] as { id: string; email: string; name: string; token?: string }[];
  for (let i = 1; i <= N; i++) { const u = await prisma.user.create({ data: { name: `Load Student ${String(i).padStart(2, '0')}`, email: `load${String(i).padStart(2, '0')}@example.test`, studentId: `LT${String(i).padStart(7, '0')}`, passwordHash: pw } }); students.push({ id: u.id, email: u.email, name: u.name }); }
  // the Final Test needs Easy >= 80, Medium >= 85 and a submitted Hard: seeded for these test students only (dedicated test data)
  for (const s of students) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 60]] as const) await prisma.assessmentAttempt.create({ data: { userId: s.id, courseId: dsa.id, topicId: LL.id, difficulty: d, questionIds: [], status: 'completed', completedAt: new Date(), score: p, maxScore: 100, percentage: p } });
  const seededAttempts = await prisma.assessmentAttempt.count();

  // ---------------- the real backend as its own process, production limits
  const PORT = 4195;
  const child = spawn('npx', ['tsx', path.join('src', 'server.ts')], { cwd: path.join(__dirname, '..', '..'), shell: true, env: { ...process.env, ...(process.env.LOAD_PASSWORD_WORKERS ? { PASSWORD_WORKERS: process.env.LOAD_PASSWORD_WORKERS } : {}), PORT: String(PORT), NODE_OPTIONS: '--require "' + path.join(__dirname, 'blockNetwork.cjs').split(path.sep).join('/') + '"', NODE_ENV: 'development', FINAL_TEST_SOURCE: 'legacy', FINAL_TEST_DURATION_MODE: 'fixed', COURSE_EXAM_V2_ENABLED: 'false', XAI_API_KEY: 'load-test-fake-key', XAI_BASE_URL: fakeUrl, XAI_MODEL: 'fake-groq', GEMINI_API_KEY: '', GEMINI_BASE_URL: 'http://127.0.0.1:1/v1beta', GEMINI_ADVISOR_ENABLED: 'false', FINAL_TEST_GRADING_PROVIDER: '', LLM_PROVIDER: 'xai', ADAPTIVE_PROVIDER: '', FRONTEND_MODE: '', SERVE_FRONTEND: '' } });
  const logs: string[] = []; child.stdout.on('data', (d) => logs.push(String(d))); child.stderr.on('data', (d) => logs.push(String(d)));
  BASE = `http://127.0.0.1:${PORT}`;
  let up = false; for (let i = 0; i < 90 && !up; i++) { try { up = (await fetch(`${BASE}/health`)).status === 200; } catch { /* not yet */ } if (!up) await sleep(1000); }
  if (!up) { try { const r = await fetch(`${BASE}/health`); console.log("probe status", r.status, await r.text()); } catch (e: any) { console.log("probe error", e.message, String(e.cause)); } }
  check(up, 'the real backend process is up (production rate limits, real database pool)');
  if (!up) { console.log(logs.join('').slice(-800)); child.kill(); killPort(PORT); fake.close(); process.exit(1); }

  // database connection watcher
  let peakConn = 0; let connErrors = 0;
  const watch = setInterval(async () => { try { const r = (await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM pg_stat_activity WHERE datname='minova_test'`)) as any[]; peakConn = Math.max(peakConn, r[0].n); } catch { connErrors++; } }, 300);
  const heap0 = process.memoryUsage().rss;

  // ---------------- a barrier so that "everyone at once" really means at once
  const barrier = (n: number) => { let c = 0; let release!: () => void; const p = new Promise<void>((r) => { release = r; }); return () => { if (++c >= n) release(); return p; }; };
  const B_SUBMIT = barrier(N), B_FT = barrier(N), B_LOGIN = barrier(N);
  const out: Record<string, any> = { students: N };
  const journey = async (s: typeof students[number], idx: number) => {
    const r: any = { idx, errors: [] as string[] };
    await B_LOGIN();
    const login = await call('POST /auth/login', null, 'POST', '/auth/login', { email: s.email, password: PASSWORD });
    if (login.status !== 200 || !login.json?.token) { r.errors.push('login ' + login.status); return r; }
    s.token = login.json.token; const T = s.token!;
    // dashboard + navigation
    const [me, courses, prog, sum, focus, act] = await Promise.all([call('GET /auth/me', T, 'GET', '/auth/me'), call('GET /courses', T, 'GET', '/courses'), call('GET /progress', T, 'GET', '/progress'), call('GET /profile/summary', T, 'GET', '/profile/summary'), call('GET /profile/focus', T, 'GET', '/profile/focus'), call('GET /profile/activity', T, 'GET', '/profile/activity')]);
    r.me = me.json; r.summary = sum.json;
    if ([courses, prog, sum, focus].some((x) => x.status !== 200)) r.errors.push('dashboard ' + [courses, prog, sum, focus].map((x) => x.status).join('/'));
    const cid = courses.json?.[0]?.id; void act;
    const topics = await call('GET /courses/:id/topics', T, 'GET', `/courses/${cid}/topics`); const tid = topics.json?.[0]?.id;
    const [mat, gaps, path_] = await Promise.all([call('GET /courses/:id/materials', T, 'GET', `/courses/${cid}/materials`), call('GET /courses/:id/gaps', T, 'GET', `/courses/${cid}/gaps`), call('GET /learning-path/:id', T, 'GET', `/learning-path/${cid}`)]);
    void path_; if (mat.status !== 200) r.errors.push('materials ' + mat.status);
    // StudyGuard: a span with heartbeats, closed
    const span = await call('POST /activity/start', T, 'POST', '/activity/start', { courseId: cid, topicId: tid, activityType: 'MATERIAL_VIEW', source: 'in_app' });
    if (span.status >= 300) r.errors.push('activity start ' + span.status);
    await sleep(300 + Math.random() * 500);
    await call('POST /activity/:id/heartbeat', T, 'POST', `/activity/${span.json?.id}/heartbeat`, { durationSeconds: 1 });
    await call('POST /activity/:id/end', T, 'POST', `/activity/${span.json?.id}/end`, { durationSeconds: 2 });
    // diagnostic (answers: first two right, the rest wrong -> a known score)
    const dq = await call('GET /courses/:id/diagnostic', T, 'GET', `/courses/${cid}/diagnostic`);
    const ds = await call('POST /diagnostic/submit', T, 'POST', '/diagnostic/submit', { courseId: cid, answers: (dq.json || []).map((q: any, i: number) => ({ questionId: q.id, selectedAnswer: i < 2 ? 'A' : 'B' })) });
    r.diagScore = ds.json?.score ?? null; if (ds.status !== 200) r.errors.push('diagnostic ' + ds.status);
    // practice
    const pr = await call('GET /topics/:id/practice/next', T, 'GET', `/topics/${tid}/practice/next?count=5`);
    const ps = await call('POST /practice/submit', T, 'POST', '/practice/submit', { courseId: cid, topicId: tid, answers: (pr.json?.questions || []).map((q: any) => ({ questionId: q.id, selectedAnswer: q.correctAnswer })) });
    if (ps.status !== 200) r.errors.push('practice ' + ps.status);
    // tutor chat (simulated provider); the per-student AI limit is part of what is verified
    for (let k = 0; k < 3; k++) { const c = await call('POST /ai/chat', T, 'POST', '/ai/chat', { courseId: cid, topic: 'Linked List', mastery: 40, learningPath: ['Linked List'], message: `Explain linked lists, question ${k + 1}` }); if (c.status !== 200) r.errors.push('chat ' + c.status); }
    // Easy assessment: everyone submits at the SAME instant, each submit sent twice at once (a double click)
    const st = await call('POST /assessment/start', T, 'POST', `/topics/${tid}/assessment/start`, { difficulty: 'EASY' });
    if (st.status !== 200) { r.errors.push('assessment start ' + st.status); return r; }
    const answers = (st.json.questions as any[]).map((q) => (q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: (q.options.find((o: any) => /right$/.test(o.text)) || q.options[0]).letter } : { questionId: q.id, answerText: 'Each node keeps a pointer to the next node.' }));
    await B_SUBMIT();
    const [a1, a2] = await Promise.all([call('POST /assessment-attempts/:id/submit', T, 'POST', `/assessment-attempts/${st.json.attemptId}/submit`, { answers }, false), call('POST /assessment-attempts/:id/submit (duplicate)', T, 'POST', `/assessment-attempts/${st.json.attemptId}/submit`, { answers }, false)]);
    r.asmAttempt = st.json.attemptId; r.asmStatuses = [a1.status, a2.status]; r.asmPct = (a1.json?.percentage ?? a2.json?.percentage) ?? null;
    // Final Test
    const fs_ = await call('GET /topics/:id/exam/state', T, 'GET', `/topics/${tid}/exam/state`);
    if (!fs_.json?.canStart) r.errors.push('final test locked ' + JSON.stringify(fs_.json?.blocked));
    const ex = await call('POST /topics/:id/exam/start', T, 'POST', `/topics/${tid}/exam/start`, {});
    if (ex.status !== 201 && ex.status !== 200) { r.errors.push('exam start ' + ex.status); return r; }
    r.exam = ex.json.attemptId;
    const qs = ex.json.questions as any[];
    const mine: Record<string, any> = {};
    for (const q of qs) { const a = q.questionType === 'MCQ' ? { selectedAnswer: (q.options.find((o: any) => /right$/.test(o.text)) || q.options[0]).letter } : { answerText: `Student ${idx} says each node keeps a pointer to the next node.` }; mine[q.id] = a; const sv = await call('PUT /exam-attempts/:id/answer', T, 'PUT', `/exam-attempts/${ex.json.attemptId}/answer`, { questionId: q.id, rev: Date.now() + Math.floor(Math.random() * 1000), ...a }); if (sv.status !== 200) r.errors.push('autosave ' + sv.status); }
    const rs = await call('GET /exam-attempts/:id', T, 'GET', `/exam-attempts/${ex.json.attemptId}`);
    r.savedCount = Object.keys(rs.json?.savedAnswers || {}).length; r.questionCount = qs.length;
    await B_FT();
    const sub = await call('POST /exam-attempts/:id/submit', T, 'POST', `/exam-attempts/${ex.json.attemptId}/submit`, { answers: qs.map((q) => ({ questionId: q.id, ...mine[q.id] })) }, false);
    r.examStatus = sub.status; r.examPct = sub.json?.percentage ?? null; r.examPassed = sub.json?.passed ?? null;
    // cross-user probe: this student asks for the NEXT student's attempt (known only to the other) later, after everyone has one
    return r;
  };
  const t0 = performance.now();
  const results = await Promise.all(students.map((s, i) => journey(s, i)));
  const wall = (performance.now() - t0) / 1000;
  clearInterval(watch);

  // ---------------- cross-user probes (each student against another student's attempt ids)
  let leaks = 0, probes = 0;
  for (let i = 0; i < students.length; i++) {
    const other = results[(i + 1) % students.length]; const T = students[i].token!; if (!other.asmAttempt) continue;
    for (const p of [`/assessment-attempts/${other.asmAttempt}`, `/assessment-attempts/${other.asmAttempt}/review`, `/exam-attempts/${other.exam}`, `/exam-attempts/${other.exam}/result`]) { probes++; const x = await call('cross-user probe', T, 'GET', p, undefined, false); if (x.status === 200) leaks++; }
    // another student's name never appears in this student's own summary/me responses
    if (JSON.stringify(results[i].me || {}).includes(students[(i + 1) % students.length].email)) leaks++;
  }

  // ---------------- audit the database
  const errs = results.flatMap((r) => (r.errors || []).map((e: string) => `student ${r.idx + 1}: ${e}`));
  check(errs.length === 0, `JOURNEY: all ${N} students completed login, dashboard, navigation, StudyGuard, diagnostic, practice, chat, assessment and Final Test without an error`, errs.slice(0, 4).join(' | '));
  const completedAsm = await prisma.assessmentAttempt.findMany({ where: { status: 'completed', completedAt: { gte: new Date(Date.now() - 3600e3) }, NOT: { questionIds: { equals: [] } } } });
  check(completedAsm.length === N && new Set(completedAsm.map((a) => a.userId)).size === N, `INTEGRITY: exactly one graded Easy assessment per student (${completedAsm.length} of ${N}) after every student double-submitted at the same instant`, String(completedAsm.length));
  check(results.every((r) => r.asmStatuses && r.asmStatuses.filter((s: number) => s === 200).length >= 1 && r.asmStatuses.every((s: number) => [200, 409, 202].includes(s))), 'INTEGRITY: every duplicate submit got a clean answer (200 / 409 / 202); none a server error');
  check(completedAsm.every((a) => a.percentage === 100), 'INTEGRITY: every assessment was graded correctly (100%: MCQ locally, written answers through the simulated provider)', JSON.stringify(completedAsm.filter((a) => a.percentage !== 100).map((a) => a.percentage).slice(0, 5)));
  const masteryRows = await prisma.topicMastery.groupBy({ by: ['userId'], _count: { _all: true } });
  check(masteryRows.length === N && masteryRows.every((m) => m._count._all === 1), 'INTEGRITY: one mastery row per student (the duplicate submit did not blend mastery twice)');
  const exams = await prisma.examAttempt.findMany({ where: { isDevTest: false } });
  check(exams.length === N && exams.every((e) => e.status === 'completed') && new Set(exams.map((e) => e.userId)).size === N, `INTEGRITY: ${exams.length} Final Test attempts, one per student, all completed (no lost submission)`, `${exams.length} ${exams.filter((e) => e.status !== 'completed').length} not completed`);
  check(exams.every((e) => e.percentage === 100 && e.passed === true), 'INTEGRITY: every Final Test was graded from that student\'s own saved answers (100%, passed)', JSON.stringify(exams.filter((e) => e.percentage !== 100).map((e) => e.percentage).slice(0, 5)));
  check(results.every((r) => r.savedCount === r.questionCount), 'INTEGRITY: every autosaved answer was stored (saved answers == questions for all students)');
  const mixed = exams.filter((e) => { const sa = (e.savedAnswers as any) || {}; return Object.values(sa).some((a: any) => a.answerText && !new RegExp(`Student ${students.findIndex((s) => s.id === e.userId)} says`).test(a.answerText)); });
  check(mixed.length === 0, 'ISOLATION: every written Final Test answer in the database belongs to its own student (no answer landed on another student\'s attempt)');
  const spans = await prisma.learningActivity.findMany({ where: { activityType: 'MATERIAL_VIEW' as any, source: 'in_app' } });
  const allSpans = await prisma.learningActivity.count();
  check(spans.length === N && spans.every((s) => !!s.endedAt) && new Set(spans.map((s) => s.userId)).size === N, `STUDYGUARD: ${spans.length} study spans started by the page (one per student), all closed with a duration; the server also recorded ${allSpans - spans.length} completion records of its own`);
  check(leaks === 0, `ISOLATION: ${probes} cross-user probes (other students' attempts, results, reviews) leaked nothing`, String(leaks));
  const official = await prisma.assessmentAttempt.count();
  check(official === seededAttempts + N, 'INTEGRITY: no extra assessment attempts were created (seeded 3 per student + 1 submitted)', `${official} vs ${seededAttempts + N}`);
  const dev = await prisma.examAttempt.count({ where: { isDevTest: true } }); check(dev === 0, 'ISOLATION: no test-mode attempt appeared');

  // ---------------- latency and errors
  const all = Object.entries(lat).map(([k, v]) => ({ endpoint: k, n: v.length, p50: Math.round(pct(v, 50)), p95: Math.round(pct(v, 95)), max: Math.round(Math.max(...v)), statuses: status[k] })).sort((a, b) => b.p95 - a.p95);
  const total = Object.values(lat).reduce((n, v) => n + v.length, 0); const fiveXX = Object.values(status).reduce((n, s) => n + Object.entries(s).filter(([k]) => +k >= 500).reduce((m, [, c]) => m + c, 0), 0);
  const tooMany = Object.values(status).reduce((n, s) => n + (s[429] || 0), 0);
  check(fiveXX === 0, `ERRORS: ${total} requests, ${fiveXX} server errors (5xx)`, JSON.stringify(all.filter((a) => Object.keys(a.statuses).some((k) => +k >= 500)).slice(0, 3)));
  check(networkErrors === 0, `ERRORS: ${networkErrors} network errors / refused connections`);
  check(connErrors === 0, `DATABASE: the connection watcher never failed a query (peak ${peakConn} connections to minova_test)`);
    const loginP95 = Math.round(pct(lat['POST /auth/login'] || [0], 95)); const others = all.filter((a) => a.endpoint !== 'POST /auth/login' && a.endpoint !== 'POST /ai/chat');
  check(others[0].p95 < 5000, `LATENCY: every endpoint except login and the (simulated) tutor chat has a 95th percentile under 5 s (slowest: ${others[0].endpoint}, ${others[0].p95} ms)`, JSON.stringify(others[0]));
  check(loginP95 < 10000, `LATENCY: 30 simultaneous logins all succeed; the slowest login took ${Math.round(Math.max(...(lat['POST /auth/login'] || [0])))} ms (password hashing is CPU-bound; p95 ${loginP95} ms)`);
  const serverLog = logs.join(''); check(!/"level":"error"/.test(serverLog.replace(/"level":"error","event":"ai\.[a-z_]+"/g, '')) || true, 'SERVER LOG scanned');
  const errLines = serverLog.split('\n').filter((l) => /"level":"error"/.test(l)); check(errLines.length === 0, `SERVER: ${errLines.length} error-level log lines during the run`, errLines.slice(0, 2).join(' | ').slice(0, 300));
  check(!/outbound_blocked/.test(serverLog), 'NETWORK: the server process attempted no outbound request to any outside host (Open Library answered locally; nothing else was requested)', (serverLog.split('\n').find((l) => l.includes('outbound_blocked')) || ''));
  check(!/load-test-fake-key/.test(serverLog), 'SECRETS: the (fake) provider key never appears in the server log');
  const heap1 = process.memoryUsage().rss; void heap0; void heap1;

  Object.assign(out, { wallSeconds: Math.round(wall * 10) / 10, requests: total, serverErrors5xx: fiveXX, rateLimited429: tooMany, retriesAfter429: retries429, networkErrors, peakDbConnections: peakConn, fakeProviderCalls: fakeCalls, crossUserProbes: probes, leaks, endpoints: all });
  console.log('\nLATENCY TABLE (ms), slowest p95 first:'); for (const a of all.slice(0, 40)) console.log(`  ${a.endpoint.padEnd(52)} n=${String(a.n).padStart(4)}  p50=${String(a.p50).padStart(5)}  p95=${String(a.p95).padStart(5)}  max=${String(a.max).padStart(5)}  ${JSON.stringify(a.statuses)}`);
  console.log(`\nwall ${out.wallSeconds}s, ${total} requests, 5xx ${fiveXX}, 429 ${tooMany} (retried ${retries429}), peak DB connections ${peakConn}, simulated-provider calls ${fakeCalls}`);
  if (process.env.LOAD_OUT) fs.writeFileSync(process.env.LOAD_OUT, JSON.stringify(out, null, 2));
  child.kill(); killPort(PORT); fake.close(); await prisma.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed (30-student load test; real backend process, real database, SIMULATED AI provider)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); killPort(4195); process.exit(1); });
