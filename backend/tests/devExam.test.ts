/**
 * Phase 5a: developer testing tools, end to end on the real Express app + real `minova_test` PostgreSQL.
 * Authorization matrix, role-from-database, isolated test attempts (enumerate-all-tables proof), reset safety,
 * short timers / expire-now / autofill through the REAL exam engine.
 *
 * Run: npm run test:dev-exam
 */
import './integration/testEnv';
import fs from 'fs';
import path from 'path';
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
const { getExamUnlock } = require('../src/services/examEligibility.service') as typeof import('../src/services/examEligibility.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { decide } = require('../scripts/bootstrapDeveloper') as typeof import('../scripts/bootstrapDeveloper');

let passed = 0, failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined;
console.error = () => undefined;

let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function newUser(tag: string, role?: 'DEVELOPER' | 'ADMIN') {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `DV ${tag} ${n}`, studentId: `DV-${n}-${Date.now()}`, email: `dv-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];
async function makeTopic(courseId: string, name: string) {
  const topic = await prisma.topic.create({ data: { courseId, name } });
  for (let i = 0; i < 18; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} MCQ ${i}`, difficulty: 'EASY', questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l} ${i}` })), correctAnswer: ['A', 'B', 'C', 'D'][i % 4], maxScore: 1 } });
  for (let i = 0; i < 6; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} SA ${i}`, difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: subs[i % 4], options: [], correctAnswer: '', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
  for (let i = 0; i < 6; i++) await prisma.practiceQuestion.create({ data: { courseId, topicId: topic.id, question: `${name} PS ${i}`, difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: subs[i % 4], options: [], correctAnswer: '', expectedConcepts: ['step one', 'step two'], maxScore: 4 } });
  return topic;
}

/** content checksum of every table except the two the developer tools are ALLOWED to write */
async function fingerprint(except: string[]) {
  const tables = ((await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog') ORDER BY 1`)) as { tablename: string }[]).map((t) => t.tablename).filter((t) => !except.includes(t));
  const out: Record<string, string> = {};
  for (const t of tables) out[t] = ((await prisma.$queryRawUnsafe(`SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS f FROM "${t}" x`)) as { f: string }[])[0].f;
  return out;
}

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'DVC', name: 'Dev Course' } });
  const T = await makeTopic(course.id, 'Linked Lists');
  const dev = await newUser('dev', 'DEVELOPER');
  const dev2 = await newUser('dev2', 'DEVELOPER');
  const admin = await newUser('admin', 'ADMIN');
  const student = await newUser('student');
  const D = '/api/dev/exam';

  // ===================== AUTHORIZATION MATRIX =====================
  check((await api('GET', `${D}/me`, null)).status === 401, 'no login => 401');
  check((await api('GET', `${D}/me`, 'forged.token.value')).status === 401, 'a forged token => 401');
  const forged = signToken({ userId: dev.user.id, email: dev.user.email });
  check(!/role/i.test(Buffer.from(forged.split('.')[1], 'base64').toString()), 'the JWT carries no role claim (the role can only come from the database)');
  const calls: [string, string, unknown?][] = [['GET', `${D}/me`], ['GET', `${D}/topics/${T.id}/preview`], ['PUT', `${D}/topics/${T.id}/override`, { enabled: true }], ['POST', `${D}/topics/${T.id}/attempts`, {}], ['DELETE', `${D}/topics/${T.id}/attempts`, { confirm: true }], ['POST', `${D}/attempts/x/autofill`, { mode: 'all' }], ['POST', `${D}/attempts/x/expire-now`, {}]];
  for (const [m, p, b] of calls) check((await api(m, p, student.token, b)).status === 404, `student => 404 on ${m} ${p.replace(T.id, ':topic')}`);
  check((await prisma.userRole.count({ where: { userId: student.user.id } })) === 0, 'student probing the tools created no role row');
  const esc = await api('POST', '/api/auth/profile', student.token, { role: 'DEVELOPER', name: 'x' });
  check((await prisma.userRole.count({ where: { userId: student.user.id } })) === 0, `a student cannot grant themselves a role through the API (profile answered ${esc.status})`);
  check((await api('GET', `${D}/me`, student.token)).status === 404 && (await api('GET', `${D}/me`, dev.token)).status === 200, 'student 404, developer 200');
  const me = await api('GET', `${D}/me`, dev.token);
  check(me.json.allowed === true && me.json.role === 'DEVELOPER', 'GET /me reports the database role');
  check((await api('GET', `${D}/me`, admin.token)).json.role === 'ADMIN', 'admin is allowed too');

  for (const [label, set] of [['switch off', () => { process.env.DEV_TOOLS_ENABLED = 'false'; }], ['switch unset', () => { delete process.env.DEV_TOOLS_ENABLED; }], ['NODE_ENV=production', () => { process.env.NODE_ENV = 'production'; }], ['NODE_ENV unset', () => { delete process.env.NODE_ENV; }], ['NODE_ENV=staging', () => { process.env.NODE_ENV = 'staging'; }]] as [string, () => void][]) {
    const keep = { f: process.env.DEV_TOOLS_ENABLED, n: process.env.NODE_ENV };
    set();
    const r = await api('GET', `${D}/me`, dev.token);
    check(r.status === 404, `developer is refused when ${label}`);
    process.env.DEV_TOOLS_ENABLED = keep.f; process.env.NODE_ENV = keep.n;
  }
  await prisma.userRole.update({ where: { userId: dev2.user.id }, data: { role: 'STUDENT' } });
  check((await api('GET', `${D}/me`, dev2.token)).status === 404, 'role changed in the database between two requests => the very next request is refused (same token)');
  await prisma.userRole.update({ where: { userId: dev2.user.id }, data: { role: 'DEVELOPER' } });
  check((await api('GET', `${D}/me`, dev2.token)).status === 200, '... and restored the same way');
  const routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes/index.ts'), 'utf8');
  check(/NODE_ENV !== 'production'\)\s*router\.use\('\/dev\/exam'/.test(routesSrc), 'the developer router is mounted only when NODE_ENV is not production');
  check(!JSON.stringify(me.json).match(/password|hash|token/i), 'the developer endpoints expose no password, hash or token');

  // the page decides whether to show the panel from the exam state's devTools flag (display hint only)
  const stS = await api('GET', `/api/topics/${T.id}/exam/state`, student.token);
  const stD = await api('GET', `/api/topics/${T.id}/exam/state`, dev.token);
  check(stS.status === 200 && stS.json.devTools === false, 'exam state: devTools is false for a student');
  check(stD.status === 200 && stD.json.devTools === true, 'exam state: devTools is true for a developer');
  process.env.DEV_TOOLS_ENABLED = 'false';
  check((await api('GET', `/api/topics/${T.id}/exam/state`, dev.token)).json.devTools === false, 'exam state: devTools is false for a developer when the switch is off');
  process.env.DEV_TOOLS_ENABLED = 'true';
  const { devTools: _a, ...stSrest } = stS.json; const { devTools: _b, ...stDrest } = stD.json;
  check(JSON.stringify(Object.keys(stSrest)) === JSON.stringify(Object.keys(stDrest)), 'exam state: apart from devTools the student and developer payloads have the same shape');

  // ===================== bootstrap script rules =====================
  const base0 = { db: 'minova_test', host: 'localhost', confirmDb: 'minova_test', apply: true, userExists: true, currentRole: null as string | null, target: 'DEVELOPER' };
  check(decide(base0).action === 'CREATE_ROLE', 'bootstrap: existing user without a role => CREATE_ROLE');
  check(decide({ ...base0, currentRole: 'DEVELOPER' }).action === 'NO_CHANGE', 'bootstrap: already DEVELOPER => NO_CHANGE (idempotent)');
  check(decide({ ...base0, currentRole: 'STUDENT' }).action === 'UPDATE_ROLE', 'bootstrap: STUDENT row => UPDATE_ROLE');
  check(decide({ ...base0, userExists: false }).action === 'NOT_FOUND', 'bootstrap: unknown email => NOT_FOUND (nothing is created)');
  check(decide({ ...base0, confirmDb: 'other' }).action === 'REFUSE', 'bootstrap: --confirm-db must match the connected database');
  check(decide({ ...base0, db: 'studyguard', confirmDb: 'studyguard' }).action === 'REFUSE', 'bootstrap: dev database refused without --approved-for-db');
  check(decide({ ...base0, db: 'studyguard', confirmDb: 'studyguard', approvedForDb: 'studyguard' }).action === 'CREATE_ROLE', 'bootstrap: dev database allowed only with the owner-approval flag');
  check(decide({ ...base0, db: 'studyguard', confirmDb: 'studyguard', apply: false }).action === 'CREATE_ROLE', 'bootstrap: a dry run on dev needs no flag (it writes nothing)');
  check(decide({ ...base0, db: 'minova_prod', confirmDb: 'minova_prod', approvedForDb: 'minova_prod' }).action === 'REFUSE', 'bootstrap: production-looking names are always refused');
  check(decide({ ...base0, host: 'db.example.com' }).action === 'REFUSE' && decide({ ...base0, nodeEnv: 'production' }).action === 'REFUSE', 'bootstrap: remote hosts and NODE_ENV=production are refused');
  check(decide({ ...base0, target: 'STUDENT' }).action === 'REFUSE', 'bootstrap: only DEVELOPER/ADMIN can be assigned');

  // ===================== lifecycle through the real engine =====================
  const pv = await api('GET', `${D}/topics/${T.id}/preview`, dev.token);
  check(pv.status === 200 && pv.json.unlock.unlocked === false && pv.json.availability.eligibleCount.MCQ === 18, 'preview shows a LOCKED exam, its config and eligible counts without starting anything');
  check((await prisma.examAttempt.count()) === 0, 'preview created no attempt');
  const realUnlockBefore = JSON.stringify(await getExamUnlock(dev.user.id, T.id));
  const locked = await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, {});
  check(locked.status === 403 && locked.json.code === 'LOCKED', 'a developer cannot start a locked topic without the temporary unlock');
  check((await api('PUT', `${D}/topics/${T.id}/override`, dev.token, { enabled: true, minutes: 30 })).status === 200, 'temporary unlock created');
  check(JSON.stringify(await getExamUnlock(dev.user.id, T.id)) === realUnlockBefore, 'the REAL unlock state is unchanged by the temporary unlock');
  check((await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 5 })).status === 400, 'a timer below 10 s is rejected');
  check((await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 99999 })).status === 400, 'a timer above 60 min is rejected');
  check((await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { distribution: { MCQ: 0, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0 } })).status === 400, 'an empty distribution is rejected');
  check((await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { distribution: { MCQ: 61 } })).status === 400, 'more than 60 questions is rejected');

  const before = await fingerprint(['ExamAttempt', 'DevExamOverride']);
  const real0 = await prisma.examAttempt.count({ where: { isDevTest: false } });

  // exact scores: 10 MCQ, answered 80 % / 60 % / 100 %
  const scores: Record<string, number> = {};
  for (const [mode, expect] of [['p80', 80], ['p60', 60], ['all', 100]] as [string, number][]) {
    const s = await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 60, distribution: { MCQ: 10, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0 } });
    if (mode === 'p80') {
      check(s.status === 201 && s.json.isDevTest === true && s.json.questions.length === 10 && s.json.timing.remainingMs <= 60000 && s.json.timing.remainingMs > 50000, 'dev test attempt started with a 60 s timer and 10 questions');
      check(!/correctAnswer|expectedConcepts/.test(s.text), 'no answer key reaches the browser while the attempt is in progress');
    }
    const id = s.json.attemptId;
    check((await api('POST', `${D}/attempts/${id}/autofill`, dev.token, { mode })).status === 200, `autofill ${mode}`);
    const sub = await api('POST', `/api/exam-attempts/${id}/submit`, dev.token, {});
    scores[mode] = sub.json?.percentage;
    check(sub.status === 200 && Math.round(sub.json.percentage) === expect, `${mode}: the real submit path scores exactly ${expect} %`, JSON.stringify(sub.json).slice(0, 120));
    check(sub.json.isDevTest === true, `${mode}: the result is marked as a developer test`);
  }
  check((await api('POST', `${D}/attempts/nope/autofill`, dev.token, { mode: 'bogus' })).status === 400, 'autofill rejects an unknown mode');

  // written questions go through the same grader
  const w = await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 120, distribution: { MCQ: 2, SHORT_ANSWER: 2, PROBLEM_SOLVING: 2 } });
  await api('POST', `${D}/attempts/${w.json.attemptId}/autofill`, dev.token, { mode: 'all' });
  const wsub = await api('POST', `/api/exam-attempts/${w.json.attemptId}/submit`, dev.token, {});
  check(wsub.status === 200 && Math.round(wsub.json.percentage) === 100, 'written questions autofilled from the key points score 100 % through the real grader', JSON.stringify(wsub.json).slice(0, 160));
  const rv = await api('GET', `/api/exam-attempts/${w.json.attemptId}/review`, dev.token);
  check(rv.status === 200, 'developer test attempts can always be reviewed');

  // expiry: with answers => auto-submitted by timeout; with none => EXPIRED_EMPTY
  const e1 = await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 600, distribution: { MCQ: 4 } });
  await api('POST', `${D}/attempts/${e1.json.attemptId}/autofill`, dev.token, { mode: 'all' });
  const x1 = await api('POST', `${D}/attempts/${e1.json.attemptId}/expire-now`, dev.token, {});
  const e1row = await prisma.examAttempt.findUniqueOrThrow({ where: { id: e1.json.attemptId } });
  check(x1.status === 200 && e1row.status === 'completed' && e1row.submitReason === 'AUTO_SUBMITTED_TIMEOUT', 'Expire now: the real settle path auto-submits the saved answers (AUTO_SUBMITTED_TIMEOUT)');
  const late = await api('PUT', `/api/exam-attempts/${e1.json.attemptId}/answer`, dev.token, { questionId: 'x', selectedAnswer: 'A' });
  check(late.status === 409, 'a save after expiry is refused');
  const e2 = await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 600, distribution: { MCQ: 4 } });
  await api('POST', `${D}/attempts/${e2.json.attemptId}/expire-now`, dev.token, {});
  const e2row = await prisma.examAttempt.findUniqueOrThrow({ where: { id: e2.json.attemptId } });
  check(e2row.status === 'expired' && e2row.submitReason === 'EXPIRED_EMPTY', 'Expire now with nothing saved => EXPIRED_EMPTY');

  // ownership
  const o1 = await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, { durationSeconds: 600, distribution: { MCQ: 4 } });
  check((await api('POST', `${D}/attempts/${o1.json.attemptId}/autofill`, dev2.token, { mode: 'all' })).status === 404, "another developer cannot autofill someone else's test attempt");
  check((await api('POST', `${D}/attempts/${o1.json.attemptId}/expire-now`, dev2.token, {})).status === 404, "another developer cannot expire someone else's test attempt");
  check((await api('POST', `${D}/attempts/${o1.json.attemptId}/autofill`, student.token, { mode: 'all' })).status === 404, 'a student cannot reach autofill');
  const realAttempt = await prisma.examAttempt.create({ data: { userId: dev.user.id, topicId: T.id, attemptNumber: 1, isDevTest: false, status: 'completed', deadlineAt: new Date(), configSnapshot: {}, servedQuestions: [] } });
  check((await api('POST', `${D}/attempts/${realAttempt.id}/autofill`, dev.token, { mode: 'all' })).status === 404, "autofill refuses a REAL attempt, even the developer's own");
  check((await api('POST', `${D}/attempts/${realAttempt.id}/expire-now`, dev.token, {})).status === 404, "expire-now refuses a REAL attempt, even the developer's own");

  // ===================== ISOLATION: enumerate every table =====================
  await prisma.examAttempt.delete({ where: { id: realAttempt.id } });
  const after = await fingerprint(['ExamAttempt', 'DevExamOverride']);
  const changed = Object.keys(before).filter((t) => before[t] !== after[t]);
  check(changed.length === 0, `a full developer lifecycle (start, autofill, submit, grade, expire, review) changed NO other table of ${Object.keys(before).length}`, changed.join(','));
  for (const t of ['TopicMastery', 'TopicExamResult', 'LearningPath', 'ContentReview']) check(after[t] !== undefined && after[t].startsWith('0:'), `${t} is still empty`);
  check((await prisma.examAttempt.count({ where: { isDevTest: false } })) === real0, 'no real attempt was created');
  check((await prisma.examAttempt.count({ where: { isDevTest: true } })) > 0, 'dev attempts exist (so the check above was meaningful)');
  const st = await api('GET', `/api/topics/${T.id}/exam/state`, dev.token);
  check(st.status === 200 && !/"isDevTest":true/.test(st.text), 'the developer\'s own student-facing exam state does not include test attempts');

  // ===================== override expiry and admin =====================
  await prisma.devExamOverride.updateMany({ where: { userId: dev.user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await api('DELETE', `${D}/topics/${T.id}/attempts`, dev.token, { confirm: true });
  check((await api('POST', `${D}/topics/${T.id}/attempts`, dev.token, {})).status === 403, 'an expired temporary unlock no longer allows starting');
  check((await api('PUT', `${D}/topics/${T.id}/override`, dev.token, { enabled: true })).status === 200 && (await api('PUT', `${D}/topics/${T.id}/override`, dev.token, { enabled: false })).status === 200, 'restore locked state removes the override');
  check((await prisma.devExamOverride.count({ where: { userId: dev.user.id } })) === 0, '... and only the caller\'s own row');
  const adm = await api('POST', `${D}/topics/${T.id}/attempts`, admin.token, { durationSeconds: 60, distribution: { MCQ: 3 } });
  check(adm.status === 201 && adm.json.isDevTest === true, 'ADMIN can start a test attempt without the temporary unlock');

  // ===================== reset safety =====================
  const keepReal = await prisma.examAttempt.create({ data: { userId: dev.user.id, topicId: T.id, attemptNumber: 1, isDevTest: false, status: 'completed', percentage: 90, passed: true, deadlineAt: new Date(), configSnapshot: {}, servedQuestions: [] } });
  const devRows = await prisma.examAttempt.count({ where: { userId: dev.user.id, topicId: T.id, isDevTest: true } });
  const admRows = await prisma.examAttempt.count({ where: { userId: admin.user.id, isDevTest: true } });
  check((await api('DELETE', `${D}/topics/${T.id}/attempts`, dev.token, {})).status === 400, 'reset without confirm:true is refused');
  check((await prisma.examAttempt.count({ where: { userId: dev.user.id, isDevTest: true } })) === devRows, '... and deleted nothing');
  const rs = await api('DELETE', `${D}/topics/${T.id}/attempts`, dev.token, { confirm: true });
  check(rs.status === 200 && rs.json.removed === devRows, `reset removed exactly the caller's ${devRows} test attempts`, JSON.stringify(rs.json));
  check((await prisma.examAttempt.count({ where: { id: keepReal.id } })) === 1, "the same user's REAL attempt on the same topic survived the reset");
  check((await prisma.examAttempt.count({ where: { userId: admin.user.id, isDevTest: true } })) === admRows, "another account's test attempts survived the reset");
  check((await api('DELETE', `${D}/topics/${T.id}/attempts`, student.token, { confirm: true })).status === 404, 'a student cannot call reset');

  server.close();
  console.log = (...a: unknown[]) => say(a.join(' '));
  say(`\n${passed} passed, ${failed} failed (developer testing tools: authorization, isolation, lifecycle, reset)`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { say('ERROR ' + (e && e.stack ? e.stack : e)); process.exit(1); });
