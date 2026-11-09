/**
 * STUDENT PORTAL browser verification: real Chromium + the CURRENT frontend/index.html (served from its own http origin so localStorage behaves as in
 * production) + the real Express app + `minova_test`. Real login with a real bcrypt password, no token injection.
 *  - login: loading state, wrong-password error, success, token storage;
 *  - session: refresh keeps the session and the screen, an invalid/expired token falls back to login, logout clears everything and Back cannot
 *    reveal a protected screen;
 *  - navigation: Back/Forward between screens;
 *  - error state: the dashboard shows a readable message when the API is unavailable (503);
 *  - layouts: desktop 1280, tablet 820, mobile 390 - no horizontal page scroll and the key controls visible on every main screen;
 *  - StudyGuard activity timer: pauses when the tab is hidden, resumes when visible, playback pause combines with it, and the server receives the
 *    ACTIVE seconds only.
 * No AI provider is called. Run: npx tsx tests/v2/studentPortalBrowser.minovaTest.ts
 */
import '../integration/testEnv';
import http from 'http';
import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

declare const window: any; declare const document: any; declare const localStorage: any; declare const location: any; declare const getComputedStyle: any; declare const ActivityTracker: any; declare const courseIdCache: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HTML = fs.readFileSync(path.join(__dirname, '../../../frontend/index.html'), 'utf8');
const TOKEN_KEY = 'adaptive_learning_path_token';
const PASSWORD = 'Pilot-Check-2026!';
let realBase = '';
const pageErrors: string[] = [];
type Fault = { path: RegExp; status: number; delayMs?: number } | null;

async function openApp(browser: Browser, viewport = { width: 1280, height: 900 }, fault: { current: Fault } = { current: null }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await ctx.route('http://app.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: HTML }));
  await ctx.route(/^https?:\/\/(?!app\.test|api\.test)/, (route) => route.request().resourceType() === 'document' ? route.abort() : route.continue());
  await ctx.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const f = fault.current;
    if (f && f.path.test(u.pathname)) {
      if (f.delayMs) await sleep(f.delayMs);
      if (f.status !== 200) return route.fulfill({ status: f.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'The service is temporarily unavailable. Please try again shortly.' }) });
    }
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  for (let a = 1; ; a++) { try { await page.goto('http://app.test/index.html', { waitUntil: 'domcontentloaded' }); break; } catch (e) { if (a >= 3) throw e; } }
  return { ctx, page, fault };
}
const active = (page: Page) => page.evaluate(() => document.querySelector('.screen-view.active')?.id || '');
const waitActive = (page: Page, re: RegExp, ms = 10000) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.screen-view.active')?.id || ''), re.source, { timeout: ms }).then(() => true).catch(() => false);
const token = (page: Page) => page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY);
const isVisible = (page: Page, sel: string) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string, password: string) {
  await page.fill('#loginEmail', email); await page.fill('#loginPassword', password);
  await page.evaluate(() => (document.getElementById('authSubmitBtn') as any).click());
}

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const arrays = await prisma.topic.create({ data: { courseId: course.id, name: 'Arrays' } });
  // real course materials (the recommendation's "Open material" must reach the stored item itself)
  const matVideo = await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: arrays.id, title: 'Arrays basics video', type: 'VIDEO', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', difficulty: 'EASY', language: 'EN', provider: 'YouTube', sortOrder: 1 } as any });
  const matNotes = await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: arrays.id, title: 'Arrays reading notes', type: 'ARTICLE', url: 'https://example.edu/arrays-notes', difficulty: 'EASY', sortOrder: 2 } as any });
  for (let i = 0; i < 6; i++) await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: arrays.id, title: `Arrays extra resource ${i}`, type: 'ARTICLE', url: `https://example.edu/extra-${i}`, difficulty: 'MEDIUM', sortOrder: 10 + i } as any });
  const email = 'portal.student@example.test';
  const stu = await prisma.user.create({ data: { name: 'Portal Student', studentId: 'PS-0001', email, passwordHash: await hashPassword(PASSWORD) } });

  const browser = await chromium.launch();
  try {
    // ================================================= LOGIN
    const A = await openApp(browser); const p = A.page;
    check(await waitActive(p, /^s01$/), 'BOOT: with no session the login screen is shown');
    await login(p, email, 'wrong-password-123');
    const errShown = await p.waitForFunction(() => !document.getElementById('loginError').classList.contains('hidden'), null, { timeout: 8000 }).then(() => true).catch(() => false);
    const errText = await p.evaluate(() => document.getElementById('loginErrorText').textContent || '');
    check(errShown && errText.trim().length > 0 && !/stack|prisma|sql|undefined/i.test(errText), 'LOGIN: a wrong password shows a readable error and no internal detail', errText);
    check(!(await token(p)) && (await active(p)) === 's01', 'LOGIN: a failed login stores no token and stays on the login screen');

    A.fault.current = { path: /\/auth\/login$/, status: 200, delayMs: 1200 };
    await login(p, email, PASSWORD); await sleep(300);
    const busy = await p.evaluate(() => { const b = document.getElementById('authSubmitBtn') as any; return { t: b.textContent, d: b.disabled }; });
    check(/Logging in/i.test(busy.t) && busy.d === true, 'LOGIN: while the request is in flight the button shows "Logging in..." and is disabled (no double submit)', JSON.stringify(busy));
    check(await waitActive(p, /^(s02|s15)$/), 'LOGIN: a correct password signs in (onboarding for a student with no diagnostics, or the overview)', await active(p));
    A.fault.current = null;
    check(!!(await token(p)), 'LOGIN: the session token is stored');

    // ================================================= NAVIGATION + REFRESH
    await p.evaluate(() => (window as any).switchScreen('s02')); await waitActive(p, /^s02$/);
    const dashOk = await p.waitForFunction((n) => (document.getElementById('dashCourseGrid')?.textContent || '').includes(n), course.name, { timeout: 10000 }).then(() => true).catch(() => false);
    check(dashOk, 'DASHBOARD: the overview loads the course cards from the API');
    await p.evaluate(() => (window as any).switchScreen('s20')); await waitActive(p, /^s20$/);
    await p.evaluate(() => (window as any).switchScreen('s14')); await waitActive(p, /^s14$/);
    await p.goBack(); check(await waitActive(p, /^s20$/), 'NAVIGATION: the browser Back button returns to the previous screen (My Courses)', await active(p));
    await p.goForward(); check(await waitActive(p, /^s14$/), 'NAVIGATION: Forward returns to the Profile screen', await active(p));
    await p.reload({ waitUntil: 'domcontentloaded' });
    check(await waitActive(p, /^s14$/), 'REFRESH: a hard refresh keeps the student signed in and on the same screen', await active(p));
    check(!!(await token(p)), 'REFRESH: the session survives the reload');

    // ================================================= ERROR STATE (API unavailable)
    A.fault.current = { path: /\/api\/courses$/, status: 503 };
    await p.evaluate(() => (window as any).switchScreen('s02')); await waitActive(p, /^s02$/);
    const errState = await p.waitForFunction(() => /Could not load your courses/i.test(document.getElementById('dashCourseGrid')?.textContent || ''), null, { timeout: 10000 }).then(() => true).catch(() => false);
    check(errState, 'ERROR STATE: when the API answers 503 the dashboard shows "Could not load your courses" instead of an empty or broken page');
    check((await active(p)) === 's02' && !!(await token(p)), 'ERROR STATE: a temporary outage does not log the student out');
    A.fault.current = null;

    // ================================================= STUDYGUARD ACTIVITY TIMER (pause / resume)
    await p.evaluate((cid) => { courseIdCache['dsa'] = cid; }, course.id);
    await p.evaluate((cid) => ActivityTracker.start('READING', { courseId: cid }), course.id);
    // a plain string (not a compiled closure) so the bundler's helper names never reach the page
    const setHidden = (h: boolean) => p.evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: ${h} }); Object.defineProperty(document, 'visibilityState', { configurable: true, value: '${h ? 'hidden' : 'visible'}' }); document.dispatchEvent(new Event('visibilitychange'));`);
    const st = () => p.evaluate(() => ActivityTracker.getState());
    const s0 = await st(); check(!!s0 && s0.running === true, 'TIMER: a study session starts running while the tab is visible', JSON.stringify(s0));
    await sleep(1200);
    await setHidden(true); const h1 = await st(); await sleep(1500); const h2 = await st();
    check(h1.running === false && h2.running === false && Math.abs(h2.accumulatedSeconds - h1.accumulatedSeconds) < 0.05, 'TIMER: hiding the tab pauses the clock (no time counted while hidden)', JSON.stringify({ h1, h2 }));
    await setHidden(false); await sleep(1000); const v1 = await st();
    check(v1.running === true && v1.accumulatedSeconds > h2.accumulatedSeconds + 0.7, 'TIMER: returning to the tab resumes the clock', JSON.stringify(v1));
    await p.evaluate(() => ActivityTracker.pausePlayback()); const pp1 = await st();
    await setHidden(true); await setHidden(false); const pp2 = await st();
    check(pp1.running === false && pp2.running === false, 'TIMER: a paused video keeps the clock paused even after the tab is hidden and shown again (pause reasons combine)', JSON.stringify({ pp1, pp2 }));
    await p.evaluate(() => ActivityTracker.resumePlayback()); check((await st()).running === true, 'TIMER: resuming playback resumes the clock');
    const before = (await st()).accumulatedSeconds;
    await p.evaluate(() => ActivityTracker.end()); await sleep(600);
    const row = await prisma.learningActivity.findFirst({ where: { userId: stu.id, activityType: 'READING' }, orderBy: { startedAt: 'desc' } });
    check(!!row && row.endedAt !== null && row.durationSeconds >= 1 && row.durationSeconds <= Math.ceil(before) + 1 && row.durationSeconds < 5, 'TIMER: the server records only the ACTIVE seconds (about 2 s; the 1.5 s hidden period is excluded)', JSON.stringify({ d: row?.durationSeconds, before }));

    // ================================================= LOGOUT
    await p.evaluate(() => (window as any).switchScreen('s20')); await waitActive(p, /^s20$/);
    await p.evaluate(() => (window as any).handleLogout());
    check(await waitActive(p, /^s01$/), 'LOGOUT: the student returns to the login screen');
    check(!(await token(p)), 'LOGOUT: the token is removed from the browser');
    await p.goBack(); await sleep(400);
    check((await active(p)) === 's01', 'LOGOUT: the Back button cannot reveal a protected screen after logout', await active(p));
    await p.reload({ waitUntil: 'domcontentloaded' });
    check(await waitActive(p, /^s01$/), 'LOGOUT: after a refresh the student is still logged out');
    check((await p.evaluate(() => (document.getElementById('loginEmail') as any).value)) === '', 'LOGOUT: the login form is cleared');
    await A.ctx.close();

    // ================================================= INVALID / EXPIRED TOKEN
    const B = await openApp(browser);
    await B.page.evaluate((k) => { localStorage.setItem(k, 'not-a-valid-token'); }, TOKEN_KEY);
    await B.page.evaluate(() => { location.hash = '#s02'; }); await B.page.reload({ waitUntil: 'domcontentloaded' });   // a real page load (a hash-only goto would not reload)
    check(await waitActive(B.page, /^s01$/), 'SESSION: an invalid or expired token falls back to the login screen');
    check(!(await token(B.page)), 'SESSION: the invalid token is cleared');
    await B.ctx.close();

    // ================================================= LAYOUTS
    const sizes = [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1180 }, { n: 'mobile', width: 390, height: 844 }];
    for (const v of sizes) {
      const L = await openApp(browser, { width: v.width, height: v.height }); const q = L.page;
      await waitActive(q, /^s01$/);
      const o1 = await overflowX(q);
      check(o1 <= 1 && await isVisible(q, '#loginEmail') && await isVisible(q, '#authSubmitBtn'), `LAYOUT ${v.n} ${v.width}px: login form fully visible, no horizontal scroll`, `overflow=${o1}`);
      await login(q, email, PASSWORD); await waitActive(q, /^(s02|s15)$/);
      const bad: string[] = [];
      for (const s of ['s02', 's20', 's13', 's14', 's16']) {
        await q.evaluate((id) => (window as any).switchScreen(id), s); await waitActive(q, new RegExp('^' + s + '$')); await sleep(700);
        const o = await overflowX(q); if (o > 1) bad.push(`${s}:+${o}px`);
      }
      check(bad.length === 0, `LAYOUT ${v.n} ${v.width}px: overview, My Courses, Progress, Profile and Course Selection have no horizontal page scroll`, bad.join(' '));
      // the topic page: Easy / Medium / Hard and the (locked) Final Test card below them
      await q.evaluate(([cid, tid]) => { courseIdCache['dsa'] = cid; (window as any).openAssessmentHub('dsa', tid, 'Arrays'); }, [course.id, arrays.id]);
      const hubOk = await q.waitForFunction(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length === 3 && /Final Test/.test(document.getElementById('examCard')?.textContent || ''), null, { timeout: 10000 }).then(() => true).catch(() => false);
      await sleep(500);
      const hubO = await overflowX(q);
      const cardsVisible = await q.evaluate(() => Array.from(document.querySelectorAll('#assessHubLevels [data-start-difficulty]')).concat([document.getElementById('examCard')]).every((e: any) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.right <= window.innerWidth + 1; }));
      check(hubOk && hubO <= 1 && cardsVisible, `LAYOUT ${v.n} ${v.width}px: the topic page shows Easy / Medium / Hard and the Final Test card inside the screen width`, `hub=${hubOk} overflow=${hubO} inside=${cardsVisible}`);
      // ADAPTIVE LEARNING card on the Course page: real (empty) state for a student with no results, then a rendered recommendation
      await q.evaluate(() => { (window as any).switchScreen('s03'); (window as any).switchOverviewTab('dsa'); });
      const emptyOk = await q.waitForFunction(() => document.getElementById('adaptiveCard')?.dataset.state === 'empty', null, { timeout: 10000 }).then(() => true).catch(() => false);
      const emptyText = await q.evaluate(() => document.getElementById('adaptiveCard')?.textContent || '');
      check(emptyOk && /Not enough learning activity/.test(emptyText) && /Go to Assessments/.test(emptyText) && (await overflowX(q)) <= 1, `ADAPTIVE ${v.n} ${v.width}px: a student without results sees the "what to do first" message on the Course page`, emptyText.slice(0, 160));
      await q.route('http://api.test/api/ai/advisor', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({
        success: true, enabled: true, provider: 'gemini', fallback: false, cached: false, generatedAt: '2026-11-09T10:00:00Z',
        report: { summary: 'Arrays needs attention <img src=x onerror="window.__xss=1">', nextStep: { topic: 'Arrays', action: 'practise', reason: 'Easy best is 62%, below the 80% pass mark.' }, priorityTopics: ['Arrays'], recommendedMaterials: [{ materialId: matVideo.id, ref: 'M1', title: 'Arrays basics video with a fairly long title that must wrap on a phone screen', topic: 'Arrays', type: 'video', why: 'Start with the basics.', completed: false }], nextGoal: 'Reach 80% in the Arrays Easy assessment.', weakTopicRelationships: [], studyPlan: [], encouragement: 'You are close.' },
        insights: { dataSufficient: true, weakTopics: [{ topic: 'Arrays', mastery: 45, reasons: ['mastery 45% (Needs Improvement)', 'EASY assessment best 62% (pass mark 80%)'] }], suggestedNext: { topic: 'Arrays', action: 'practise', reason: 'Easy best is 62%.' }, evidence: { assessmentsCompleted: 2, finalTestsTaken: 0, practiceAnswers: 6, studyMinutes: 25, materialsCompleted: 0 } } }) }));
      await q.evaluate(() => (window as any).switchOverviewTab('dsa'));
      const okState = await q.waitForFunction(() => document.getElementById('adaptiveCard')?.dataset.state === 'ok', null, { timeout: 10000 }).then(() => true).catch(() => false);
      const okText = await q.evaluate(() => document.getElementById('adaptiveCard')?.textContent || '');
      const xss = await q.evaluate(() => !!document.querySelector('#adaptiveCard img') || (window as any).__xss === 1);
      check(okState && /Practise questions: Arrays/.test(okText) && /Reach 80%/.test(okText) && /Arrays basics video/.test(okText) && /Weak-topic priorities/.test(okText) && /Gemini/.test(okText) && /Update recommendations/.test(okText), `ADAPTIVE ${v.n} ${v.width}px: the recommendation shows next step, goal, material, weak-topic priorities and the provider`, okText.slice(0, 200));
      check(!xss, `ADAPTIVE ${v.n} ${v.width}px: AI text is escaped (no HTML injection)`);
      check((await overflowX(q)) <= 1 && await q.evaluate(() => { const r = document.getElementById('adaptiveCard')!.getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1; }), `ADAPTIVE ${v.n} ${v.width}px: the card fits the screen width (no sideways scroll)`);
      // "Open material" goes to the recommended item itself (same course), highlighted, in view and focused
      const openRec = async () => { await q.evaluate(() => (document.querySelector('#adaptiveCard [data-adaptive-materials]') as any).click()); };
      const target = () => q.waitForFunction(() => !!document.querySelector('#materialsPanel [data-adaptive-target]'), null, { timeout: 12000 }).then(() => true).catch(() => false);
      const targetInfo = () => q.evaluate(() => { const t = document.querySelector('#materialsPanel [data-adaptive-target]') as any; if (!t) return null; const r = t.getBoundingClientRect(); return { text: t.textContent, inView: r.top < window.innerHeight && r.bottom > 0, focused: t.contains(document.activeElement), ring: t.classList.contains('ring-2') }; });
      await openRec();
      const found = await target(); await sleep(900); const info = await targetInfo();
      check(found && (await active(q)) === 's09' && /Arrays basics video/.test(info?.text || '') && info!.inView && info!.focused && info!.ring, `MATERIAL NAV ${v.n} ${v.width}px: "Open material" opens the Materials screen at the recommended item (highlighted, in view, focused)`, JSON.stringify({ found, screen: await active(q), info }));
      check((await overflowX(q)) <= 1, `MATERIAL NAV ${v.n} ${v.width}px: no sideways scroll on the Materials screen`);
      if (v.n === 'desktop') {
        // hidden by the video-language filter -> the filter switches to "All" and the item is still reached
        await q.evaluate(() => (document.querySelector('#materialLanguageBar [data-lang="BN"]') as any).click()); await sleep(500);
        const hidden = await q.evaluate((id) => !document.querySelector(`#materialsPanel [data-mat-id="${id}"]`), matVideo.id);
        await q.evaluate(() => { (window as any).switchScreen('s03'); (window as any).switchOverviewTab('dsa'); });
        await q.waitForFunction(() => document.getElementById('adaptiveCard')?.dataset.state === 'ok', null, { timeout: 10000 }).catch(() => undefined);
        await openRec(); const found2 = await target(); await sleep(500);
        const lang = await q.evaluate(() => (document.querySelector('#materialLanguageBar [aria-pressed="true"]') as any)?.dataset.lang);
        check(hidden && found2 && lang === 'ALL' && /Arrays basics video/.test((await targetInfo())?.text || ''), 'MATERIAL NAV: a recommendation hidden by the Bangla filter switches the filter to "All" and still opens the item', JSON.stringify({ hidden, found2, lang }));
        // deleted / inactive material -> stays on Materials and says so (no crash, nothing created)
        await q.route('http://api.test/api/ai/advisor', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ success: true, enabled: true, provider: 'gemini', report: { summary: 'x', nextStep: null, priorityTopics: [], recommendedMaterials: [{ materialId: 'deleted-material-id', ref: 'M1', title: 'Old removed video', topic: 'Arrays', type: 'VIDEO', why: 'was useful', completed: false }], nextGoal: '', weakTopicRelationships: [], studyPlan: [], encouragement: '' }, insights: { dataSufficient: true, weakTopics: [], suggestedNext: null, evidence: { assessmentsCompleted: 1, finalTestsTaken: 0, practiceAnswers: 0, studyMinutes: 0, materialsCompleted: 0 } } }) }));
        await q.evaluate(() => { (window as any).switchScreen('s03'); (window as any).switchOverviewTab('dsa'); });
        await q.waitForFunction(() => document.getElementById('adaptiveCard')?.dataset.state === 'ok', null, { timeout: 10000 }).catch(() => undefined);
        const before = await prisma.learningMaterial.count();
        await openRec();
        const toast = await q.waitForFunction(() => /no longer available/.test(document.body.textContent || ''), null, { timeout: 10000 }).then(() => true).catch(() => false);
        check(toast && (await active(q)) === 's09' && !(await q.evaluate(() => !!document.querySelector('#materialsPanel [data-adaptive-target]'))) && (await prisma.learningMaterial.count()) === before, 'MATERIAL NAV: a deleted material shows "no longer available", keeps the Materials screen open, and creates/changes nothing');
        check(!(await prisma.learningMaterial.findUnique({ where: { id: matNotes.id } }))?.isActive === false, 'MATERIAL NAV: existing material records are unchanged');
      }
      await q.unroute('http://api.test/api/ai/advisor');
      await q.evaluate(() => (window as any).switchScreen('s02')); await waitActive(q, /^s02$/);
      const logoutReachable = await q.evaluate(() => Array.from(document.querySelectorAll('button[onclick="handleLogout()"]')).some((b: any) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; }));
      check(logoutReachable, `LAYOUT ${v.n} ${v.width}px: a Logout control is visible`);
      await L.ctx.close();
    }
    check(pageErrors.length === 0, 'no uncaught JavaScript errors on any page', pageErrors.slice(0, 3).join(' | '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (student portal browser)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack || e.message)); process.exit(1); });
