/**
 * HTTP-level test of the Developer student directory, batch testing grants, monitor and history against the REAL Express app and the isolated
 * `minova_test` PostgreSQL (real concurrent connections). Run: npx tsx tests/v2/testingAccessHttp.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true';
process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
import http from 'http';
import type { AddressInfo } from 'net';
import { check, finish } from './harness';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(base + '/api' + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mk = async (name: string, sid: string, email: string, role?: string) => { const u = await prisma.user.create({ data: { name, studentId: sid, email, passwordHash: '$2a$10$SECRETHASHVALUE' } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role } }); return { id: u.id, email, token: signToken({ userId: u.id, email }) }; };
const official = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "TopicExamResult") e`)) as any[])[0]);

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'connected to minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dev = await mk('Dev Person', 'DEV-1', 'dev@uiu.test', 'DEVELOPER');
  const a1 = await mk('Rahim Uddin', '011221001', 'rahim.uddin@uiu.test'), a2 = await mk('Rahim Uddin', '011221002', 'rahim2@uiu.test'), a3 = await mk('Karim Ali', '011221003', 'karim@uiu.test');
  const bulk: Awaited<ReturnType<typeof mk>>[] = []; for (let i = 0; i < 40; i++) bulk.push(await mk('Bulk ' + i, '0113' + String(10000 + i), `bulk${i}@uiu.test`));
  const course = await prisma.course.create({ data: { code: 'TA', name: 'Testing access course' } });
  const t1 = await prisma.topic.create({ data: { courseId: course.id, name: 'Alpha' } }), t2 = await prisma.topic.create({ data: { courseId: course.id, name: 'Beta' } });
  for (const t of [t1, t2]) for (const d of ['EASY', 'MEDIUM', 'HARD']) {
    for (let i = 0; i < 7; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `${t.name} ${d} mcq ${i}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Opt ${l}` })), correctAnswer: 'A', difficulty: d, questionType: 'MCQ', subtopic: i % 2 ? 'S1' : 'S2', maxScore: 1 } });
    for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `${t.name} ${d} short ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'SHORT_ANSWER', subtopic: 'S1', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
    for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `${t.name} ${d} problem ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'PROBLEM_SOLVING', subtopic: 'S2', expectedConcepts: ['gamma concept', 'delta concept'], maxScore: 3 } });
  }
  const snap0 = await official();

  // ---------------------------------------------------------------- authorization and privacy
  check((await api('GET', '/dev/students?q=rahim', null)).status === 401, 'no login: 401 on the student directory');
  check((await api('GET', '/dev/students?q=rahim', a1.token)).status === 404 && (await api('GET', '/dev/testing-monitor', a1.token)).status === 404 && (await api('POST', '/dev/testing-overrides/batch', a1.token, {})).status === 404 && (await api('GET', `/dev/students/${a2.id}/testing-history`, a1.token)).status === 404, 'a student gets 404 on the directory, monitor, batch grant and history (no other student\'s data is reachable)');
  const dir = await api('GET', '/dev/students?q=rahim', dev.token);
  check(dir.status === 200 && dir.json.total === 2 && dir.json.students.length === 2, 'the Developer finds both students named Rahim');
  const raw = JSON.stringify(dir.json);
  check(!/SECRETHASH|passwordHash|"token"/i.test(raw) && Object.keys(dir.json.students[0]).sort().join() === 'email,id,name,notSelectableReason,registeredAt,role,selectable,studentId', 'the directory returns identification fields only: no password hash, no token');
  check((await api('GET', '/dev/students?q=011221002', dev.token)).json.students[0].email === 'rahim2@uiu.test', 'search by exact Student ID returns the right account');
  check((await api('GET', '/dev/students?q=0112210', dev.token)).json.total === 3, 'search by partial Student ID');
  check((await api('GET', '/dev/students?q=karim%40uiu', dev.token)).json.students[0].id === a3.id, 'search by email');
  check((await api('GET', '/dev/students?q=&limit=25&offset=25', dev.token)).json.total === 44, 'the directory covers every registered account (44 here), paged - no 25-30 limit');

  // ---------------------------------------------------------------- multi-student grants
  const exp = { durationHours: 24 };
  const body = (students: any[], items: any[], extra: any = {}) => ({ courseCode: 'TA', students, items, reason: 'demonstration through the HTTP test', ...exp, ...extra });
  const sel = (u: any, sid: string) => ({ userId: u.id, expectedEmail: u.email, expectedStudentId: sid });
  const items = [{ type: 'TOPIC_ASSESSMENT', topicIds: [t1.id, t2.id], difficulties: ['EASY', 'MEDIUM'] }, { type: 'COURSE_EXAM' }];
  const b1 = await api('POST', '/dev/testing-overrides/batch', dev.token, body([sel(a1, '011221001'), sel(a2, '011221002')], items));
  check(b1.status === 200 && b1.json.totals.grantsCreated === 10 && b1.json.results.every((r: any) => r.status === 'GRANTED'), 'two selected students each get 5 grants (2 topics x Easy/Medium + course exam)', JSON.stringify(b1.json?.totals));
  check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId" = ANY($1::text[])`, [a3.id, ...bulk.map((b) => b.id)])) as any[])[0].n === 0, 'unselected students received nothing');
  check(((await prisma.$queryRawUnsafe(`SELECT count(DISTINCT "grantedById")::int n FROM "TestingOverride"`)) as any[])[0].n === 1 && ((await prisma.$queryRawUnsafe(`SELECT "grantedById" g FROM "TestingOverride" LIMIT 1`)) as any[])[0].g === dev.id, 'every grant records the granting Developer');
  const own = await api('GET', '/testing-sessions', a1.token);
  check(own.status === 200 && own.json.sessions.length === 5 && own.json.sessions.every((s: any) => s.courseCode === 'TA'), 'student 1 sees only their own 5 grants on their own account');
  check((await api('GET', '/testing-sessions', a3.token)).json.sessions.length === 0, 'an unselected student sees none');
  const g1 = own.json.sessions.find((s: any) => s.topicName === 'Alpha' && s.difficulty === 'EASY');
  check((await api('POST', `/testing-assessments/${g1.overrideId}/start`, a2.token)).status === 404, 'a grant for one student cannot be used by another (404)');
  // duplicates, concurrency on real connections
  const dup = await api('POST', '/dev/testing-overrides/batch', dev.token, body([sel(a1, '011221001'), sel(a2, '011221002')], items));
  check(dup.json.totals.grantsCreated === 0 && dup.json.results.every((r: any) => r.status === 'ALREADY_ACTIVE'), 'sending the same request again creates no duplicates');
  const racers = await Promise.all([1, 2, 3, 4, 5, 6].map(() => api('POST', '/dev/testing-overrides/batch', dev.token, body([sel(a3, '011221003')], [{ type: 'TOPIC_ASSESSMENT', topicIds: [t1.id], difficulties: ['HARD'] }]))));
  check(racers.reduce((n, r) => n + (r.json?.totals?.grantsCreated ?? 0), 0) === 1 && ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId"=$1`, a3.id)) as any[])[0].n === 1, 'six simultaneous identical requests (real database connections) create exactly one grant');
  // identity checks
  const idc = await api('POST', '/dev/testing-overrides/batch', dev.token, body([{ userId: bulk[0].id, expectedEmail: 'someone.else@uiu.test' }, { userId: bulk[1].id, expectedStudentId: 'WRONG' }, sel(bulk[2], '0113' + String(10002)), { userId: dev.id }, { userId: 'ghost' }], [{ type: 'TOPIC_ASSESSMENT', topicIds: [t1.id], difficulties: ['EASY'] }]));
  const m = Object.fromEntries(idc.json.results.map((r: any) => [r.userId, r]));
  check(m[bulk[0].id].error.code === 'IDENTITY_MISMATCH' && m[bulk[1].id].error.code === 'IDENTITY_MISMATCH' && m[bulk[2].id].status === 'GRANTED' && m[dev.id].error.code === 'SELF_GRANT' && m.ghost.error.code === 'NOT_FOUND', 'a wrong confirmed email / Student ID, yourself and an unknown account are refused per student; the correct one succeeds');
  check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId" = ANY($1::text[])`, [bulk[0].id, bulk[1].id])) as any[])[0].n === 0, 'a refused student has no grant');
  // 40 students at once
  const big = await api('POST', '/dev/testing-overrides/batch', dev.token, body(bulk.slice(3).map((b, i) => sel(b, '0113' + String(10003 + i))), [{ type: 'TOPIC_ASSESSMENT', topicIds: [t2.id], difficulties: ['EASY'] }]));
  check(big.json.totals.granted === 37 && big.json.totals.failed === 0, '37 more students in one request (no 25-30 limit)', JSON.stringify(big.json?.totals));
  // validation
  check((await api('POST', '/dev/testing-overrides/batch', dev.token, body([sel(a1, '011221001')], items, { reason: 'short' }))).json.code === 'REASON_REQUIRED', 'a short reason is refused');
  check((await api('POST', '/dev/testing-overrides/batch', dev.token, body([sel(a1, '011221001')], []))).json.code === 'NO_ASSESSMENTS', 'no assessment selected is refused (nothing opens by default)');
  check((await api('POST', '/dev/testing-overrides/batch', dev.token, body([sel(a1, '011221001')], items, { durationHours: 24 * 31 }))).json.code === 'INVALID_EXPIRY', 'more than 30 days is refused');

  // ---------------------------------------------------------------- the student completes one; monitor and history
  const s = (await api('POST', `/testing-assessments/${g1.overrideId}/start`, a1.token)); check(s.status === 201, 'the student starts the granted Easy assessment on their own account');
  const mid = await api('GET', '/dev/testing-monitor?course=TA&student=011221001', dev.token);
  check(mid.json.rows.some((r: any) => r.state === 'TESTING') && mid.json.counts.TESTING === 1, 'the Developer monitor shows the student as testing now');
  const sub = await api('POST', `/testing-assessment-attempts/${s.json.attemptId}/submit`, a1.token, { answers: [] }); check(sub.status === 200, 'the student submits');
  const done = await api('GET', '/dev/testing-monitor?course=TA&student=011221001&state=COMPLETED', dev.token);
  check(done.json.rows.length === 1 && done.json.rows[0].attempts[0].status === 'completed' && done.json.rows[0].label === 'TESTING_SESSION - NOT COUNTED', 'the monitor shows the completed attempt with its result, labelled TESTING_SESSION - NOT COUNTED');
  check((await api('GET', '/dev/testing-monitor?course=TA&level=MEDIUM', dev.token)).json.rows.every((r: any) => r.difficulty === 'MEDIUM') && (await api('GET', '/dev/testing-monitor?course=TA&scope=COURSE_EXAM', dev.token)).json.rows.every((r: any) => r.scopeType === 'COURSE_EXAM'), 'monitor filters by level and by course final exam');
  const hist = await api('GET', `/dev/students/${a1.id}/testing-history`, dev.token);
  check(hist.status === 200 && hist.json.student.email === 'rahim.uddin@uiu.test' && hist.json.grants.length === 5 && hist.json.grants.every((g: any) => g.student.id === a1.id) && !/SECRETHASH/.test(JSON.stringify(hist.json)), 'one student\'s testing history opens for the Developer (only theirs; no credentials; no login as the student)');
  // revoke through the existing endpoint; expiry/revocation enforced for new attempts
  const g2 = own.json.sessions.find((x: any) => x.topicName === 'Beta' && x.difficulty === 'MEDIUM');
  check((await api('POST', `/dev/testing-overrides/${g2.overrideId}/revoke`, dev.token, { reason: 'revoked by the test' })).status === 200, 'the Developer revokes one grant');
  check((await api('POST', `/testing-assessments/${g2.overrideId}/start`, a1.token)).json.code === 'OVERRIDE_REVOKED', 'a revoked grant cannot start a new attempt (server-side)');
  await prisma.$executeRawUnsafe(`UPDATE "TestingOverride" SET "createdAt" = now() at time zone 'utc' - interval '2 hours', "expiresAt" = now() at time zone 'utc' - interval '1 hour' WHERE id=$1`, own.json.sessions.find((x: any) => x.topicName === 'Beta' && x.difficulty === 'EASY').overrideId);
  check((await api('POST', `/testing-assessments/${own.json.sessions.find((x: any) => x.topicName === 'Beta' && x.difficulty === 'EASY').overrideId}/start`, a1.token)).json.code === 'OVERRIDE_EXPIRED', 'an expired grant cannot start a new attempt (server-side)');
  const states = (await api('GET', '/dev/testing-monitor?course=TA&student=011221001', dev.token)).json.rows.map((r: any) => r.state);
  check(states.includes('REVOKED') && states.includes('EXPIRED') && states.includes('COMPLETED'), 'the monitor shows revoked, expired and completed grants');
  // official data untouched
  check((await official()) === snap0, 'ISOLATION: no official attempt, mastery, activity, learning path or result changed during the whole run');
  check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_GRANT'`)) as any[])[0].n >= 50, 'grants are audited');
  server.close(); await prisma.$disconnect();
  finish('Developer testing access over HTTP on minova_test (real Express app + PostgreSQL, concurrent connections)');
})().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
