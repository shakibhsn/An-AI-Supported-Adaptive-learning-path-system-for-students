/**
 * Pre-Day-2 capacity AUDIT runner. N synthetic students (from seedLoad.ts, isolated minova_test) run a realistic session against the REAL backend started by
 * loadServer.ts, whose AI provider is the LOCAL instrumented mock (mockGroqAudit.cjs) and whose outbound network is blocked (blockNetwork.cjs). No real provider
 * is ever contacted. Measures every request, every AI outcome, assessment grading by method, server CPU / memory / event loop and database connections.
 *
 *   npx tsx tests/load/auditLoad.ts <baseUrl> <seed.json> <offset> <users> <scenario> <out.json> <mockStatsUrl> <metrics.jsonl>
 * scenarios: normal | heavy | burstchat | burstadvisor | burstgrade
 */
import '../integration/testEnv';
import fs from 'fs';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
const [base, seedFile, offsetS, usersS, scenario, outFile, mockStats, metricsFile] = process.argv.slice(2);
const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
const N = Number(usersS), OFF = Number(offsetS);
type Rec = { step: string; ms: number; status: number; err?: string };
const recs: Rec[] = [];
const ai: { kind: string; outcome: string }[] = [];
const grading = { llm: 0, keyword: 0, other: 0, submits: 0 };
let completed = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(250 + Math.random() * 600);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const T0 = Date.now();
const at = (secFromStart: number) => sleep(Math.max(0, T0 + secFromStart * 1000 - Date.now()));

async function req(ip: string, token: string | null, method: string, path: string, step: string, body?: unknown) {
  const t0 = performance.now(); let status = 0, json: any = null, err: string | undefined;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 100000);
    const r = await fetch(base + '/api' + path, { method, signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    clearTimeout(to); status = r.status; try { json = await r.json(); } catch { /* empty */ }
  } catch (e: any) { err = e?.name === 'AbortError' ? 'timeout' : 'network: ' + String(e?.message || e).slice(0, 80); }
  recs.push({ step, ms: performance.now() - t0, status, ...(err ? { err } : {}) });
  return { status, json };
}

type S = { ip: string; tok: string };
const advisor = async (s: S) => { const r = await req(s.ip, s.tok, 'POST', '/ai/advisor', 'ai.advisor', { courseId: seed.courseId }); ai.push({ kind: 'advisor', outcome: r.status !== 200 ? 'http' + r.status : r.json?.success === true ? (r.json.cached ? 'ok_cached' : 'ok') : r.json?.enabled === false ? 'disabled' : 'unavailable' }); };
const chat = async (s: S, n: number) => { const r = await req(s.ip, s.tok, 'POST', '/ai/chat', 'ai.chat', { courseId: seed.courseId, topic: 'Arrays', mastery: 40, learningPath: ['Arrays', 'Stacks'], message: `Question ${n}: why is array access O(1) and how does it compare to a linked list?` }); ai.push({ kind: 'chat', outcome: r.status !== 200 ? 'http' + r.status : r.json?.source === 'llm' ? 'ok' : 'fallback' }); };
const plan = async (s: S) => { const r = await req(s.ip, s.tok, 'POST', '/ai/personalize', 'ai.personalize', { courseId: seed.courseId, weakTopics: [{ name: 'Arrays', mastery: 40 }], learningPath: ['Arrays', 'Stacks'], studyTimeMinutes: 60 }); ai.push({ kind: 'personalize', outcome: r.status !== 200 ? 'http' + r.status : r.json?.source === 'llm' ? 'ok' : 'fallback' }); };
const analyze = async (s: S) => { const r = await req(s.ip, s.tok, 'POST', '/ai/analyze-progress', 'ai.analyze', { courseId: seed.courseId }); ai.push({ kind: 'analyze', outcome: r.status !== 200 ? 'http' + r.status : r.json?.source === 'ai' || r.json?.source === 'llm' ? 'ok' : 'fallback' }); };
async function startAssessment(s: S) { const st = await req(s.ip, s.tok, 'POST', `/topics/${seed.topicB}/assessment/start`, 'assess.start', { difficulty: 'EASY' }); return { aid: st.json?.attemptId as string | undefined, qs: (st.json?.questions || []) as any[] }; }
async function submitAssessment(s: S, a: { aid?: string; qs: any[] }) {
  if (!a.aid) return;
  const answers = a.qs.map((q) => (q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: 'A' } : { questionId: q.id, answerText: 'Arrays store elements contiguously, so the address of any element is computed directly from its index.' }));
  const r = await req(s.ip, s.tok, 'POST', `/assessment-attempts/${a.aid}/submit`, 'assess.submit', { answers }); grading.submits++;
  for (const v of Object.values(r.json?.results || {}) as any[]) { if (v.questionType === 'MCQ') continue; if (v.provider === 'keyword') grading.keyword++; else if (v.source === 'llm') grading.llm++; else grading.other++; }
}

async function common(i: number): Promise<S | null> {
  const u = seed.users[OFF + i]; const ip = `10.${(i >> 8) & 255}.${i & 255}.${9 + (OFF % 200)}`;
  const login = await req(ip, null, 'POST', '/auth/login', 'login', { email: u.email, password: seed.password }); const tok = login.json?.token; if (!tok) return null;
  const s = { ip, tok };
  await req(ip, tok, 'GET', '/auth/me', 'me'); await req(ip, tok, 'GET', '/courses', 'courses'); await req(ip, tok, 'GET', '/progress', 'progress');
  await req(ip, tok, 'GET', '/profile/summary', 'summary'); await req(ip, tok, 'GET', '/profile/focus', 'focus'); await req(ip, tok, 'GET', '/profile/activity?limit=5', 'activity'); await think();
  await req(ip, tok, 'GET', `/courses/${seed.courseId}/topics`, 'topics'); await req(ip, tok, 'GET', `/topics/${seed.topicB}/materials`, 'materials'); await req(ip, tok, 'GET', `/learning-path/${seed.courseId}`, 'path'); await think();
  const sp = await req(ip, tok, 'POST', '/activity/start', 'sg.start', { courseId: seed.courseId, topicId: seed.topicB, activityType: 'MATERIAL_VIEW', source: 'in_app' });
  const aid = sp.json?.id; const pr = await req(ip, tok, 'GET', `/topics/${seed.topicB}/practice/next?count=5`, 'practice.next');
  if (aid) { await sleep(500); await req(ip, tok, 'POST', `/activity/${aid}/heartbeat`, 'sg.heartbeat', { durationSeconds: 1 }); }
  const qs: any[] = pr.json?.questions || [];
  if (qs.length) await req(ip, tok, 'POST', '/practice/submit', 'practice.submit', { courseId: seed.courseId, topicId: seed.topicB, answers: qs.map((q) => ({ questionId: q.id, selectedAnswer: 'A' })) });
  if (aid) await req(ip, tok, 'POST', `/activity/${aid}/end`, 'sg.end', { durationSeconds: 2 });
  return s;
}

async function student(i: number) {
  await sleep(rnd(0, scenario.startsWith('burst') ? 5000 : 10000));                 // arrivals: the lab opens its laptops within a few seconds
  const s = await common(i); if (!s) return;
  if (scenario === 'normal') {
    await at(rnd(12, 50)); await advisor(s);                                         // opening the Course page asks for the adaptive recommendation (automatic)
    if (Math.random() < 0.30) { await at(rnd(14, 52)); await plan(s); }             // opening AI Study Plan asks for the plan (automatic)
    if (Math.random() < 0.25) { await at(rnd(14, 55)); await chat(s, 1); }          // an occasional tutor question
    if (Math.random() < 0.10) { await at(rnd(20, 55)); await analyze(s); }
    if (Math.random() < 0.50) { const a = await startAssessment(s); await at(rnd(25, 55)); await submitAssessment(s, a); }
  } else if (scenario === 'heavy') {
    await at(rnd(12, 30)); await advisor(s); await plan(s);
    const a = await startAssessment(s);
    for (let k = 1; k <= 3; k++) { await at(rnd(14 + k * 6, 24 + k * 8)); await chat(s, k); }
    await analyze(s); await at(rnd(40, 58)); await submitAssessment(s, a);
  } else if (scenario === 'burstchat') { await at(18); await chat(s, 1); }
  else if (scenario === 'burstadvisor') { await at(18); await advisor(s); }
  else if (scenario === 'burstgrade') { const a = await startAssessment(s); await at(18); await submitAssessment(s, a); }
  completed++;
}

const pct = (a: number[], p: number) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]); };
(async () => {
  const conns: number[] = []; let sampling = true;
  const sampler = (async () => { while (sampling) { try { const r = (await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM pg_stat_activity WHERE datname='minova_test'`)) as any[]; conns.push(r[0].n); } catch { /* sampling only */ } await sleep(500); } })();
  await fetch(mockStats + '/reset', { method: 'POST' }).catch(() => undefined);
  const mStart = Date.now(); const t0 = performance.now();
  await Promise.all(Array.from({ length: N }, (_, i) => student(i).catch((e) => { recs.push({ step: 'session.exception', ms: 0, status: 0, err: String(e).slice(0, 80) }); })));
  const wall = (performance.now() - t0) / 1000; sampling = false; await sampler; await sleep(1200);
  const metrics = fs.existsSync(metricsFile) ? fs.readFileSync(metricsFile, 'utf8').trim().split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((m) => m.t >= mStart - 500) : [];
  const mock = (await fetch(mockStats).then((r) => r.json()).catch(() => null)) as Record<string, any> | null;
  const steps = [...new Set(recs.map((r) => r.step))];
  const byStep = Object.fromEntries(steps.map((st) => { const r = recs.filter((x) => x.step === st); const ms = r.map((x) => x.ms); const codes: Record<string, number> = {}; r.forEach((x) => { const k = x.err ? 'err:' + x.err.split(':')[0] : String(x.status); codes[k] = (codes[k] || 0) + 1; }); return [st, { n: r.length, avg: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), p50: pct(ms, 50), p95: pct(ms, 95), max: Math.round(Math.max(...ms)), codes }]; }));
  const nonAi = recs.filter((r) => !r.step.startsWith('ai.') && r.step !== 'assess.submit').map((r) => r.ms);
  const tally = (kind: string) => { const o: Record<string, number> = {}; ai.filter((a) => a.kind === kind).forEach((a) => { o[a.outcome] = (o[a.outcome] || 0) + 1; }); return o; };
  const res = {
    scenario, users: N, wallSeconds: Math.round(wall * 10) / 10, completedSessions: completed, requests: recs.length,
    successfulRequests: recs.filter((r) => r.status >= 200 && r.status < 400 && !r.err).length, failedRequests: recs.filter((r) => r.status >= 400 || r.err).length,
    status429: recs.filter((r) => r.status === 429).length, status5xx: recs.filter((r) => r.status >= 500).length, timeouts: recs.filter((r) => r.err === 'timeout').length,
    appLatencyNonAi: { avg: Math.round(nonAi.reduce((a, b) => a + b, 0) / (nonAi.length || 1)), p50: pct(nonAi, 50), p95: pct(nonAi, 95), p99: pct(nonAi, 99) },
    serverCpuPctMax: Math.max(0, ...metrics.map((m: any) => m.cpuPct)), serverCpuPctAvg: metrics.length ? Math.round(metrics.reduce((a: number, m: any) => a + m.cpuPct, 0) / metrics.length) : 0,
    serverRssMBMax: Math.max(0, ...metrics.map((m: any) => m.rssMB)), eventLoopP99MaxMs: Math.max(0, ...metrics.map((m: any) => m.loopP99ms)),
    dbConnectionsMax: Math.max(0, ...conns),
    aiOutcomes: { chat: tally('chat'), advisor: tally('advisor'), personalize: tally('personalize'), analyze: tally('analyze') }, assessmentGradingOfWrittenAnswers: grading, mockProvider: mock, byStep,
  };
  fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
  console.info(JSON.stringify({ scenario, users: N, ok: res.successfulRequests, failed: res.failedRequests, p95: res.appLatencyNonAi.p95, login: byStep.login && { p95: byStep.login.p95, max: byStep.login.max }, cpuMax: res.serverCpuPctMax, mock: mock && { accepted: mock.accepted, rpm429: mock.rejectedRpm, tpm429: mock.rejectedTpm, peakRpm: mock.peakRpm, peakTpm: mock.peakTpm }, ai: res.aiOutcomes, grading }));
  await prisma.$disconnect(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
