/**
 * StudyGuard data integrity (real Express app + isolated `minova_test`):
 *  - the client's duration is a claim, clamped to the SERVER-measured elapsed time (a forged "6 hours" cannot be recorded)
 *  - a span that has ended can never be reopened or rewritten (late / duplicate heartbeat, repeated end)
 *  - duplicate heartbeats never accumulate; negative / non-numeric durations are rejected
 *  - a student's spans and summary are their own: another student (or a developer account) can neither read, change nor add to them
 *
 * Run: npm run test:studyguard
 */
import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const A = require('../src/services/activity.service') as typeof import('../src/services/activity.service');

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined; console.error = () => undefined;

let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json };
}

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // ---- the pure rule
  const t0 = new Date('2026-01-01T10:00:00Z'); const at = (s: number) => t0.getTime() + s * 1000;
  check(A.acceptedDuration(30, t0, at(60)).seconds === 30 && !A.acceptedDuration(30, t0, at(60)).clamped, 'rule: an honest duration below the elapsed time is accepted as is');
  check(A.acceptedDuration(21600, t0, at(60)).seconds === 60 + A.ELAPSED_TOLERANCE_SECONDS && A.acceptedDuration(21600, t0, at(60)).clamped, 'rule: a forged 6-hour claim after 60 s is clamped to the real elapsed time (+ network slack)');
  check(A.acceptedDuration(100, t0, at(-500)).seconds <= A.ELAPSED_TOLERANCE_SECONDS, 'rule: a start time in the future (clock skew) can never grant time');
  check(A.acceptedDuration(NaN, t0, at(60)).seconds === 0 && A.acceptedDuration(-5, t0, at(60)).seconds === 0, 'rule: NaN / negative claims become 0');
  check(A.acceptedDuration(9e9, t0, at(9e6)).seconds === A.MAX_SPAN_SECONDS, 'rule: nothing above the 6-hour ceiling, ever');

  const course = await prisma.course.create({ data: { code: 'SGI', name: 'StudyGuard Integrity' } });
  const mk = async (n: string, role?: string) => { const u = await prisma.user.create({ data: { name: n, studentId: `SGI-${n}`, email: `${n}@example.test`, passwordHash: 'x' } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role: role as never } }).catch(() => undefined); return { u, token: signToken({ userId: u.id, email: u.email }) }; };
  const S = await mk('s1'); const O = await mk('other');

  const start = await api('POST', '/api/activity/start', S.token, { courseId: course.id, activityType: 'READING' });
  const id = start.json.id as string;
  check(start.status === 201 && !!id, 'a span can be started');

  // forged long duration right after start
  const forged = await api('POST', `/api/activity/${id}/heartbeat`, S.token, { durationSeconds: 21600 });
  check(forged.status === 200 && forged.json.clamped === true && forged.json.durationSeconds <= 30, 'API: a forged 6-hour heartbeat 1 s after start is clamped', JSON.stringify(forged.json));
  check((await api('POST', `/api/activity/${id}/heartbeat`, S.token, { durationSeconds: -1 })).status === 400 && (await api('POST', `/api/activity/${id}/heartbeat`, S.token, { durationSeconds: 'abc' })).status === 400, 'API: negative and non-numeric durations are rejected (400)');

  // duplicate heartbeats do not accumulate
  await prisma.learningActivity.update({ where: { id }, data: { startedAt: new Date(Date.now() - 100_000) } });
  const h1 = await api('POST', `/api/activity/${id}/heartbeat`, S.token, { durationSeconds: 40 });
  const h2 = await api('POST', `/api/activity/${id}/heartbeat`, S.token, { durationSeconds: 40 });
  check(h1.json.durationSeconds === 40 && h2.json.durationSeconds === 40 && h2.json.ignored === false, 'API: the same heartbeat sent twice records 40 s, not 80');

  // another student cannot touch it
  check((await api('POST', `/api/activity/${id}/heartbeat`, O.token, { durationSeconds: 5 })).status === 404 && (await api('POST', `/api/activity/${id}/end`, O.token, { durationSeconds: 5 })).status === 404, 'API: another student cannot heartbeat or end my span (404)');

  // end, then late heartbeat / repeated end
  const end = await api('POST', `/api/activity/${id}/end`, S.token, { durationSeconds: 60 });
  const row1 = await prisma.learningActivity.findUniqueOrThrow({ where: { id } });
  check(end.status === 200 && end.json.durationSeconds === 60 && !!row1.endedAt, 'API: the span ends with the accepted duration');
  const late = await api('POST', `/api/activity/${id}/heartbeat`, S.token, { durationSeconds: 90 });
  const again = await api('POST', `/api/activity/${id}/end`, S.token, { durationSeconds: 95 });
  const row2 = await prisma.learningActivity.findUniqueOrThrow({ where: { id } });
  check(late.json.ignored === true && again.json.ignored === true && row2.durationSeconds === 60 && row2.endedAt!.getTime() === row1.endedAt!.getTime(), 'API: a heartbeat or a second end after the span ended changes NOTHING (not reopened, not rewritten)', JSON.stringify([late.json, again.json, row2.durationSeconds]));

  // concurrent end + heartbeat: whichever order, the ended span keeps one consistent final state
  const s2 = await api('POST', '/api/activity/start', S.token, { courseId: course.id, activityType: 'QUIZ' });
  await prisma.learningActivity.update({ where: { id: s2.json.id }, data: { startedAt: new Date(Date.now() - 200_000) } });
  await Promise.all([api('POST', `/api/activity/${s2.json.id}/heartbeat`, S.token, { durationSeconds: 150 }), api('POST', `/api/activity/${s2.json.id}/end`, S.token, { durationSeconds: 120 })]);
  const raced = await prisma.learningActivity.findUniqueOrThrow({ where: { id: s2.json.id } });
  check(!!raced.endedAt && (raced.durationSeconds === 120 || raced.durationSeconds === 150), 'a heartbeat racing the end leaves the span ended with one of the two real values', String(raced.durationSeconds));
  const settled = raced.durationSeconds;
  await api('POST', `/api/activity/${s2.json.id}/heartbeat`, S.token, { durationSeconds: 199 });
  check((await prisma.learningActivity.findUniqueOrThrow({ where: { id: s2.json.id } })).durationSeconds === settled, 'and a later heartbeat still cannot change it');

  // pause / resume are client-side: the server just sees a smaller running total than the elapsed time
  const s3 = await api('POST', '/api/activity/start', S.token, { courseId: course.id, activityType: 'MATERIAL_VIEW' });
  await prisma.learningActivity.update({ where: { id: s3.json.id }, data: { startedAt: new Date(Date.now() - 600_000) } });
  await api('POST', `/api/activity/${s3.json.id}/heartbeat`, S.token, { durationSeconds: 120 });     // 10 minutes elapsed, only 2 active (paused / idle the rest)
  await api('POST', `/api/activity/${s3.json.id}/end`, S.token, { durationSeconds: 150 });
  check((await prisma.learningActivity.findUniqueOrThrow({ where: { id: s3.json.id } })).durationSeconds === 150, 'a paused/idle span is recorded with its ACTIVE seconds (150 of 600 elapsed), not the elapsed time');

  // external opens carry no duration
  const inst = await api('POST', '/api/activity/instant', S.token, { courseId: course.id, activityType: 'MATERIAL_VIEW', source: 'external' });
  check(inst.status === 201 && (await prisma.learningActivity.findUniqueOrThrow({ where: { id: inst.json.id } })).durationSeconds === 0, 'leaving for an external material logs an open with 0 seconds (the app never claims to know the time spent outside)');

  // summary isolation
  const sumS = await api('GET', `/api/activity/summary?courseId=${course.id}`, S.token);
  const sumO = await api('GET', `/api/activity/summary?courseId=${course.id}`, O.token);
  check(sumS.json.totalSeconds === 60 + settled + 150 && sumO.json.totalSeconds === 0, 'summary: each student sees only their own time; the other student has 0', JSON.stringify([sumS.json.totalSeconds, sumO.json.totalSeconds]));

  say(`\n${passed} passed, ${failed} failed (StudyGuard integrity)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
