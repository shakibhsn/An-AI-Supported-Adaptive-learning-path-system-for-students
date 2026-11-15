/**
 * QUESTION REVIEW WORKFLOW in the Developer console (real Chromium + the CURRENT frontend/index.html + the real Express app + minova_test). No AI.
 *  - API: GET /dev/question-bank/versions/:id/reviews returns the review history (reviewer name, outcome, reason, checklist), only for Developer / Admin;
 *  - the author-verifier rule is unchanged: the author still cannot verify their own version;
 *  - Readiness: a per-topic "5 theory + 5 problem-solving" matrix that lists EVERY topic of the course, including topics with no question;
 *  - Question bank: each version says whether students can get it, and if not, exactly why;
 *  - Review history panel: reviewer identity, decision and the reason for a change request.
 * Run: npx tsx tests/v2/reviewWorkflowConsole.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.FINAL_TEST_SOURCE = 'bank'; process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium, Page } from 'playwright';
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
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prismaSql } = require('../../src/services/v2/sql') as typeof import('../../src/services/v2/sql');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const qb = require('../../src/services/v2/questionBank.service') as typeof import('../../src/services/v2/questionBank.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fx = require('./fixtures') as typeof import('./fixtures');

declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let realBase = '';
const pageErrors: string[] = [];
async function api(method: string, p: string, token: string) {
  const res = await fetch(realBase + '/api' + p, { method, headers: { Authorization: `Bearer ${token}` } });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mkUser = async (name: string, role?: 'DEVELOPER') => {
  const u = await prisma.user.create({ data: { name, studentId: 'RW-' + name.replace(/\W/g, ''), email: `${name.replace(/\W/g, '').toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: u.id, role } });
  return { id: u.id, token: signToken({ userId: u.id, email: u.email }), actor: { id: u.id, role: 'DEVELOPER' as const } };
};
const text = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);

async function main() {
  if (((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d !== 'minova_test') throw new Error('REFUSING: not minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sql = prismaSql(prisma as any);
  const author = await mkUser('Author Dev', 'DEVELOPER'), reviewer = await mkUser('Reviewer Teacher', 'DEVELOPER'), student = await mkUser('Plain Student');

  const course = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures' } });
  const tQ = await prisma.topic.create({ data: { courseId: course.id, name: 'Queues' } });
  const tS = await prisma.topic.create({ data: { courseId: course.id, name: 'Stacks' } });
  await prisma.topic.create({ data: { courseId: course.id, name: 'Trees' } });          // no question at all: must still appear in the matrix
  const mk = async (topicId: string, type: 'PROBLEM_SOLVING' | 'SHORT_ANSWER', n: number) => (await qb.createQuestion(sql, author.actor, { courseId: course.id, topicId, subtopic: 'Basics', questionType: type, stem: `Question ${n} on this topic: explain and justify your answer carefully.`, difficulty: 'MEDIUM', marks: type === 'PROBLEM_SOLVING' ? 5 : 2, expectedMinutes: type === 'PROBLEM_SOLVING' ? 9 : 3, rubric: fx.rubricForMarks(type === 'PROBLEM_SOLVING' ? 5 : 2) } as any)).versionId;
  const vPub = await mk(tQ.id, 'PROBLEM_SOLVING', 1), vDraft = await mk(tQ.id, 'SHORT_ANSWER', 2), vChanges = await mk(tQ.id, 'SHORT_ANSWER', 3), vNoOutline = await mk(tS.id, 'PROBLEM_SOLVING', 4);
  await qb.verifyVersion(sql, reviewer.actor, vPub, { outcome: 'APPROVED', checklist: fx.allTrue, note: 'checked every number' }, fx.policyOff);
  await qb.setOutline(sql, reviewer.actor, vPub, 'IN_OUTLINE', 'Week 6'); await qb.publishVersion(sql, reviewer.actor, vPub);
  const partial = { ...fx.allTrue, rubricSumsToMarks: false };
  await qb.verifyVersion(sql, reviewer.actor, vChanges, { outcome: 'CHANGES_REQUESTED', checklist: partial as any, note: 'The rubric does not add up to the marks' }, fx.policyOff);
  await qb.verifyVersion(sql, reviewer.actor, vNoOutline, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff);

  // ================================================= API
  let selfErr = ''; try { await qb.verifyVersion(sql, author.actor, vDraft, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); } catch (e: any) { selfErr = e.code || String(e); }
  check(selfErr === 'SELF_REVIEW', 'RULE: the author still cannot verify their own question (unchanged)', selfErr);
  const h1 = await api('GET', `/dev/question-bank/versions/${vChanges}/reviews`, author.token);
  check(h1.status === 200 && h1.json.authorName === 'Author Dev' && h1.json.reviews.length === 1 && h1.json.reviews[0].reviewerName === 'Reviewer Teacher' && h1.json.reviews[0].outcome === 'CHANGES_REQUESTED' && /does not add up/.test(h1.json.reviews[0].note) && h1.json.reviews[0].checklist.rubricSumsToMarks === false, 'HISTORY API: reviewer identity, the decision, the reason and the checklist of a change request', JSON.stringify(h1.json).slice(0, 300));
  const h2 = await api('GET', `/dev/question-bank/versions/${vPub}/reviews`, reviewer.token);
  check(h2.status === 200 && h2.json.outlineRef === 'Week 6' && h2.json.reviews[0].outcome === 'APPROVED' && h2.json.publicationStatus === 'PUBLISHED', 'HISTORY API: an approved, published version shows its approval and outline reference');
  check((await api('GET', `/dev/question-bank/versions/${vDraft}/reviews`, author.token)).json.reviews.length === 0, 'HISTORY API: a version nobody reviewed has an empty history');
  check((await api('GET', `/dev/question-bank/versions/${vPub}/reviews`, student.token)).status === 404, 'SECURITY: a student cannot read the review history (404)');
  check((await api('GET', `/dev/question-bank/versions/nope/reviews`, author.token)).status === 404, 'HISTORY API: an unknown version is a 404');

  // ================================================= BROWSER
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const d = await ctx.newPage();
    d.on('pageerror', (e) => pageErrors.push(String(e)));
    await d.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
    await d.route('http://api.test/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
      return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
    });
    await d.route(/^https?:\/\/(?!api\.test)/, (route) => route.abort());
    await d.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' });
    await d.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, reviewer.token);
    await d.evaluate((id) => { courseIdCache['dsa'] = id; (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }, course.id); await sleep(1500);
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="readiness"]') as any).click());
    await d.waitForSelector('#cxTopicMatrix', { timeout: 15000 }).catch(() => undefined);
    const matrix = await d.evaluate(() => Array.from(document.querySelectorAll('#cxTopicMatrix tbody tr')).map((tr: any) => Array.from(tr.querySelectorAll('td')).map((td: any) => td.textContent.trim())));
    const row = (n: string) => matrix.find((r) => r[0] === n) || [];
    check(matrix.length === 3 && row('Trees')[3] === '10 missing', 'READINESS: the matrix lists every topic, including one with no question at all (Trees: 10 missing)', JSON.stringify(matrix));
    check(row('Queues')[2] === '1' && row('Queues')[1] === '0' && row('Queues')[3] === '9 missing' && row('Stacks')[3] === '10 missing', 'READINESS: per topic, published theory and problem-solving counts and what is still missing for 5 + 5', JSON.stringify([row('Queues'), row('Stacks')]));
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="bank"]') as any).click());
    await d.waitForSelector('.cx-qrow', { timeout: 15000 }).catch(() => undefined); await sleep(600);
    const elig = (v: string) => text(d, `.cx-qrow[data-version="${v}"] .cx-eligibility`);
    check(/Students can get this version/.test(await elig(vPub)), 'BANK: a verified, in-outline, published version says students can get it');
    check(/not verified by a second reviewer/.test(await elig(vDraft)) && /outline status not decided/.test(await elig(vDraft)) && /not published/.test(await elig(vDraft)), 'BANK: an unreviewed draft says exactly why it is blocked');
    check(!/not verified/.test(await elig(vNoOutline)) && /outline status not decided/.test(await elig(vNoOutline)), 'BANK: a verified version with no outline decision is blocked only by that (and publication)');
    await d.evaluate((v) => { const b = Array.from(document.querySelectorAll(`.cx-qrow[data-version="${v}"] button`)).find((x: any) => x.textContent === 'Review history') as any; b.click(); }, vChanges);
    await d.waitForSelector(`.cx-qrow[data-version="${vChanges}"] .cx-reviews`, { timeout: 10000 }).catch(() => undefined);
    const hist = await text(d, `.cx-qrow[data-version="${vChanges}"] .cx-reviews`);
    check(/Author: Author Dev/.test(hist) && /can never verify/.test(hist) && /Reviewer Teacher/.test(hist) && /Changes requested/.test(hist) && /reason: The rubric does not add up to the marks/.test(hist) && /not confirmed: rubricSumsToMarks/.test(hist), 'REVIEW HISTORY: shows the author, the reviewer, the decision, the reason and the unchecked item', hist.slice(0, 300));
    check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | ').slice(0, 300));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (question review workflow in the Developer console: real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e?.stack ?? e)); process.exit(1); });
