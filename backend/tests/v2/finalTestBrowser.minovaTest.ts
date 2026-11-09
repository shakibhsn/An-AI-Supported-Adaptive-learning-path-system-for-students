/**
 * BROWSER verification (real Chromium + the CURRENT frontend/index.html + the real Express app + minova_test) of:
 *  - the Developer Question Bank: create, edit (draft in place), preview (with a code block), version history, verify / outline / publish controls,
 *    and editing a PUBLISHED question (new version; the old one stays);
 *  - an individual Topic Final Test testing grant (TOPIC_FINAL, migration M6) made through the grant UI, extended and revoked from the monitor;
 *  - the Student Portal: Final Test card below Easy / Medium / Hard, the grant shown only on its own topic, the testing session (banner, timer,
 *    persistence across a fresh page load), and that nothing official changes;
 *  - the existing Easy assessment still starting normally.
 * No AI calls: no grading provider is reached (the Final Test is graded by the engine's keyword fallback in this environment).
 * Run: npx tsx tests/v2/finalTestBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.FINAL_TEST_SOURCE = 'bank'; process.env.FINAL_TEST_DURATION_MODE = 'complexity'; process.env.FINAL_TEST_BUFFER_PERCENT = '10';
process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
delete process.env.TIMED_ASSESSMENT_ENABLED;
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');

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
const mkUser = async (tag: string, role?: 'DEVELOPER') => {
  const user = await prisma.user.create({ data: { name: tag, studentId: 'FT-' + tag, email: `${tag.toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { id: user.id, token: signToken({ userId: user.id, email: user.email }) };
};
const pageErrors: string[] = [];
async function openPage(browser: Browser, token: string, prompts: string[] = []) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { if (d.type() === 'prompt') await d.accept(prompts.shift() ?? 'a clear written reason'); else await d.accept(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  for (let a = 1; ; a++) { try { await page.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' }); break; } catch (e) { if (a >= 3) throw e; } }
  await page.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, token);
  return { page, prompts };
}
const text = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const exists = (page: Page, sel: string) => page.evaluate((s) => !!document.querySelector(s), sel);
const click = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s) as any).click(), sel);
const visible = (page: Page, id: string) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }, id);
const btnIn = (page: Page, scope: string, label: string) => page.evaluate(([s, l]) => { const b = Array.from(document.querySelectorAll(s + ' button')).find((x: any) => x.textContent.trim() === l) as any; if (!b) return false; b.click(); return true; }, [scope, label]);
const hasBtn = (page: Page, scope: string, label: string) => page.evaluate(([s, l]) => Array.from(document.querySelectorAll(s + ' button')).some((x: any) => x.textContent.trim() === l), [scope, label]);
const waitText = (page: Page, sel: string, re: RegExp, ms = 10000) => page.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(s)?.textContent || ''), [sel, re.source], { timeout: ms }).then(() => true).catch(() => false);

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const m6 = ((await prisma.$queryRawUnsafe(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname='TO_scope_chk'`)) as any[])[0].d;
  check(/TOPIC_FINAL/.test(m6), 'minova_test has migration M6 (TOPIC_FINAL allowed)');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dev1 = await mkUser('Dev1', 'DEVELOPER'), dev2 = await mkUser('Dev2', 'DEVELOPER');
  const s1 = await mkUser('Stu1'), s2 = await mkUser('Stu2'), s3 = await mkUser('Stu3');
  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures' } });
  const arr = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Arrays' } }), ll = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked Lists' } });
  // Easy practice questions so the existing Easy assessment can start
  for (let i = 0; i < 12; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: arr.id, question: `Easy array question ${i}?`, options: [{ letter: 'A', text: 'one' }, { letter: 'B', text: 'two' }, { letter: 'C', text: 'three' }, { letter: 'D', text: 'four' }], correctAnswer: 'A', difficulty: 'EASY', questionType: 'MCQ', subtopic: i % 2 ? 'Indexing' : 'Traversal' } });
  // a published Arrays bank (5 problem solving + 5 theory) through the real API (create -> verify by ANOTHER developer -> outline -> publish)
  const publish = async (v: string) => { await api('POST', `/dev/question-bank/versions/${v}/verify`, dev2.token, { outcome: 'APPROVED', checklist }); await api('POST', `/dev/question-bank/versions/${v}/outline`, dev2.token, { status: 'IN_OUTLINE', ref: 'Week 2' }); await api('POST', `/dev/question-bank/versions/${v}/publish`, dev2.token, {}); };
  for (const [type, marks, mins, n] of [['PROBLEM_SOLVING', 5, 10, 5], ['SHORT_ANSWER', 2, 3, 5]] as const) for (let i = 0; i < n; i++) {
    const r = await api('POST', '/dev/question-bank/questions', dev1.token, { courseCode: 'DSA', topicId: arr.id, subtopic: i % 2 ? 'Insertion' : 'Searching', questionType: type, stem: `Arrays ${type} ${i}: analyse and justify your answer carefully.`, difficulty: 'HARD', marks, expectedMinutes: mins, rubric: marks === 5 ? [{ id: 'c1', text: 'alpha1 first idea', marks: 2 }, { id: 'c2', text: 'alpha2 second idea', marks: 2 }, { id: 'c3', text: 'alpha3 third idea', marks: 1 }] : [{ id: 'c1', text: 'alpha1 key point', marks: 1 }, { id: 'c2', text: 'alpha2 key point', marks: 1 }] });
    await publish(r.json.versionId);
  }
  check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "ExamQuestionVersion" WHERE "publicationStatus"='PUBLISHED'`)) as any[])[0].n === 10, 'setup: 10 published Arrays questions (nothing for Linked Lists)');

  const browser = await chromium.launch();
  try {
    // ================================================= DEVELOPER QUESTION BANK (dev1 = author)
    const D1 = await openPage(browser, dev1.token); const d = D1.page;
    await d.evaluate((id) => { courseIdCache['dsa'] = id; (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }, dsa.id); await sleep(1200);
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="bank"]') as any).click()); await d.waitForSelector('#cxQNew', { timeout: 15000 }); await sleep(600);
    await click(d, '#cxQNew'); await d.waitForSelector('#cxNewForm');
    await d.selectOption('#cxNTopic', arr.id); await d.fill('#cxNSub', 'Traversal'); await d.selectOption('#cxNType', 'PROBLEM_SOLVING'); await d.selectOption('#cxNDiff', 'HARD');
    await d.fill('#cxNMarks', '5'); await d.fill('#cxNMin', '12');
    await d.fill('#cxNStem', 'Trace the loop and give the printed output:\n```c\nfor (int i = 0; i < 3; i++) printf("%d", a[i] * 2);\n```\nThen state its time complexity.');
    await d.evaluate(() => { const rows = document.querySelectorAll('#cxNRubric > div'); ['alpha1 correct output 2 4 6', 'alpha2 each step of the trace', 'alpha3 O(n) with reason'].forEach((t, i) => { const inp = rows[i].children[0] as any; inp.value = t; inp.dispatchEvent(new Event('input')); }); });
    await click(d, '#cxNCreate'); await sleep(1500);
    const created = ((await prisma.$queryRawUnsafe(`SELECT q.id qid, q.subtopic, v.id vid, v."versionNo", v."verificationStatus" vs, v."publicationStatus" ps, v."expectedMinutes" em, v.stem FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v."questionId"=q.id WHERE v.stem LIKE 'Trace the loop%'`)) as any[]);
    check(created.length === 1 && created[0].vs === 'UNVERIFIED' && created[0].ps === 'DRAFT' && created[0].subtopic === 'Traversal' && created[0].em === 12, 'CREATE: the form creates an UNVERIFIED DRAFT with topic, subtopic, type, difficulty, marks and estimated time', JSON.stringify(created[0] || {}));
    check(/UNVERIFIED draft/i.test(await text(d, '#cxDevMsg')), 'CREATE: the Developer is told it is an unverified draft');
    const Q = created[0]; const row = `.cx-qrow[data-version="${Q.vid}"]`;
    check(await exists(d, row) && /Complex/.test(await text(d, row)) && /12 min/.test(await text(d, row)) && /Traversal/.test(await text(d, row)), 'LIST: the row shows estimated time, the derived complexity (12 min = Complex) and the subtopic');
    check(!(await hasBtn(d, row, 'Publish')), 'CONTROLS: an unverified draft has no Publish button');

    // edit in place + preview with a code block
    await btnIn(d, row, 'Edit...'); await d.waitForSelector('#cxEditForm');
    check(/Edit this draft/.test(await text(d, '#cxEditForm')) && /Save draft/.test(await text(d, '#cxEditForm')), 'EDIT: a draft is edited in place');
    await d.fill('#cxEStem', 'Trace the loop and give the printed output:\n```c\nfor (int i = 0; i < 3; i++) printf("%d ", a[i] * 2);\n```\nThen state its time complexity and justify it. <img src=x onerror=alert(1)>');
    await btnIn(d, '#cxEditForm', 'Preview'); await sleep(300);
    const pv = await d.evaluate(() => { const p = document.getElementById('cxEPreview') as any; return { code: p.querySelector('pre.stem-code')?.textContent || '', img: !!p.querySelector('img'), txt: p.textContent }; });
    check(/printf\("%d ", a\[i\] \* 2\)/.test(pv.code) && !pv.img && /onerror/.test(pv.txt), 'PREVIEW: the code is shown as a code block, and markup in the text is shown as text (never rendered)');
    await click(d, '#cxESave'); await sleep(1200);
    const afterEdit = ((await prisma.$queryRawUnsafe(`SELECT id, stem FROM "ExamQuestionVersion" WHERE "questionId"=$1`, Q.qid)) as any[]);
    check(afterEdit.length === 1 && afterEdit[0].id === Q.vid && /justify it/.test(afterEdit[0].stem), 'EDIT: saving a draft updates the same version (no new version for a draft)');

    // history
    await btnIn(d, row, 'Version history'); await d.waitForSelector(`${row} .cxHistory`);
    check(/v1 - HARD, 5 marks - unverified, draft/.test(await text(d, `${row} .cxHistory`)), 'HISTORY: version history lists v1 (unverified draft)');

    // the author cannot verify their own question
    await btnIn(d, row, 'Verify...'); await d.waitForSelector('#cxVerifyForm');
    await d.evaluate(() => document.querySelectorAll('#cxVerifyForm input[type=checkbox]').forEach((c: any) => { c.checked = true; }));
    await click(d, '#cxApprove'); await sleep(1000);
    check(((await prisma.$queryRawUnsafe(`SELECT "verificationStatus" s FROM "ExamQuestionVersion" WHERE id=$1`, Q.vid)) as any[])[0].s === 'UNVERIFIED' && /.+/.test(await text(d, '#cxDevMsg')), 'CONTROLS: the author cannot verify their own question (server refuses; it stays unverified)', await text(d, '#cxDevMsg'));

    // ================================================= second Developer verifies, places in outline, publishes
    const D2 = await openPage(browser, dev2.token); const e = D2.page;
    await e.evaluate((id) => { courseIdCache['dsa'] = id; (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }, dsa.id); await sleep(1200);
    await e.evaluate(() => (document.querySelector('#devNav [data-dev-sec="bank"]') as any).click()); await e.waitForSelector(row, { timeout: 15000 });
    await btnIn(e, row, 'Verify...'); await e.waitForSelector('#cxVerifyForm');
    await e.evaluate(() => document.querySelectorAll('#cxVerifyForm input[type=checkbox]').forEach((c: any) => { c.checked = true; }));
    await click(e, '#cxApprove'); await sleep(1500);
    check(((await prisma.$queryRawUnsafe(`SELECT "verificationStatus" s FROM "ExamQuestionVersion" WHERE id=$1`, Q.vid)) as any[])[0].s === 'VERIFIED', 'CONTROLS: another Developer verifies it with the checklist');
    await btnIn(e, row, 'Outline...'); await e.waitForSelector('#cxOutlineRef'); await e.fill('#cxOutlineRef', 'Week 2: arrays'); await btnIn(e, row, 'Mark IN outline'); await sleep(1200);
    check(await hasBtn(e, row, 'Publish'), 'CONTROLS: a verified question offers Publish');
    await btnIn(e, row, 'Publish'); await sleep(1500);
    const pubd = ((await prisma.$queryRawUnsafe(`SELECT "publicationStatus" p, "outlineStatus" o FROM "ExamQuestionVersion" WHERE id=$1`, Q.vid)) as any[])[0];
    check(pubd.p === 'PUBLISHED' && pubd.o === 'IN_OUTLINE', 'CONTROLS: it is placed in the outline and published (only by an explicit click)');

    // editing a published question -> new version; the published one is untouched
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="bank"]') as any).click()); await d.waitForSelector(row, { timeout: 15000 }); await sleep(500);
    await btnIn(d, row, 'Edit...'); await d.waitForSelector('#cxEditForm');
    check(/will not be changed/.test(await text(d, '#cxEditForm')) && /Save as new version/.test(await text(d, '#cxEditForm')), 'EDIT: a published question is not overwritten; the form says it will create a new version');
    await d.fill('#cxEStem', 'VERSION 2: trace the loop below and give the printed output.\n```c\nfor (int i = 0; i < 4; i++) printf("%d", a[i]);\n```'); await d.fill('#cxEMin', '6');
    await click(d, '#cxESave'); await sleep(1500);
    const vs = ((await prisma.$queryRawUnsafe(`SELECT "versionNo" n, "publicationStatus" p, "verificationStatus" v, stem, "expectedMinutes" em FROM "ExamQuestionVersion" WHERE "questionId"=$1 ORDER BY "versionNo"`, Q.qid)) as any[]);
    check(vs.length === 2 && vs[0].p === 'PUBLISHED' && /justify it/.test(vs[0].stem) && vs[1].p === 'DRAFT' && vs[1].v === 'UNVERIFIED' && /VERSION 2/.test(vs[1].stem) && vs[1].em === 6, 'EDIT: v2 is a new unverified draft; v1 stays published and unchanged');
    const v2row = `.cx-qrow[data-version]`; await sleep(300);
    const histOk = await d.evaluate(async () => { const rows = Array.from(document.querySelectorAll('.cx-qrow')) as any[]; const r = rows.find((x) => /VERSION 2/.test(x.textContent)); if (!r) return ''; const b = Array.from(r.querySelectorAll('button')).find((x: any) => x.textContent.trim() === 'Version history') as any; b.click(); await new Promise((res) => setTimeout(res, 1200)); return (r.querySelector('.cxHistory')?.textContent || ''); });
    check(/v1 .*published/.test(histOk) && /v2 .*unverified, draft/.test(histOk), 'HISTORY: both versions are listed (v1 published, v2 unverified draft)', histOk);
    void v2row;

    // ================================================= INDIVIDUAL FINAL TEST GRANT through the grant UI
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="testing"]') as any).click()); await d.waitForSelector('#tdSearch', { timeout: 15000 }); await sleep(800);
    check(!(await visible(d, 'tdCourseExam')), 'GRANT UI: the retired course-wide exam option is not offered');
    await d.fill('#tdSearch', 'FT-Stu1'); await click(d, '#tdSearchBtn'); await sleep(900); await click(d, '#tdResults label[data-uid] input');
    await d.evaluate((id) => (document.querySelector(`#tdTopics input[data-topic="${id}"]`) as any).click(), arr.id);
    await click(d, '#tdLevels input[data-level="FINAL"]');
    await d.fill('#tdReason', 'Final Test demonstration for Arrays');
    await click(d, '#tdReview'); await d.waitForSelector('#tdConfirm');
    const conf = await text(d, '#tdConfirm');
    check(/Stu1/.test(conf) && /FT-Stu1/.test(conf) && /Arrays/.test(conf) && /Final Test/.test(conf) && /1 student x 1 assessment = 1 grant/.test(conf), 'GRANT UI: the confirmation names the student (with Student ID), the topic and "Final Test"', conf.slice(0, 300));
    await d.check('#tdConfirmCheck'); await click(d, '#tdSubmit'); await sleep(2000);
    const g1 = ((await prisma.$queryRawUnsafe(`SELECT id, "scopeType", "topicId", difficulty, status FROM "TestingOverride" WHERE "studentId"=$1`, s1.id)) as any[]);
    check(g1.length === 1 && g1[0].scopeType === 'TOPIC_FINAL' && g1[0].topicId === arr.id && g1[0].difficulty === null, 'GRANT UI: exactly one TOPIC_FINAL grant for Stu1 / Arrays was created');
    // a different student gets a different topic's Final Test (via the API)
    const exp = new Date(Date.now() + 86400000).toISOString();
    const g2 = await api('POST', '/dev/testing-overrides/batch', dev1.token, { courseCode: 'DSA', students: [{ userId: s2.id }], items: [{ type: 'TOPIC_FINAL', topicIds: [ll.id] }], reason: 'Linked List Final Test check', expiresAt: exp });
    const g2id = g2.json?.results?.[0]?.created?.[0]?.overrideId;
    check(g2.status === 200 && !!g2id, 'GRANT: a second student gets the Linked Lists Final Test independently', JSON.stringify(g2.json).slice(0, 200));

    // ================================================= STUDENT PORTAL
    const before = JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "TopicExamResult") r, (SELECT count(*)::int FROM "ExamAttempt" WHERE "isDevTest"=false) official`)) as any[])[0]);
    const S1 = await openPage(browser, s1.token); const p = S1.page;
    const openTopic = async (pg: Page, id: string, name: string) => { await pg.evaluate(([cid, tid, n]) => { courseIdCache['dsa'] = cid; (window as any).openAssessmentHub('dsa', tid, n); }, [dsa.id, id, name]); await sleep(1800); };
    await openTopic(p, arr.id, 'Arrays');
    const order = await p.evaluate(() => { const l = document.getElementById('assessHubLevels'), c = document.getElementById('examCard'), t = document.getElementById('examTestingBox'); return !!(l.compareDocumentPosition(c) & 4) && !!(c.compareDocumentPosition(t) & 4); });
    check(order && /Arrays Final Test/.test(await text(p, '#examCard')) && /Locked/.test(await text(p, '#examCard')), 'STUDENT: the Arrays Final Test card is below Easy / Medium / Hard and shows Locked (official progression unchanged)');
    check((await p.evaluate(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length)) === 3 && (await p.evaluate(() => (document.querySelector('#assessHubLevels [data-start-difficulty="HARD"]') as any).disabled)), 'STUDENT: Easy / Medium / Hard are all shown; Hard stays officially locked');
    check(await exists(p, '#cxFinalTesting') && /not counted/.test(await text(p, '#cxFinalTesting')) && /Start Final Test testing session/.test(await text(p, '#cxFinalTesting')), 'STUDENT: the Final Test grant is shown under the Final Test card, marked "not counted"');
    await openTopic(p, ll.id, 'Linked Lists');
    check(!(await exists(p, '#cxFinalTesting')) && /Linked Lists Final Test/.test(await text(p, '#examCard')), 'STUDENT: the Arrays grant does NOT appear on Linked Lists (no cross-topic unlock)');
    const cross = await api('POST', `/testing-final-tests/${g2id}/start`, s1.token);
    check(cross.status === 404, 'ISOLATION: Stu1 cannot start Stu2\'s grant by calling the API directly');
    const ftOfficial = await api('POST', `/topics/${arr.id}/exam/start`, s1.token, {});
    check(ftOfficial.status === 403, 'ISOLATION: the testing grant does not open the OFFICIAL Final Test (direct API call refused)');

    await openTopic(p, arr.id, 'Arrays');
    await click(p, '#cxFinalTestingStart'); await sleep(2000);
    check(await visible(p, 'examView'), 'SESSION: Start opens the Final Test screen');
    check(/Testing session - not counted/.test(await text(p, '#examDevBanner')) && await visible(p, 'examDevBanner') && !(await visible(p, 'examDevBar')), 'SESSION: the banner says "Testing session - not counted" and the Developer auto-fill bar is NOT shown to the student');
    const att = ((await prisma.$queryRawUnsafe(`SELECT id, "isDevTest", "startedAt", "deadlineAt", "configSnapshot"->>'testingOverrideId' ov, jsonb_array_length("servedQuestions") n, "topicId" FROM "ExamAttempt" WHERE "userId"=$1`, s1.id)) as any[]);
    const wantMin = Math.ceil((5 * 10 + 5 * 3) * 1.1);
    check(att.length === 1 && att[0].isDevTest === true && att[0].ov === g1[0].id && att[0].topicId === arr.id && att[0].n === 10, 'SESSION: one isolated attempt (isDevTest) for Arrays, linked to the grant, with 10 published questions');
    const durMin = Math.round((new Date(att[0].deadlineAt).getTime() - new Date(att[0].startedAt).getTime()) / 60000);
    check(durMin === wantMin || durMin === Math.ceil((4 * 10 + 12 + 5 * 3) * 1.1) || durMin === Math.ceil((4 * 10 + 6 + 5 * 3) * 1.1), 'TIMER: the duration is computed from the served questions\' estimated minutes plus 10% (' + durMin + ' min)', String(durMin));
    const t1txt = await text(p, '#examTimer');
    check(/^\d{1,3}:\d\d$/.test(t1txt) && Math.abs(Number(t1txt.split(':')[0]) - durMin) <= 1, 'TIMER: the screen shows the server time remaining (' + t1txt + ')');
    const ta = await p.evaluate(() => { const t = document.querySelector('#examAnswerArea textarea') as any; if (!t) return false; t.value = 'alpha1 correct output 2 4 6'; t.dispatchEvent(new Event('input')); return true; });
    await sleep(2500);
    check(ta && ((await prisma.$queryRawUnsafe(`SELECT jsonb_typeof("savedAnswers") t, "savedAnswers"::text s FROM "ExamAttempt" WHERE id=$1`, att[0].id)) as any[])[0].s.includes('alpha1'), 'AUTOSAVE: a written answer reaches the server');
    // a completely new page load (refresh): same attempt, same deadline
    await sleep(2000);
    const S1b = await openPage(browser, s1.token); const p2 = S1b.page;
    await openTopic(p2, arr.id, 'Arrays');
    check(/Resume Final Test testing session/.test(await text(p2, '#cxFinalTesting')), 'REFRESH: after a new page load the grant shows Resume');
    await click(p2, '#cxFinalTestingStart'); await sleep(2000);
    const att2 = ((await prisma.$queryRawUnsafe(`SELECT id, "deadlineAt" FROM "ExamAttempt" WHERE "userId"=$1`, s1.id)) as any[]);
    const t2txt = await text(p2, '#examTimer');
    check(att2.length === 1 && new Date(att2[0].deadlineAt).getTime() === new Date(att[0].deadlineAt).getTime() && await visible(p2, 'examView'), 'REFRESH: the same attempt resumes with the same server deadline (the timer is not reset)');
    check(Number(t2txt.split(':')[0]) * 60 + Number(t2txt.split(':')[1]) < Number(t1txt.split(':')[0]) * 60 + Number(t1txt.split(':')[1]), 'REFRESH: the remaining time kept counting down (' + t1txt + ' -> ' + t2txt + ')');
    const sub = await api('POST', `/exam-attempts/${att[0].id}/submit`, s1.token, {});
    check(sub.status === 200 && ((await prisma.$queryRawUnsafe(`SELECT status FROM "ExamAttempt" WHERE id=$1`, att[0].id)) as any[])[0].status === 'completed', 'SUBMIT: the testing attempt is graded and completed (keyword fallback; no AI call)');
    const res = await api('GET', `/exam-attempts/${att[0].id}/result`, s1.token);
    check(res.json?.testingSession === true && res.json?.achievement === null, 'RESULT: marked as a testing session and awards no achievement');
    const after = JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "TopicExamResult") r, (SELECT count(*)::int FROM "ExamAttempt" WHERE "isDevTest"=false) official`)) as any[])[0]);
    check(before === after, 'ISOLATION: no official attempt, mastery, Final Test result or official exam attempt changed', before + ' -> ' + after);
    const st = await api('GET', `/topics/${arr.id}/exam/state`, s1.token);
    check(st.json?.attempts?.used === 0 && st.json?.unlocked === false && !st.json?.activeAttempt, 'ISOLATION: the official Final Test state still shows 0 attempts used and Locked');

    // the second student's Linked Lists grant: no published questions -> honest refusal, grant not used up
    const s2start = await api('POST', `/testing-final-tests/${g2id}/start`, s2.token);
    const g2row = ((await prisma.$queryRawUnsafe(`SELECT "sessionsUsed" u FROM "TestingOverride" WHERE id=$1`, g2id)) as any[])[0];
    check(s2start.status === 409 && /NO_QUESTIONS/.test(JSON.stringify(s2start.json)) && g2row.u === 0, 'NO QUESTIONS: Linked Lists has no published questions, so the session is refused (no fallback to practice questions) and the grant is not used up');

    // ================================================= MONITOR: extend and revoke through the UI
    D1.prompts.push('48', 'student needs two days');
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="testing"]') as any).click()); await d.waitForSelector('#tdMonBody', { timeout: 15000 }); await sleep(1500);
    check(/Final Test - Arrays/.test(await text(d, `.td-grant[data-override="${g1[0].id}"]`)) && /Completed/.test(await text(d, `.td-grant[data-override="${g1[0].id}"]`)), 'MONITOR: the Arrays Final Test grant shows as Completed with its attempt');
    await click(d, `.td-grant[data-override="${g2id}"] .td-extend`); await sleep(1500);
    const ext = ((await prisma.$queryRawUnsafe(`SELECT "expiresAt" e FROM "TestingOverride" WHERE id=$1`, g2id)) as any[])[0];
    const hrs = (new Date(ext.e + 'Z').getTime() - Date.now()) / 3600000, hrs2 = (new Date(ext.e).getTime() - Date.now()) / 3600000;
    check((hrs > 47 && hrs < 49) || (hrs2 > 47 && hrs2 < 49), 'MONITOR: Extend expiry sets the new expiry (48 hours)', String(ext.e));
    D1.prompts.push('demonstration finished');
    await click(d, `.td-grant[data-override="${g2id}"] .td-revoke`); await sleep(1500);
    check(((await prisma.$queryRawUnsafe(`SELECT status FROM "TestingOverride" WHERE id=$1`, g2id)) as any[])[0].status === 'REVOKED', 'MONITOR: Revoke revokes that one grant');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "AuditLog" WHERE "entityId"=$1 AND action IN ('TESTING_GRANT','TESTING_EXTEND','TESTING_REVOKE')`, g2id)) as any[])[0].n === 3, 'AUDIT: grant, extend and revoke are all logged');
    const s2page = await openPage(browser, s2.token); await openTopic(s2page.page, ll.id, 'Linked Lists');
    check(!(await exists(s2page.page, '#cxFinalTesting')), 'REVOKE: the revoked grant no longer appears for that student');

    // ================================================= existing Easy assessment
    const S3 = await openPage(browser, s3.token); await openTopic(S3.page, arr.id, 'Arrays');
    await click(S3.page, '#assessHubLevels [data-start-difficulty="EASY"]');
    check(await waitText(S3.page, '#assessQuestionText', /Easy array question/), 'EXISTING: the official Easy assessment still starts and shows its questions');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "AssessmentAttempt" WHERE "userId"=$1 AND difficulty='EASY'`, s3.id)) as any[])[0].n === 1, 'EXISTING: it is an ordinary official Easy attempt');
    check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | ').slice(0, 400));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (Final Test + Developer Question Bank + individual grants: real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e?.stack ?? e)); process.exit(1); });
