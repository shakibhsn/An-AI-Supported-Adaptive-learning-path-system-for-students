/**
 * Controlled load test: N virtual students, each from its own client address (X-Forwarded-For, the server trusts one proxy hop like the ngrok setup),
 * run a realistic session at the same time: login, dashboard, course + topics, materials, the Easy assessment (start, save, submit - written answers are
 * AI-graded through the MOCK Groq), and the Topic Final Test (state, start, open, 10 autosaves, submit, result). Measures every request.
 * While it runs, samples minova_test connections and long-running queries from pg_stat_activity.
 *   npx tsx tests/load/runLoad.ts <baseUrl> <seed.json> <offset> <users> <out.json> <mockStatsUrl> <metrics.jsonl>
 */
import '../integration/testEnv';
import fs from 'fs';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
const [base, seedFile, offsetS, usersS, outFile, mockStats, metricsFile] = process.argv.slice(2);
const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
const N = Number(usersS), OFF = Number(offsetS);
type Rec = { step: string; ms: number; status: number; err?: string };
const recs: Rec[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(150 + Math.random() * 450);

async function req(ip: string, token: string | null, method: string, path: string, step: string, body?: unknown) {
  const t0 = performance.now(); let status = 0, json: any = null, err: string | undefined;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 90000);
    const r = await fetch(base + '/api' + path, { method, signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    clearTimeout(to); status = r.status; try { json = await r.json(); } catch { /* empty */ }
  } catch (e: any) { err = e?.name === 'AbortError' ? 'timeout' : 'network: ' + String(e?.message || e).slice(0, 80); }
  recs.push({ step, ms: performance.now() - t0, status, ...(err ? { err } : {}) });
  return { status, json };
}

async function student(i: number) {
  const u = seed.users[OFF + i]; const ip = `10.${(i >> 8) & 255}.${i & 255}.${7 + (OFF % 200)}`;
  const login = await req(ip, null, 'POST', '/auth/login', 'login', { email: u.email, password: seed.password });
  const tok = login.json?.token; if (!tok) return;
  await req(ip, tok, 'GET', '/auth/me', 'me'); await req(ip, tok, 'GET', '/courses', 'courses'); await req(ip, tok, 'GET', '/progress', 'progress'); await think();
  await req(ip, tok, 'GET', `/courses/${seed.courseId}/topics`, 'topics'); await req(ip, tok, 'GET', `/topics/${seed.topicB}/materials`, 'materials'); await think();
  // Easy assessment on topic B
  await req(ip, tok, 'GET', `/topics/${seed.topicB}/assessment/state`, 'assess.state');
  const st = await req(ip, tok, 'POST', `/topics/${seed.topicB}/assessment/start`, 'assess.start', { difficulty: 'EASY' });
  const aid = st.json?.attemptId; const qs: any[] = st.json?.questions || [];
  if (aid) {
    const answers = qs.map((q) => (q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: 'A' } : { questionId: q.id, answerText: 'Arrays use contiguous memory so access takes constant time.' }));
    for (let k = 0; k < 3; k++) await think();   // untimed assessments keep answers in the page until submit (no autosave endpoint by design)
    await req(ip, tok, 'POST', `/assessment-attempts/${aid}/submit`, 'assess.submit', { answers });
  }
  await think();
  // Topic Final Test on topic A
  await req(ip, tok, 'GET', `/topics/${seed.topicA}/exam/state`, 'final.state');
  const fs_ = await req(ip, tok, 'POST', `/topics/${seed.topicA}/exam/start`, 'final.start', {});
  const fid = fs_.json?.attemptId;
  if (fid) {
    const v = await req(ip, tok, 'GET', `/exam-attempts/${fid}`, 'final.open');
    for (const q of (v.json?.questions || []).slice(0, 10)) { await req(ip, tok, 'PUT', `/exam-attempts/${fid}/answer`, 'final.save', { questionId: q.id, answerText: 'First criterion about alpha1 and second criterion about alpha2, justified.' }); await think(); }
    await req(ip, tok, 'POST', `/exam-attempts/${fid}/submit`, 'final.submit', {});
    await req(ip, tok, 'GET', `/exam-attempts/${fid}/result`, 'final.result');
  }
}

const pct = (a: number[], p: number) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]); };
(async () => {
  const conns: number[] = []; const slow = new Map<string, number>(); let sampling = true;
  const sampler = (async () => { while (sampling) { try {
    const r = (await prisma.$queryRawUnsafe(`SELECT count(*)::int n, count(*) FILTER (WHERE state='active')::int a FROM pg_stat_activity WHERE datname='minova_test'`)) as any[]; conns.push(r[0].n);
    const s = (await prisma.$queryRawUnsafe(`SELECT left(regexp_replace(query,'\\s+',' ','g'),140) q, extract(epoch from now()-query_start)*1000 ms FROM pg_stat_activity WHERE datname='minova_test' AND state='active' AND pid<>pg_backend_pid() AND now()-query_start > interval '250 milliseconds'`)) as any[];
    for (const x of s) slow.set(x.q, Math.max(slow.get(x.q) || 0, Math.round(Number(x.ms))));
  } catch { /* sampling only */ } await sleep(500); } })();
  await fetch(mockStats + '/reset', { method: 'POST' }).catch(() => undefined);
  const mStart = Date.now(); const t0 = performance.now();
  await Promise.all(Array.from({ length: N }, (_, i) => sleep(Math.random() * 3000).then(() => student(i))));   // arrivals spread over 3 s
  const wall = (performance.now() - t0) / 1000; sampling = false; await sampler;
  await sleep(1500);
  const metrics = fs.existsSync(metricsFile) ? fs.readFileSync(metricsFile, 'utf8').trim().split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((m) => m.t >= mStart - 500) : [];   // the server may be mid-write: partial lines are skipped
  const mock = await fetch(mockStats).then((r) => r.json()).catch(() => null);
  const grading = (await prisma.$queryRawUnsafe(`SELECT count(*)::int n, count(*) FILTER (WHERE status='completed')::int done, count(*) FILTER (WHERE status IN ('in_progress','grading'))::int open FROM "ExamAttempt" WHERE "userId" = ANY($1::text[])`, seed.users.slice(OFF, OFF + N).map((u: any) => u.id))) as any[];
  const aiGraded = (await prisma.$queryRawUnsafe(`SELECT count(*) FILTER (WHERE r.value->>'source'='llm')::int llm, count(*) FILTER (WHERE r.value->>'source'<>'llm' OR r.value->>'source' IS NULL)::int other FROM "ExamAttempt" a, jsonb_each(COALESCE(a.results,'{}'::jsonb)) r WHERE a."userId" = ANY($1::text[])`, seed.users.slice(OFF, OFF + N).map((u: any) => u.id))) as any[];
  const steps = [...new Set(recs.map((r) => r.step))];
  const byStep = Object.fromEntries(steps.map((s) => { const r = recs.filter((x) => x.step === s); const ms = r.map((x) => x.ms); return [s, { n: r.length, avg: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), p50: pct(ms, 50), p95: pct(ms, 95), p99: pct(ms, 99), max: Math.round(Math.max(...ms)), errors: r.filter((x) => x.err || x.status >= 400).length, statuses: [...new Set(r.map((x) => x.err || x.status))].join(',') }]; }));
  const all = recs.map((r) => r.ms);
  const res = {
    users: N, wallSeconds: Math.round(wall * 10) / 10, requests: recs.length, throughputRps: Math.round((recs.length / wall) * 10) / 10,
    avgMs: Math.round(all.reduce((a, b) => a + b, 0) / all.length), p50: pct(all, 50), p95: pct(all, 95), p99: pct(all, 99),
    httpErrorRatePct: Math.round((recs.filter((r) => r.status >= 400 || r.err).length / recs.length) * 10000) / 100, timeouts: recs.filter((r) => r.err === 'timeout').length, networkFailures: recs.filter((r) => r.err && r.err !== 'timeout').length,
    status5xx: recs.filter((r) => r.status >= 500).length, status429: recs.filter((r) => r.status === 429).length,
    completedSessions: recs.filter((r) => r.step === 'final.result' && r.status === 200).length,
    serverCpuPctMax: Math.max(0, ...metrics.map((m) => m.cpuPct)), serverCpuPctAvg: metrics.length ? Math.round(metrics.reduce((a, m) => a + m.cpuPct, 0) / metrics.length) : 0,
    serverRssMBMax: Math.max(0, ...metrics.map((m) => m.rssMB)), heapMBMax: Math.max(0, ...metrics.map((m) => m.heapMB)), eventLoopP99MaxMs: Math.max(0, ...metrics.map((m) => m.loopP99ms)),
    dbConnectionsMax: Math.max(0, ...conns), dbConnectionsAvg: conns.length ? Math.round(conns.reduce((a, b) => a + b, 0) / conns.length) : 0,
    slowQueries: [...slow.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([q, ms]) => ({ ms, q })),
    finalTestAttempts: grading[0], finalTestAnswerGrading: aiGraded[0], mockGroq: mock, byStep,
  };
  fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
  console.info(JSON.stringify({ users: N, p95: res.p95, p99: res.p99, err: res.httpErrorRatePct, done: res.completedSessions, cpuMax: res.serverCpuPctMax, dbMax: res.dbConnectionsMax, ai: res.finalTestAnswerGrading, mock }));
  await prisma.$disconnect(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
