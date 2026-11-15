/**
 * LEARNSIGHT REACT, BATCH 6 (Developer console), real Chromium + the BUILT frontend-react/dist + the real Express app (course-exam feature ON) +
 * `minova_test`. Two Developer accounts (the author of a question may never verify it) and a student. Everything is the real backend: question bank
 * lifecycle (draft -> verified by a second reviewer -> outline -> published -> new version), coverage, configuration, testing access (directory,
 * selection, identity confirmation, batch grant, monitor, revoke, extend, history), Final Test Teacher Review fed by a real Final Test submitted in
 * review-only grading mode, the course-exam grading queue, the Developer practice run, and the audit trail. No AI provider is contacted.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch6Browser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
process.env.API_PER_USER_PER_MIN = '100000'; process.env.GROQ_BREAKER_FAILURES = '100000'; process.env.AI_RATE_PER_USER_PER_MIN = '1000';
process.env.FINAL_TEST_SOURCE = 'bank'; process.env.FINAL_TEST_DURATION_MODE = 'fixed'; process.env.FINAL_TEST_GRADING_PROVIDER = 'review_only';
delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;

const calls = { ai: [] as string[], other: [] as string[] };
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (/^https:\/\/(groq|gemini)\.mock\//.test(u)) { calls.ai.push(u); return new Response('{}', { status: 500 }); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

import http from 'http';
import fs from 'fs';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { CONTRAST_JS, DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword, signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');

declare const document: any; declare const location: any; declare const window: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch6-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 15000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };
const section = async (page: Page, key: string) => { await page.click(`#devNav [data-dev-sec="${key}"]`); await sleep(300); await page.waitForFunction(() => !document.querySelector('#cxDevPane [role=status][aria-busy=true]'), null, { timeout: 15000 }).catch(() => undefined); };
const checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const apiAs = async (token: string, method: string, p: string, body?: unknown) => { const r = await fetch(`${kit.realBase}/api${p}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) }); let json: any = null; try { json = await r.json(); } catch { /* empty */ } return { status: r.status, json }; };

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const LL = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  const ST = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Stack' } });
  const mkUser = async (name: string, email: string, studentId: string, role?: 'DEVELOPER') => {
    const u = await prisma.user.create({ data: { name, email, studentId, passwordHash: await hashPassword(PASSWORD) } });
    if (role) await prisma.userRole.create({ data: { userId: u.id, role } });
    return { ...u, token: signToken({ userId: u.id, email }) };
  };
  const dev1 = await mkUser('Dev Author', 'dev.author@example.test', 'DEV-A', 'DEVELOPER');
  const dev2 = await mkUser('Dev Reviewer', 'dev.reviewer@example.test', 'DEV-B', 'DEVELOPER');
  const stu = await mkUser('Rina Paul', 'rina.paul@example.test', '0112310009');
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: ST.id, masteryPercentage: 50, status: 'Needs Improvement', attempts: 1 } });

  // a published Stack bank (5 + 5) through the real API, so the Final Test and the practice run have verified questions
  for (const [type, marks] of [['PROBLEM_SOLVING', 2], ['SHORT_ANSWER', 2]] as const) for (let i = 0; i < 5; i++) {
    const r = await apiAs(dev1.token, 'POST', '/dev/question-bank/questions', { courseCode: 'DSA', topicId: ST.id, subtopic: 'Push and pop', questionType: type, stem: `Stack ${type} ${i}: explain push and pop.`, difficulty: 'MEDIUM', marks, expectedMinutes: 2, rubric: [{ id: 'c1', text: 'push adds on top', marks: 1 }, { id: 'c2', text: 'pop removes the top', marks: 1 }] });
    const v = r.json.versionId;
    await apiAs(dev2.token, 'POST', `/dev/question-bank/versions/${v}/verify`, { outcome: 'APPROVED', checklist });
    await apiAs(dev2.token, 'POST', `/dev/question-bank/versions/${v}/outline`, { status: 'IN_OUTLINE', ref: 'Week 3' });
    await apiAs(dev2.token, 'POST', `/dev/question-bank/versions/${v}/publish`, {});
  }
  const published = ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "ExamQuestionVersion" WHERE "publicationStatus"='PUBLISHED'`)) as any[])[0].n;
  check(published === 10, 'SETUP: 10 published Stack questions through the real API', String(published));
  // a real Final Test submitted in review-only mode: its written answers wait for a teacher
  await prisma.examConfig.create({ data: { topicId: ST.id, durationSeconds: 1800, passPercentage: 50, distribution: { MCQ: 0, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } });
  for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 60]] as const) await prisma.assessmentAttempt.create({ data: { userId: stu.id, courseId: dsa.id, topicId: ST.id, difficulty: d, questionIds: [], status: 'completed', completedAt: new Date(), score: p, maxScore: 100, percentage: p } });
  const st = await apiAs(stu.token, 'POST', `/topics/${ST.id}/exam/start`, {});
  check(st.status === 201 && st.json.questions?.length === 2, 'SETUP: the student started a Final Test of 2 written questions', `${st.status} ${JSON.stringify(st.json).slice(0, 120)}`);
  for (const q of st.json.questions || []) await apiAs(stu.token, 'PUT', `/exam-attempts/${st.json.attemptId}/answer`, { questionId: q.id, answerText: 'Push adds on top and pop removes the top.', rev: Date.now() });
  const sub = await apiAs(stu.token, 'POST', `/exam-attempts/${st.json.attemptId}/submit`, {});
  check(sub.status === 200 && (await prisma.examAttempt.findUnique({ where: { id: st.json.attemptId } }))!.status === 'pending_review', 'SETUP: submitted; it waits for a teacher (review-only grading)', `${sub.status}`);

  const browser = await launchBrowser();
  try {
    // ================================================================ author (dev1)
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, dev1.email);
    check(await p.waitForSelector('[data-testid=dev-console]', { timeout: 15000 }).then(() => true).catch(() => false) && (await urlOf(p)) === '/dev', 'ROUTING: a Developer lands on the Developer console');
    check(!(await p.$('nav[aria-label=Main]')) && !(await p.$('button[aria-controls=aiAssistantPanel]')), 'ROUTING: no student navigation and no assistant for staff');
    await go(p, '/materials'); await p.waitForSelector('[data-testid=dev-console]');
    check((await urlOf(p)).startsWith('/dev'), 'ROUTING: a student screen sends a Developer to the console');
    await waitText(p, '#devOverviewCards', /Question bank/);
    const ov = await text(p, '#devOverviewCards');
    check(/Question bank/.test(ov) && /Course final exam/.test(ov) && /Grading and AI/.test(ov) && /Testing sessions/.test(ov) && /Recent audit entries/.test(await text(p, '#devRecent')), 'OVERVIEW: bank, exam, grading and testing cards with the latest audit entries');

    // ---- create a draft
    await section(p, 'bank'); await p.waitForSelector('#cxQList');
    await p.click('#cxQNew'); await p.waitForSelector('#cxNewForm');
    await p.selectOption('#cxNTopic', LL.id); await p.fill('#cxNSub', 'Traversal'); await p.selectOption('#cxNType', 'PROBLEM_SOLVING');
    await p.fill('#cxNStem', 'Trace the loop:\n```c\nfor (int i = 0; i < 3; i++) printf("%d", i);\n```\nWhat is printed?');
    const crit = await p.$$('#cxNRubric input:not([type=number])'); await crit[0].fill('alpha1 prints 012'); await crit[1].fill('alpha2 explains the loop'); await crit[2].fill('alpha3 O(n)');
    await p.fill('#cxNMarks', '6');
    check(/Criteria total 5 of 6 marks - must match/.test(await text(p, '#cxNRubricSum')), 'CREATE: the form shows when the criteria do not add up to the marks');
    await p.fill('#cxNMarks', '5');
    await p.click('#cxNCreate'); await waitText(p, '#cxDevMsg', /UNVERIFIED draft/);
    const v1 = ((await prisma.$queryRawUnsafe(`SELECT v.id, v."verificationStatus" vs, v."publicationStatus" ps, q.id qid FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE v.stem LIKE 'Trace the loop%'`)) as any[])[0];
    check(!!v1 && v1.vs === 'UNVERIFIED' && v1.ps === 'DRAFT', 'CREATE: an UNVERIFIED DRAFT is created on the server');
    const row = `[data-version="${v1.id}"]`; await p.waitForSelector(row);
    check(/Unverified/.test(await text(p, row)) && /Draft/.test(await text(p, row)) && /Students cannot get this version yet: not verified by a second reviewer, outline status not decided, not published\./.test(await text(p, row)), 'BANK: the row explains why students cannot get it yet');
    // ---- edit in place + preview
    await p.click(`${row} >> text=Edit...`); await p.waitForSelector('#cxEditForm');
    check(/Edit this draft/.test(await text(p, '#cxEditForm')), 'EDIT: a draft is edited in place');
    await p.fill('#cxEStem', 'Trace the loop:\n```c\nfor (int i = 0; i < 3; i++) printf("%d ", i);\n```\nWhat is printed? <img src=x onerror=alert(1)>');
    await p.click('#cxEditForm >> text=Preview');
    const pv = await p.evaluate(() => { const e = document.querySelector('#cxEPreview'); return { code: e?.querySelector('pre')?.textContent || '', img: !!e?.querySelector('img') }; });
    check(/printf\("%d ", i\)/.test(pv.code) && !pv.img, 'EDIT: the preview shows the code block and never renders markup');
    await p.click('#cxESave'); await waitText(p, '#cxDevMsg', /Draft saved/);
    const afterEdit = ((await prisma.$queryRawUnsafe(`SELECT id, stem FROM "ExamQuestionVersion" WHERE "questionId"=$1`, v1.qid)) as any[]);
    check(afterEdit.length === 1 && afterEdit[0].id === v1.id && /printf\("%d ", i\)/.test(afterEdit[0].stem), 'EDIT: saving a draft updates the same version');
    // ---- the author cannot verify
    await p.click(`${row} >> text=Verify...`); await p.waitForSelector('#cxVerifyForm');
    for (const cb of await p.$$('#cxVerifyForm input[type=checkbox]')) await cb.check();
    await p.click('#cxApprove'); await sleep(800);
    check(((await prisma.$queryRawUnsafe(`SELECT "verificationStatus" s FROM "ExamQuestionVersion" WHERE id=$1`, v1.id)) as any[])[0].s === 'UNVERIFIED' && /verify|own|author/i.test(await text(p, '#cxDevMsg')), 'VERIFY: the author\'s own approval is refused by the server', await text(p, '#cxDevMsg'));
    await A.ctx.close();

    // ================================================================ reviewer (dev2)
    const B = await openApp(browser, { width: 1280, height: 900 }); const q = B.page;
    await login(q, dev2.email); await q.waitForSelector('[data-testid=dev-console]');
    await section(q, 'queue'); await q.waitForSelector(row);
    check((await q.$$eval('#cxQList [data-version]', (r: any[]) => r.length)) === 1, 'QUEUE: the verification queue lists only the unverified question');
    await q.click(`${row} >> text=Verify...`); await q.waitForSelector('#cxVerifyForm');
    await q.click('#cxApprove'); await sleep(600);
    check(((await prisma.$queryRawUnsafe(`SELECT "verificationStatus" s FROM "ExamQuestionVersion" WHERE id=$1`, v1.id)) as any[])[0].s === 'UNVERIFIED', 'VERIFY: approving without confirming the checklist is refused');
    await q.click(`${row} >> text=Verify...`); await q.waitForSelector('#cxVerifyForm');
    for (const cb of await q.$$('#cxVerifyForm input[type=checkbox]')) await cb.check();
    await q.click('#cxApprove'); await waitText(q, '#cxDevMsg', /^Verified\.$/);
    await section(q, 'bank'); await q.waitForSelector(row);
    await q.click(`${row} >> text=Outline...`); await q.fill('#cxOutlineRef', 'Week 2'); await q.click(`${row} >> text=Mark IN outline`); await waitText(q, '#cxDevMsg', /Marked in outline/);
    await q.waitForSelector(`${row} >> text=Publish`); await q.click(`${row} >> button:text-is("Publish")`); await waitText(q, '#cxDevMsg', /Published/);
    await waitText(q, row, /Students can get this version in the Final Test\./);
    const pub = ((await prisma.$queryRawUnsafe(`SELECT "verificationStatus" vs, "publicationStatus" ps, "outlineStatus" os FROM "ExamQuestionVersion" WHERE id=$1`, v1.id)) as any[])[0];
    check(pub.vs === 'VERIFIED' && pub.ps === 'PUBLISHED' && pub.os === 'IN_OUTLINE', 'LIFECYCLE: verified by the second reviewer, in the outline, published');
    await q.click(`${row} >> text=Review history`); await waitText(q, `${row} .cx-reviews`, /Approved/);
    check(/Author: Dev Author\. The author can never verify this version\./.test(await text(q, `${row} .cx-reviews`)) && /Dev Reviewer · Approved/.test(await text(q, `${row} .cx-reviews`)), 'REVIEW HISTORY: author and the approving reviewer');
    // editing a published version creates a new version
    await q.click(`${row} >> text=Edit...`); await q.waitForSelector('#cxEditForm');
    check(/will not be changed\. Saving creates a new draft version/.test(await text(q, '#cxEditForm')), 'EDIT: a published version is never overwritten');
    await q.fill('#cxEStem', 'Trace the loop (v2): what is printed?'); await q.click('#cxESave'); await waitText(q, '#cxDevMsg', /new draft version/);
    const vers = ((await prisma.$queryRawUnsafe(`SELECT "versionNo" n, "publicationStatus" ps FROM "ExamQuestionVersion" WHERE "questionId"=$1 ORDER BY "versionNo"`, v1.qid)) as any[]);
    check(vers.length === 2 && vers[0].ps === 'PUBLISHED' && vers[1].ps === 'DRAFT', 'EDIT: v2 is a new draft; v1 stays published');

    // ---- readiness and config
    await section(q, 'readiness'); await q.waitForSelector('#cxTopicMatrix');
    const mx = await text(q, '#cxTopicMatrix');
    check(/Stack\s*5\s*5\s*meets 5 \+ 5/.test(mx) && /Linked List\s*0\s*1\s*9 missing/.test(mx) && /NOT content-ready|CONTENT_READY/.test(await text(q, '#cxReadyState')), 'READINESS: the per-topic 5 + 5 matrix from the real bank', mx.slice(0, 200));
    await section(q, 'config'); await q.waitForSelector('#cxCfg');
    // one question per section, 2 marks each (the test bank's questions are 2-mark questions)
    await q.fill('#cxCfg_pass', '75'); await q.fill('#cxCfg_pc', '1'); await q.fill('#cxCfg_pm', '2'); await q.fill('#cxCfg_sc', '1'); await q.fill('#cxCfg_sm', '2'); await q.fill('#cxCfg_depth', '1');
    await q.check(`#cxCfgTopics input[type=checkbox] >> nth=1`).catch(() => undefined);
    for (const cb of await q.$$('#cxCfgTopics input[type=checkbox]')) { const lab = await cb.evaluate((x: any) => x.parentElement.textContent); if (/Stack/.test(lab)) await cb.check(); else await cb.uncheck(); }
    await q.click('#cxCfgSave'); await waitText(q, '#cxDevMsg', /Configuration saved/);
    const cfg = await apiAs(dev2.token, 'GET', '/dev/course-exams/DSA/config');
    check(cfg.json.rules.passPercentage === 75 && cfg.json.topics.length === 1 && cfg.json.topics[0] === ST.id, 'CONFIG: the pass mark and the counted topics are saved on the server', JSON.stringify({ p: cfg.json.rules?.passPercentage, t: cfg.json.topics }));

    // ---- Final Test review (teacher review)
    await section(q, 'ftreview'); await q.waitForSelector('#ftReviewList');
    const items = await q.$$('#ftReviewList [data-attempt]');
    check(items.length === 2 && /AI grading is off/.test(await text(q, '#ftReviewList')) && /Rina Paul \(0112310009\)/.test(await text(q, '#ftReviewList')) && /Student answer \(untrusted text\)/.test(await text(q, '#ftReviewList')), 'TEACHER REVIEW: both written answers wait, with the reason and the student', String(items.length));
    const first = await q.$('#ftReviewList [data-attempt]'); await (await first!.$('.ft-marks'))!.fill('2'); await (await first!.$('.ft-confirm'))!.click();
    await waitText(q, '#cxDevMsg', /1 answer\(s\) left/);
    const second = await q.$('#ftReviewList [data-attempt]'); await (await second!.$('.ft-marks'))!.fill('1'); await (await second!.$('.ft-confirm'))!.click();
    await waitText(q, '#cxDevMsg', /The attempt is complete/);
    const done = await prisma.examAttempt.findUnique({ where: { id: st.json.attemptId } });
    check(done!.status === 'completed' && done!.score === 3, 'TEACHER REVIEW: the confirmed marks complete the attempt on the server (3 of 4)', `${done!.status} ${done!.score}`);
    check(/No Final Test answers are waiting for review/.test(await text(q, '#ftReviewList')), 'TEACHER REVIEW: the list is empty afterwards');

    // ---- grading queue (course exam)
    await section(q, 'grading'); await q.waitForSelector('#cxGradingStats');
    check(/Queued \d+ · running \d+ · waiting for review \d+/.test(await text(q, '#cxGradingStats')) && /No answers are waiting for review\./.test(await text(q, '#cxReviewQueue')), 'GRADING: the real queue numbers and an empty review queue');

    // ---- testing access
    await section(q, 'testing'); await q.waitForSelector('#tdResults');
    await q.fill('#tdSearch', '0112310009'); await q.click('#tdSearchBtn'); await waitText(q, '#tdResultSummary', /1 registered account/);
    check(/Rina Paul/.test(await text(q, '#tdResults')) && /Student ID 0112310009/.test(await text(q, '#tdResults')), 'TESTING: the directory finds the student by Student ID');
    await q.check(`#tdResults input[data-uid="${stu.id}"]`);
    check(/Selected students: 1/.test(await text(q, '#tdSelectedCount')), 'TESTING: the student is selected');
    await q.click('#tdReview'); check(/Choose which assessments to open|Choose at least one topic/.test(await text(q, '#tdMsg')), 'TESTING: nothing is opened by default');
    await q.check(`#tdTopics input[data-topic="${LL.id}"]`); await q.check('#tdLevels input[data-level="MEDIUM"]'); await q.check('#tdLevels input[data-level="FINAL"]');
    await q.click('#tdReview'); check(/reason of at least 10 characters/.test(await text(q, '#tdMsg')), 'TESTING: a reason is required');
    await q.fill('#tdReason', 'Demonstration with student Rina'); await q.click('#tdReview'); await q.waitForSelector('#tdConfirm');
    check(/Rina Paul/.test(await text(q, '#tdConfirm')) && /rina\.paul@example\.test/.test(await text(q, '#tdConfirm')) && /1 student x 2 assessments = 2 grants/.test(await text(q, '#tdConfirm')) && await q.isDisabled('#tdSubmit'), 'TESTING: the identity and scope are confirmed before granting (the button waits for the tick)');
    await q.check('#tdConfirmCheck'); await q.click('#tdSubmit'); await waitText(q, '#tdOutcome', /1 granted/);
    const grants = await prisma.$queryRawUnsafe(`SELECT id, "scopeType" s, status FROM "TestingOverride" WHERE "studentId"=$1 ORDER BY "scopeType"`, stu.id) as any[];
    check(grants.length === 2 && grants.some((g) => g.s === 'TOPIC_ASSESSMENT') && grants.some((g) => g.s === 'TOPIC_FINAL') && /2 grants created/.test(await text(q, '#tdOutcome')), 'TESTING: the batch grant created exactly the 2 grants on the server');
    await waitText(q, '#tdMonBody', /Rina Paul/);
    check((await q.$$('#tdMonBody .td-grant')).length === 2 && /Not started/.test(await text(q, '#tdMonBody')), 'MONITOR: both grants listed as not started');
    const g0 = grants[0].id;
    await q.click(`[data-override="${g0}"] .td-revoke`); await q.fill(`[data-override="${g0}"] input:not([type=number])`, 'demo finished early'); await q.click(`[data-override="${g0}"] >> text=Confirm`);
    await waitText(q, '#cxDevMsg', /Revoked/);
    check((await prisma.$queryRawUnsafe(`SELECT status FROM "TestingOverride" WHERE id=$1`, g0) as any[])[0].status === 'REVOKED', 'MONITOR: revoke (with a reason) reaches the server');
    const g1 = grants[1].id;
    await waitText(q, `[data-override="${g1}"]`, /Extend expiry/);
    await q.click(`[data-override="${g1}"] .td-extend`); await q.fill(`[data-override="${g1}"] input[type=number]`, '48'); await q.fill(`[data-override="${g1}"] input:not([type=number])`, 'needs another day');
    await q.click(`[data-override="${g1}"] >> text=Confirm`); await waitText(q, '#cxDevMsg', /Access now lasts until/);
    const exp = (await prisma.$queryRawUnsafe(`SELECT "expiresAt" e FROM "TestingOverride" WHERE id=$1`, g1) as any[])[0].e;
    check(Math.abs(new Date(exp).getTime() - (Date.now() + 48 * 3600e3)) < 10 * 60e3, 'MONITOR: extend sets the new expiry on the server');
    await q.click(`[data-override="${g1}"] .td-student-history`); await waitText(q, '#tdStudentHistory', /Testing history - Rina Paul/);
    check(/viewing only; you are not signed in as this student/.test(await text(q, '#tdStudentHistory')), 'MONITOR: the student history, read-only');

    // ---- practice run (course exam engine)
    await section(q, 'practice'); await q.waitForSelector('#cxPracticeStart');
    await q.click('#cxPracticeStart');
    const started = await q.waitForSelector('[data-testid=cx-exam]', { timeout: 15000 }).then(() => true).catch(() => false);
    check(started && /Developer practice run - this attempt is not counted/.test(await text(q, '#cxModeBanner')) && /Question 1 of 2/.test(await text(q, '#cxCounter')), 'PRACTICE: the practice run opens the real course-exam engine with its "not counted" banner', await text(q, '#cxDevMsg'));
    if (started) {
      await q.fill('#cxAnswer', 'Push adds on top.'); await waitText(q, '#cxSave', /All answers saved/, 8000);
      const pa = ((await prisma.$queryRawUnsafe(`SELECT id, "savedAnswers" s, "isDevTest" d FROM "CourseExamAttempt" WHERE "userId"=$1`, dev2.id)) as any[])[0];
      check(!!pa && pa.d === true && JSON.stringify(pa.s).includes('Push adds on top.'), 'PRACTICE: answers autosave on the server, in a not-counted attempt');
      await q.click('#cxSubmitBtn'); await q.waitForSelector('#cxSubmitModal'); await q.click('#cxSubmitYes');
      check(await q.waitForSelector('[data-testid=cx-grading]', { timeout: 15000 }).then(() => true).catch(() => false) && /Your exam was submitted/.test(await text(q, '[data-testid=cx-grading]')), 'PRACTICE: submitted; grading progress is shown');
      await q.click('#cxBack'); await q.waitForSelector('[data-testid=dev-console]');
    }

    // ---- audit
    await section(q, 'audit'); await q.waitForSelector('#cxAuditOut');
    const au = await text(q, '#cxAuditOut');
    check(/TESTING_GRANT|TESTING_OVERRIDE|GRANT/.test(au) && /PUBLISH|VERIFY/.test(au), 'AUDIT: grants and question decisions are in the audit trail', au.slice(0, 200));
    await B.ctx.close();

    // ================================================================ a student cannot open the console
    const S = await openApp(browser, { width: 1280, height: 900 });
    await login(S.page, stu.email); await waitText(S.page, '#dashGreeting', /Rina/);
    await go(S.page, '/dev'); await sleep(800);
    check((await urlOf(S.page)) === '/' && !(await S.page.$('[data-testid=dev-console]')), 'ROUTING: a student who opens /dev is sent to the dashboard');
    const refused = await apiAs(stu.token, 'GET', '/dev/question-bank/questions?course=DSA');
    check(refused.status === 404 || refused.status === 403, 'SERVER: the Developer API refuses a student anyway', String(refused.status));
    await S.ctx.close();

    // ================================================================ layout and contrast
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, dev2.email); await page.waitForSelector('[data-testid=dev-console]');
      const secs: [string, string][] = [['overview', '#devOverviewCards'], ['bank', '#cxQList [data-version]'], ['readiness', '#cxTopicMatrix'], ['config', '#cxCfg'], ['testing', '#tdMonBody'], ['audit', '#cxAuditOut']];
      for (const dark of vp.n === 'desktop' ? [false, true] : [false]) {
        if (dark) { await page.click('#themeToggle'); await sleep(700); }
        for (const [k, sel] of secs) {
          await go(page, `/dev?section=${k}&course=dsa`); await page.waitForSelector(sel, { timeout: 15000 }); await sleep(500);
          if (!dark) check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: console ${k} has no horizontal scroll`);
          if (vp.n === 'desktop') { const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) console ${k}: text meets WCAG AA`, c.bad.slice(0, 4).join(' | ')); }
          if (process.env.LS_SHOTS && vp.n !== 'tablet' && !dark) await page.screenshot({ path: `${process.env.LS_SHOTS}/b6-${vp.n}-${k}.png`, fullPage: true });
        }
      }
      await ctx.close();
    }

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK (browser): nothing but the (blocked) web-font host was contacted');
    check(calls.other.length === 0 && calls.ai.length === 0, 'NETWORK (server): no AI provider and no real host was contacted', [...calls.ai, ...calls.other].slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 6: Developer console; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
