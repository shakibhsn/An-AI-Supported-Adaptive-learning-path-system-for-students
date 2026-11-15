/**
 * "Topics Completed" (replaces the dashboard mastery percentage), on the real Express app + `minova_test`. Nothing external is contacted.
 * Rule under test: a topic is completed when the student has a PASSED TopicExamResult (the existing achievement record); total = every topic, live.
 * Also guards the pages: no mastery-percentage card remains for this metric, and the 80% / 85% assessment thresholds are untouched.
 * Run: npx tsx tests/topicsCompleted.test.ts
 */
import './integration/testEnv';
import fs from 'fs';
import path from 'path';
import http from 'http';
import type { AddressInfo } from 'net';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ASSESSMENT_CONFIG } = require('../src/services/assessment.service') as typeof import('../src/services/assessment.service');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + '  ' + extra); } };
const tag = `TC${Date.now()}`;

(async () => {
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const get = async (p: string, token: string) => { const r = await fetch(base + p, { headers: { Authorization: `Bearer ${token}` } }); return { status: r.status, json: await r.json().catch(() => null) as any }; };
  const mkUser = async (n: string) => { const u = await prisma.user.create({ data: { name: `${tag} ${n}`, studentId: `${tag}-${n}`, email: `${tag}-${n}@example.test`, passwordHash: 'x' } }); return { u, token: signToken({ userId: u.id, email: u.email }) }; };
  const created = { users: [] as string[], courses: [] as string[], topics: [] as string[] };
  try {
    const cA = await prisma.course.create({ data: { code: `${tag}A`, name: 'Course A' } }); const cB = await prisma.course.create({ data: { code: `${tag}B`, name: 'Course B' } });
    created.courses.push(cA.id, cB.id);
    const tA = await Promise.all(['A1', 'A2', 'A3'].map((n) => prisma.topic.create({ data: { courseId: cA.id, name: n } })));
    const tB = await Promise.all(['B1', 'B2'].map((n) => prisma.topic.create({ data: { courseId: cB.id, name: n } })));
    created.topics.push(...tA.map((t) => t.id), ...tB.map((t) => t.id));
    const s1 = await mkUser('s1'); const s2 = await mkUser('s2'); const s3 = await mkUser('s3'); created.users.push(s1.u.id, s2.u.id, s3.u.id);
    const result = (userId: string, topicId: string, passedFlag: boolean) => prisma.topicExamResult.create({ data: { userId, topicId, passed: passedFlag, bestPercentage: passedFlag ? 90 : 40, attemptsUsed: 1, passedAt: passedFlag ? new Date() : null } });
    await result(s1.u.id, tA[0].id, true); await result(s1.u.id, tA[1].id, false); await result(s1.u.id, tB[0].id, true);   // s1: 2 completed, 1 failed
    await result(s2.u.id, tA[0].id, true);                                                                                 // s2: 1 completed; s3: none

    const totalTopics = await prisma.topic.count();
    let prog = await get('/progress', s1.token); let sum = await get('/profile/summary', s1.token);
    const pa = prog.json.find((p: any) => p.courseId === cA.id), pb = prog.json.find((p: any) => p.courseId === cB.id);
    check(prog.status === 200 && pa.topicsCompleted === 1 && pa.topicsTotal === 3 && pb.topicsCompleted === 1 && pb.topicsTotal === 2, 'COURSE: only PASSED topics count (a failed result does not): course A 1 / 3, course B 1 / 2', JSON.stringify([pa, pb]));
    check(sum.status === 200 && sum.json.topicsCompleted === 2 + (await prisma.topicExamResult.count({ where: { userId: s1.u.id, passed: true, topicId: { notIn: [...tA, ...tB].map((t) => t.id) } } })) && sum.json.topicsTotal === totalTopics, 'OVERALL: completed across all courses against the real total of every topic', JSON.stringify(sum.json));
    const s2sum = await get('/profile/summary', s2.token); const s3sum = await get('/profile/summary', s3.token);
    check(s2sum.json.topicsCompleted === 1 && s3sum.json.topicsCompleted === 0 && s3sum.json.topicsTotal === totalTopics, 'ISOLATION: each student sees only their own completions; a new student has 0 / total (not a fake number)');
    check(Object.keys(sum.json).includes('overallProgress') && Object.keys(sum.json).includes('topicsMastered'), 'COMPAT: the older fields are still returned (nothing removed from the API)');

    const extra = await prisma.topic.create({ data: { courseId: cA.id, name: 'A4' } }); created.topics.push(extra.id);
    prog = await get('/progress', s1.token);
    check(prog.json.find((p: any) => p.courseId === cA.id).topicsTotal === 4, 'LIVE: adding a topic raises the total (1 / 4) with no code change');
    const cC = await prisma.course.create({ data: { code: `${tag}C`, name: 'Course C' } }); created.courses.push(cC.id);
    const tC = await prisma.topic.create({ data: { courseId: cC.id, name: 'C1' } }); created.topics.push(tC.id);
    prog = await get('/progress', s1.token); const pcRow = prog.json.find((p: any) => p.courseId === cC.id);
    check(pcRow && pcRow.topicsCompleted === 0 && pcRow.topicsTotal === 1, 'LIVE: a new course appears with 0 / its topics');
    check((await get('/profile/summary', 'bad-token')).status === 401 && (await get('/progress', 'bad-token')).status === 401, 'AUTH: both endpoints still require a valid login');

    // ---- pages and thresholds
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'index.html'), 'utf8');
    check(/Topics Completed/.test(html) && /topicsDoneLabel/.test(html) && /\/ \$\{\(p && p\.topicsTotal\) \|\| 0\} Topics/.test(html), 'UI: the pages show "Topics Completed" as "x / N Topics"');
    check(!/Course Mastery/.test(html) && !/Overall Progress/.test(html) && !/summary\.overallProgress/.test(html), 'UI: the old "Course Mastery" and "Overall Progress" percentage cards are gone');
    check(!/c\.averageMastery \+ '%'/.test(html), 'UI: the profile course list no longer shows the mastery percentage');
    check(ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD === 80 && ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD === 85, 'THRESHOLDS: the 80% and 85% progression thresholds are unchanged');
  } finally {
    await prisma.topicExamResult.deleteMany({ where: { userId: { in: created.users } } }).catch(() => undefined);
    await prisma.topic.deleteMany({ where: { id: { in: created.topics } } }).catch(() => undefined);
    await prisma.course.deleteMany({ where: { id: { in: created.courses } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: created.users } } }).catch(() => undefined);
    server.close(); await prisma.$disconnect();
  }
  console.info(`\n${passed} passed, ${failed} failed (Topics Completed, minova_test)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
