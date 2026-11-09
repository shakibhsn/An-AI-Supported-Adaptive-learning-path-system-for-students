/**
 * TESTING ACCESS UI inside the Developer console: student directory (identity), selection, validation, identity confirmation, batch grants, duplicates,
 * monitor filters, revoke. Real Chromium + the real Express app + minova_test. Run: npx tsx tests/v2/testingAccessUi.test.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true';
process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';   // production defaults are 60 / 120 per minute; the tests make far more calls than a student would
process.env.VERIFIER_EXCEPTION_ENABLED = 'true';
process.env.GRADING_RPM_BUDGET = '1000'; process.env.GRADING_TPM_BUDGET = '10000000'; process.env.GRADING_WORKER_CONCURRENCY = '4'; process.env.GROQ_MAX_CONCURRENT = '10';
delete process.env.TIMED_ASSESSMENT_ENABLED;
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
import { FULL_ANSWER, rubricAwareProvider, rubricForMarks } from './fixtures';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');

declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
let realBase = '';
async function api(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(realBase + '/api' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mkUser = async (tag: string, role?: 'DEVELOPER' | 'ADMIN') => {
  const user = await prisma.user.create({ data: { name: tag, studentId: 'U' + tag, email: `${tag.toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { id: user.id, token: signToken({ userId: user.id, email: user.email }) };
};
let navRetries = 0;
async function navigate(go: () => Promise<unknown>) { for (let a = 1; ; a++) { try { await go(); return; } catch (e) { if (a >= 3) throw e; navRetries++; } } }
const pageErrors: string[] = [];

type Override = { re: RegExp; status: number; body: unknown };
async function openPage(browser: Browser, token: string, width = 1280) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage(); const overrides: Override[] = [];
  const dialogs: string[] = []; let promptAnswer = 'a clear written reason';
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); if (d.type() === 'prompt') await d.accept(promptAnswer); else await d.accept(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__COURSE_EXAM_CARD__ = true; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const ov = overrides.find((o) => o.re.test(p));
    if (ov) return route.fulfill({ status: ov.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ov.body) });
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await navigate(() => page.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/')));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate((t) => {
    (window as any).getAuthToken = () => t;
    for (const k of ['dsa', 'oop']) (window as any).__ids = (window as any).__ids || {};
    ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined;
  }, token);
  return { page, ctx, overrides, dialogs, setPrompt: (s: string) => { promptAnswer = s; } };
}
async function showHub(page: Page, courseKey: string, courseId: string) {
  await page.evaluate(async ([k, id]) => { courseIdCache[k] = id; (window as any).switchScreen('s19'); await (window as any).renderAssessmentsHub(k); }, [courseKey, courseId]);
  await page.waitForFunction(() => { const b = document.getElementById('assessmentsHubBody'); return b && !/Loading/.test(b.textContent || '') ; });
  await sleep(400);   // lets the course-exam card finish its own requests
}
const text = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const exists = (page: Page, sel: string) => page.evaluate((s) => !!document.querySelector(s), sel);
const visible = (page: Page, id: string) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }, id);
const waitFor = async (page: Page, sel: string, ms = 8000) => { await page.waitForSelector(sel, { timeout: ms }); };
const click = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s) as any).click(), sel);
async function tickUntil(cond: () => Promise<boolean>, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { await rt.tickV2(); if (await cond()) return true; await sleep(500); } return false; }

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dev1 = await mkUser('Dev1', 'DEVELOPER'), dev2 = await mkUser('Dev2', 'DEVELOPER'), admin = await mkUser('Adm1', 'ADMIN');
  const s1 = await mkUser('Stu1'), s2 = await mkUser('Stu2'), s3 = await mkUser('Stu3');
  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures' } }), oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const t1 = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Graph Traversal' } }), t2 = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Hash Tables' } });
  const o1 = await prisma.topic.create({ data: { courseId: oop.id, name: 'Encapsulation' } });

  // ---- seed a published question pool through the real API
  const mk = async (tok: string, topic: string, type: string, marks: number, i: number) => (await api('POST', '/dev/question-bank/questions', tok, { courseCode: 'DSA', topicId: topic, questionType: type, stem: `UI ${topic.slice(-4)} ${type} ${i}: explain the concept clearly.`, difficulty: 'MEDIUM', marks, expectedMinutes: type === 'PROBLEM_SOLVING' ? 3 : 1.5, rubric: rubricForMarks(marks) })).json.versionId as string;
  const pool: string[] = [];
  for (const [t, type, marks, n] of [[t1.id, 'PROBLEM_SOLVING', 5, 2], [t2.id, 'PROBLEM_SOLVING', 5, 2], [t1.id, 'SHORT_ANSWER', 2, 2], [t2.id, 'SHORT_ANSWER', 2, 2]] as const)
    for (let i = 0; i < n; i++) { const v = await mk(dev1.token, t, type, marks, i); pool.push(v); await api('POST', `/dev/question-bank/versions/${v}/verify`, dev2.token, { outcome: 'APPROVED', checklist }); await api('POST', `/dev/question-bank/versions/${v}/outline`, dev2.token, { status: 'IN_OUTLINE', ref: 'Week 4' }); await api('POST', `/dev/question-bank/versions/${v}/publish`, dev2.token); }
  await api('PUT', '/dev/course-exams/DSA/topics', dev1.token, { topicIds: [t1.id, t2.id] });
  await api('PUT', '/dev/course-exams/DSA/config', dev1.token, { enabled: true, durationSeconds: 1800, minPoolDepth: 2, structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 2, marksEach: 5, expectedMinutes: 3 }, { type: 'SHORT_ANSWER', count: 2, marksEach: 2, expectedMinutes: 1.5 }] } });
  rt.setGradingProviderForTests(rubricAwareProvider());
  const unlock = async (userId: string) => { for (const t of [t1.id, t2.id]) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 40]] as const) await prisma.assessmentAttempt.create({ data: { userId, courseId: dsa.id, topicId: t, difficulty: d, questionIds: [], status: 'completed', percentage: p } }); };

  const browser = await chromium.launch();
  try {
    const blank = await prisma.user.create({ data: { name: 'Blank Id Student', studentId: '  ', email: 'blank-id@uiu.test', passwordHash: 'x' } });
    const mate = await mkUser('Mate1');
    for (let i = 0; i < 30; i++) await prisma.user.create({ data: { name: 'Pager ' + String(i).padStart(2, '0'), studentId: 'PG' + String(1000 + i), email: `pager${i}@uiu.test`, passwordHash: 'x' } });
    const D = await openPage(browser, dev1.token); const d = D.page;
    await d.evaluate(([a, b]) => { courseIdCache['dsa'] = a; courseIdCache['oop'] = b; }, [dsa.id, oop.id]);     // the console is the Developer's own screen: no student Assessments screen is rendered first
    await d.evaluate(() => { (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }); await sleep(1200);
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="testing"]') as any).click()); await waitFor(d, '#tdSearch');
    await sleep(1000);

    // ---- directory: identity details, missing Student ID, non-selectable accounts, paging
    await d.fill('#tdSearch', 'Blank Id'); await click(d, '#tdSearchBtn'); await sleep(900);
    check(/No Student ID on record/.test(await text(d, '#tdResults')) && /blank-id@uiu\.test/.test(await text(d, '#tdResults')), 'DIRECTORY: an account with no Student ID says so plainly (nothing invented) and shows its email');
    await d.fill('#tdSearch', 'Dev1'); await click(d, '#tdSearchBtn'); await sleep(900);
    check(await d.evaluate(() => Array.from(document.querySelectorAll('#tdResults input[type=checkbox]')).every((c: any) => c.disabled)) && /not testing students|own account/.test(await text(d, '#tdResults')), 'DIRECTORY: Developer accounts cannot be selected as testing students');
    await d.fill('#tdSearch', 'Pager'); await click(d, '#tdSearchBtn'); await sleep(900);
    check((await d.evaluate(() => document.querySelectorAll('#tdResults label[data-uid]').length)) === 25 && /Showing 25 of 30/.test(await text(d, '#tdResultSummary')) && await visible(d, 'tdMore'), 'DIRECTORY: long lists are paged (25 of 30) with a Load more button');
    await click(d, '#tdMore'); await sleep(900);
    check((await d.evaluate(() => document.querySelectorAll('#tdResults label[data-uid]').length)) === 30 && /Showing 30 of 30/.test(await text(d, '#tdResultSummary')) && !(await visible(d, 'tdMore')), 'DIRECTORY: Load more shows the rest');
    await d.fill('#tdSearch', 'nobody-matches-this'); await click(d, '#tdSearchBtn'); await sleep(800);
    check(/No registered account matches/.test(await text(d, '#tdResultSummary')), 'DIRECTORY: an empty search says so');

    // ---- selection and validation
    await click(d, '#tdReview');
    check(/Select at least one student/.test(await text(d, '#tdMsg')), 'VALIDATION: reviewing with no student selected is refused with a clear message');
    await d.fill('#tdSearch', 'Blank Id'); await click(d, '#tdSearchBtn'); await sleep(800); await click(d, '#tdResults label[data-uid] input');
    await d.fill('#tdSearch', 'Mate1'); await click(d, '#tdSearchBtn'); await sleep(800); await click(d, '#tdResults label[data-uid] input');
    check(/Selected students: 2/.test(await text(d, '#tdSelectedCount')), 'SELECT: two students selected across two separate searches');
    await click(d, '#tdReview');
    check(/Choose which assessments/.test(await text(d, '#tdMsg')), 'VALIDATION: nothing is opened by default - an assessment must be chosen');
    await click(d, '#tdTopics input[data-topic]'); await click(d, '#tdReview');
    check(/at least one topic AND at least one level/.test(await text(d, '#tdMsg')), 'VALIDATION: a topic without a level is refused');
    await click(d, '#tdAllTopics'); await click(d, '#tdLevels input[data-level="EASY"]'); await click(d, '#tdLevels input[data-level="MEDIUM"]'); await click(d, '#tdCourseExam');
    await click(d, '#tdReview'); check(/at least 10 characters/.test(await text(d, '#tdMsg')), 'VALIDATION: a short reason is refused');
    await d.fill('#tdReason', 'full demonstration: all topics, two levels and the final exam');
    // chips: remove then re-add
    await d.evaluate(() => (document.querySelector('#tdSelected [data-uid] button') as any).click()); await sleep(200);
    check(/Selected students: 1/.test(await text(d, '#tdSelectedCount')), 'SELECT: a student can be removed from the selection');
    await d.fill('#tdSearch', 'Mate1'); await click(d, '#tdSearchBtn'); await sleep(800);
    await d.fill('#tdSearch', 'Blank Id'); await click(d, '#tdSearchBtn'); await sleep(800);
    if (!(await d.evaluate(() => Array.from(document.querySelectorAll('#tdResults input[type=checkbox]')).some((c: any) => c.checked)))) await click(d, '#tdResults label[data-uid] input');
    check(/Selected students: 2/.test(await text(d, '#tdSelectedCount')), 'SELECT: both students selected again');

    // ---- confirm: identity summary, then grant
    await click(d, '#tdReview'); await waitFor(d, '#tdConfirm');
    const conf = await d.evaluate(() => (document.getElementById('tdConfirm') as any).innerText.replace(/\s+/g, ' '));
    check(/Blank Id Student/.test(conf) && /No Student ID on record/.test(conf) && /blank-id@uiu\.test/.test(conf) && /Mate1/.test(conf) && /Graph Traversal/.test(conf) && /Hash Tables/.test(conf) && /Easy, Medium/.test(conf) && /DSA Course Final Exam/.test(conf) && /2 students x 5 assessments = 10 grants/.test(conf), 'CONFIRM: the summary shows both identities (including the missing Student ID), topics, levels, the course final exam and the grant count', conf.slice(0, 400));
    await click(d, '#tdCancel'); check(!(await visible(d, 'tdConfirm')), 'CONFIRM: Cancel closes the summary without granting anything');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId" IN ($1,$2)`, blank.id, mate.id)) as any[])[0].n === 0, 'CONFIRM: nothing was granted by reviewing or cancelling');
    await click(d, '#tdReview'); await waitFor(d, '#tdConfirm'); await d.check('#tdConfirmCheck'); await click(d, '#tdSubmit'); await waitFor(d, '#tdOutcome table', 15000); await sleep(1200);
    check(/2 granted/.test(await text(d, '#tdOutcome')) && /10 grants created/.test(await text(d, '#tdOutcome')), 'GRANT: the result reports each student and the 10 grants created');
    const per = (await prisma.$queryRawUnsafe(`SELECT "studentId" s, count(*)::int n, count(*) FILTER (WHERE "scopeType"='COURSE_EXAM')::int ce FROM "TestingOverride" WHERE "studentId" IN ($1,$2) GROUP BY "studentId"`, blank.id, mate.id)) as any[];
    check(per.length === 2 && per.every((r) => r.n === 5 && r.ce === 1), 'GRANT: each student has 2 topics x 2 levels + the course final exam = 5 grants, the final exam as its own grant');
    check(/Selected students: 0/.test(await text(d, '#tdSelectedCount')), 'GRANT: granted students leave the selection (ready for the next group)');
    // duplicate submission
    await d.fill('#tdSearch', 'Blank Id'); await click(d, '#tdSearchBtn'); await sleep(800); await click(d, '#tdResults label[data-uid] input');
    await click(d, '#tdReview'); await waitFor(d, '#tdConfirm'); await d.check('#tdConfirmCheck'); await click(d, '#tdSubmit'); await sleep(1500);
    check(/0 grants created/.test(await text(d, '#tdOutcome')) && /already/i.test(await text(d, '#tdOutcome')), 'DUPLICATE: submitting the same selection again creates no new grants and says they were already active');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId"=$1`, blank.id)) as any[])[0].n === 5, 'DUPLICATE: the student still has exactly 5 grants');

    // ---- monitor: counts, filters, revoke, history
    await sleep(500);
    check(/Not started: 10/.test(await text(d, '#tdCounts')) && (await d.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) >= 10, 'MONITOR: the ten new grants are listed as Not started');
    await d.selectOption('#tdMonScope', 'COURSE_EXAM'); await click(d, '#tdMonApply'); await sleep(800);
    check((await d.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) === 2 && /Course Final Exam/.test(await text(d, '#tdMonBody')), 'MONITOR: filter by course final exam shows the two final-exam grants');
    await d.selectOption('#tdMonScope', ''); await d.selectOption('#tdMonLevel', 'MEDIUM'); await click(d, '#tdMonApply'); await sleep(800);
    check((await d.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) === 4 && !/Easy -/.test(await text(d, '#tdMonBody')), 'MONITOR: filter by level shows only Medium grants (2 topics x 2 students)');
    await d.selectOption('#tdMonLevel', ''); await d.fill('#tdMonQ', 'blank-id@uiu.test'); await click(d, '#tdMonApply'); await sleep(800);
    check((await d.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) === 5, 'MONITOR: filter by student (email) shows that student\'s 5 grants');
    await d.evaluate(() => (document.querySelector('#tdMonBody .td-revoke') as any).click()); await sleep(1200);
    check(/Revoked/.test(await text(d, '#tdCounts')) && /Revoked: 1/.test(await text(d, '#tdCounts')) && ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId"=$1 AND status='REVOKED'`, blank.id)) as any[])[0].n === 1, 'REVOKE: revoking from the monitor changes that grant to Revoked and audits it');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_REVOKE' AND "entityId" IN (SELECT id FROM "TestingOverride" WHERE "studentId"=$1)`, blank.id)) as any[])[0].n === 1, 'REVOKE: the revocation is in the audit trail');
    // the student sees their own grants only; the Developer never becomes the student
    check(!(await d.evaluate(() => /Start testing|Resume testing/.test((document.getElementById('devConsole') as any).innerText))), 'The Developer console never offers to take the assessment as the student (no Start button for students\' grants)');
    await D.ctx.close();
    check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.slice(0, 3).join(' | '));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (Testing access UI: directory, selection, confirmation, grants, monitor; real Chromium + real app + minova_test; navigation retries: ${navRetries})`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e.stack || e)); process.exit(1); });
