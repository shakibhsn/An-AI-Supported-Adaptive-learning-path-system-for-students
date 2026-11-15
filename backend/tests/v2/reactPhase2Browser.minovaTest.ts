/**
 * LEARNSIGHT PHASE 2 (React + Vite) browser verification: real Chromium + the BUILT frontend-react/dist (run `npm run build` in frontend-react first)
 * + the real Express app + `minova_test`. The AI endpoint is answered by a mock inside the browser route (no provider is ever contacted).
 *  - authentication: wrong password, login, session restore on refresh, logout, protected routes, sign up, Developer/Admin role gate;
 *  - dashboard: merged introduction from the real account, Topics Completed from real passes, learning summary, classic-screen hand-off links;
 *  - materials: course tabs, Current Topic (real topics only, search, selection, address, refresh and deep link, unavailable topic), completion,
 *    external-link activity logging, language filter;
 *  - floating AI Assistant: closed by default, open / close / Escape, never shifts the content, quick prompts / explain / Continue send the
 *    existing backend contract, error state;
 *  - responsive (390 / 820 / 1280): no horizontal scroll, assistant inside the screen; text contrast;
 *  - the Phase 1 frontend file is not modified by Phase 2.
 * Run: npx tsx tests/v2/reactPhase2Browser.minovaTest.ts
 */
import '../integration/testEnv';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { CONTRAST_JS, DIST, ROOT, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

declare const window: any; declare const matchMedia: any; declare const document: any; declare const location: any; declare const getComputedStyle: any; declare const localStorage: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-React-2026!';
const TOKEN_KEY = 'adaptive_learning_path_token';
const pageErrors = kit.pageErrors; const external = kit.external; const chatBodies = kit.chatBodies;

const visible = (page: Page, sel: string) => page.evaluate((s: string) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; }, sel);
const rect = (page: Page, sel: string) => page.evaluate((s: string) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, rt: r.right }; }, sel);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const path_ = (page: Page) => page.evaluate(() => location.pathname + location.search);
const token = (page: Page) => page.evaluate((k: string) => localStorage.getItem(k), TOKEN_KEY);
async function login(page: Page, email: string, password: string) { await page.fill('#loginEmail', email); await page.fill('#loginPassword', password); await page.click('button[type=submit]'); }
const waitText = (page: Page, sel: string, re: RegExp, ms = 10000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const phase1Before = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'frontend', 'index.html'))).digest('hex');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms', description: 'Core data structures.' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const names = ['Arrays', 'Linked List', 'Stack'];
  const topics: any[] = []; const mats: any[] = [];
  for (const n of names) {
    const t = await prisma.topic.create({ data: { courseId: dsa.id, name: n } }); topics.push(t);
    mats.push(await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: t.id, title: `${n} article`, type: 'ARTICLE', url: `https://example.edu/${encodeURIComponent(n)}`, difficulty: 'EASY', sortOrder: 1, description: `Notes about ${n}.` } as any }));
    mats.push(await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: t.id, title: `${n} Bangla video`, type: 'VIDEO', url: `https://www.youtube.com/watch?v=abc${n.length}`, difficulty: 'EASY', language: 'BN', provider: 'YouTube', sortOrder: 2 } as any }));
    mats.push(await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: t.id, title: `${n} English video`, type: 'VIDEO', url: `https://www.youtube.com/watch?v=def${n.length}`, difficulty: 'EASY', language: 'EN', provider: 'YouTube', sortOrder: 3 } as any }));
  }
  const oopTopic = await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  await prisma.learningMaterial.create({ data: { courseId: oop.id, topicId: oopTopic.id, title: 'Inheritance notes', type: 'ARTICLE', url: 'https://example.edu/inh', difficulty: 'EASY', sortOrder: 1 } as any });
  const email = 'react.student@example.test';
  const stu = await prisma.user.create({ data: { name: 'Nadia Rahman', studentId: '0112310001', email, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: topics[0].id, masteryPercentage: 90, status: 'Mastered' } });   // has taken a diagnostic, so signing in opens the dashboard (not first-time setup)
  await prisma.topicExamResult.create({ data: { userId: stu.id, topicId: topics[0].id, passed: true, bestPercentage: 90, attemptsUsed: 1, passedAt: new Date() } });   // Arrays completed
  const devEmail = 'react.dev@example.test';
  const dev = await prisma.user.create({ data: { name: 'Dev Person', studentId: 'DEV-1', email: devEmail, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.userRole.create({ data: { userId: dev.id, role: 'DEVELOPER' } });

  const browser = await launchBrowser();
  try {
    // ============================================================ AUTH
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await p.waitForSelector('#loginEmail');
    check(/^LearnSight/.test(await p.title()) && /AI Adaptive Learning Path System for Students/.test(await p.title()), 'BRAND: the browser title is LearnSight - An AI Adaptive Learning Path System for Students');
    const loginText = await p.evaluate(() => (document.body.textContent || '').replace(/\s+/g, ' '));
    check(/LearnSight/.test(loginText) && /An AI Adaptive Learning Path System for Students/.test(loginText) && /Student Portal Login/.test(loginText) && /UNITED INTERNATIONAL UNIVERSITY/.test(loginText) && /Department of Computer Science & Engineering/.test(loginText), 'BRAND: the login page shows LearnSight, its AI description, "Student Portal Login" and the university identity');
    check(!(await visible(p, '#aiAssistantPanel')) && !(await p.$('button[aria-controls=aiAssistantPanel]')), 'AUTH: no AI Assistant on the login page');
    await login(p, email, 'wrong-password-123');
    const err = await p.waitForSelector('[role=alert]', { timeout: 8000 }).then((e) => e.textContent()).catch(() => '');
    check(/Invalid email or password/i.test(err || '') && !(await token(p)), 'LOGIN: a wrong password shows the backend message and stores no token', String(err));
    await p.fill('#loginPassword', PASSWORD); await p.click('button[type=submit]');
    check(await waitText(p, '#dashGreeting', /Nadia/), 'LOGIN: the right password reaches the dashboard with the personalised greeting');
    check(!!(await token(p)) && (await path_(p)) === '/', 'LOGIN: the token is stored under the same key as the classic app');
    await p.reload({ waitUntil: 'domcontentloaded' });
    check(await waitText(p, '#dashGreeting', /Nadia/), 'SESSION: a refresh keeps the user signed in');
    await p.goto('http://app.test/materials?course=dsa', { waitUntil: 'domcontentloaded' });
    check(await waitText(p, '#currentCourseName', /DSA/), 'SESSION: a direct link to a protected page works when signed in');
    await p.click('button:has-text("Logout")');
    await p.waitForSelector('#loginEmail');
    check(!(await token(p)) && (await path_(p)).startsWith('/login'), 'LOGOUT: clears the token and returns to the login page');
    await p.goto('http://app.test/materials', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#loginEmail');
    check((await path_(p)).startsWith('/login'), 'GUARD: a protected page without a session redirects to login');
    // sign up (same policy as the classic app: university e-mail + student id)
    await p.click('[role=tab]:has-text("Sign Up")');
    await p.fill('#signupName', 'New Student'); await p.fill('#signupStudentId', '0112399999'); await p.fill('#loginEmail', 'new.student@bscse.uiu.ac.bd'); await p.fill('#loginPassword', PASSWORD); await p.fill('#signupConfirmPassword', PASSWORD);
    await p.click('button[type=submit]');
    const signedUp = await waitText(p, '#currentCourseName', /DSA/, 12000);   // sign up returns the student to the page they had asked for (/materials)
    const created = await prisma.user.findUnique({ where: { email: 'new.student@bscse.uiu.ac.bd' } });
    const signupAlert = await p.$eval('[role=alert]', (e: any) => e.textContent).catch(() => '(no alert)');
    check(signedUp && !!created && created.studentId === '0112399999', 'SIGN UP: a new student is created through the existing /auth/register and returns to the page they asked for', `alert=${signupAlert} path=${await path_(p)} created=${!!created}`);
    await A.ctx.close();

    // ============================================================ DEVELOPER ROLE
    const D = await openApp(browser, { width: 1280, height: 900 });
    await D.page.waitForSelector('#loginEmail'); await login(D.page, devEmail, PASSWORD);
    await D.page.waitForSelector('[data-testid=dev-console]');
    check(!(await D.page.$('button[aria-controls=aiAssistantPanel]')) && (await D.page.evaluate(() => location.pathname)) === '/dev' && !(await D.page.$('nav[aria-label=Main]')), 'ROLE: a Developer account opens the Developer console (migrated in Batch 6), with no student screens or assistant');
    await D.ctx.close();

    // ============================================================ per viewport: dashboard, materials, assistant
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await page.waitForSelector('#loginEmail'); await login(page, email, PASSWORD);
      await waitText(page, '#dashGreeting', /Nadia/);
      const shot = async (name: string) => { if (process.env.LS_SHOTS) await page.screenshot({ path: path.join(process.env.LS_SHOTS, `react-${vp.n}-${name}.png`) }); };
      await shot('dashboard');
      // ---- dashboard
      const intro = await page.evaluate(() => (document.getElementById('dashIntro')!.textContent || '').replace(/\s+/g, ' '));
      check(/Nadia Rahman/.test(intro) && /0112310001/.test(intro) && /react\.student@example\.test/.test(intro) && /Fall Semester 2026/i.test(intro) && /overview of your learning journey/.test(intro) && /UNITED INTERNATIONAL UNIVERSITY/.test(intro) && /Department of Computer Science & Engineering/.test(intro) && /LearnSight/.test(intro), `${vp.n} DASHBOARD: one introduction card with the real account, semester, journey text and both identities`, intro.slice(0, 160));
      check(await waitText(page, '#dashCourseGrid', /1 \/ 3 Topics/), `${vp.n} DASHBOARD: Topics Completed comes from real passes (DSA 1 / 3; a course not started is not listed under My Courses)`);
      check(await waitText(page, 'body', /Topics Completed[\s\S]*1 \/ 4 Topics/), `${vp.n} DASHBOARD: the Learning Summary shows the overall Topics Completed (1 / 4)`);
      if (vp.n === 'desktop') {
        // with MOTION on (the default for real users): the React Bits count-up runs and ends on exactly the same values, with no page error
        const M = await openApp(browser, vp, '/', { motion: true });
        await M.page.waitForSelector('#loginEmail'); await login(M.page, email, PASSWORD); await waitText(M.page, '#dashGreeting', /Nadia/);
        const summaryNow = async () => M.page.evaluate(() => (document.body.textContent || '').replace(/\s+/g, ' '));
        await M.page.waitForFunction(() => /Topics Completed/.test(document.body.textContent || ''), null, { timeout: 10000 });
        await sleep(2500);
        const finalText = await summaryNow();
        check(/Topics Completed\s*1 \/ 4 Topics/.test(finalText) && kit.pageErrors.length === 0, 'MOTION: with animations on, the count-up settles on the real values (1 / 4 Topics) and raises no page error', finalText.match(/Learning Summary.{0,160}/)?.[0] || '');
        check(await M.page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches === false), 'MOTION: this check really ran with motion allowed');
        {
          // ---- AI Assistant open / close animation (motion ON)
          const FAB = 'button[aria-controls=aiAssistantPanel]';
          const panelState = () => M.page.evaluate(() => { const p = document.getElementById('aiAssistantPanel'); if (!p) return null; const cs = getComputedStyle(p); return { state: p.dataset.state, opacity: Number(cs.opacity), transform: cs.transform, count: document.querySelectorAll('#aiAssistantPanel').length }; });
          check(await M.page.evaluate((s) => { const b = document.querySelector(s)!; const a = getComputedStyle(b, '::before'); return a.content !== 'none' && a.animationName === 'ls-ai-breathe'; }, FAB), 'ASSISTANT MOTION: the launcher has the breathing brand glow while closed');
          // count every animation START on the panel: the open animation must run exactly once (a restart would look like a stutter)
          await M.page.evaluate(() => { (window as any).__aiStarts = 0; new (window as any).MutationObserver(() => { const p = document.getElementById('aiAssistantPanel'); if (p && !(p as any).__hooked) { (p as any).__hooked = true; p.addEventListener('animationstart', (e: any) => { if (e.target === p) (window as any).__aiStarts++; }); } }).observe(document.body, { childList: true, subtree: true }); });
          await M.page.click(FAB);
          await sleep(60);
          const early = await panelState();
          check(!!early && early.state === 'open' && early.opacity < 1, 'ASSISTANT MOTION: the panel fades in (not an instant appearance)', JSON.stringify(early));
          // wait for the browser to report the panel's own animations finished (deterministic; a fixed delay was flaky on a busy page)
          await M.page.evaluate(async () => { const p = document.getElementById('aiAssistantPanel'); if (p) await Promise.all(p.getAnimations().map((x: any) => x.finished)); });
          const settled = await panelState();
          check((await M.page.evaluate(() => (window as any).__aiStarts)) === 1, 'ASSISTANT MOTION: the open animation runs exactly once (no restart while its content loads)', String(await M.page.evaluate(() => (window as any).__aiStarts)));
          const geo = await M.page.evaluate((s) => { const p = document.getElementById('aiAssistantPanel')!.getBoundingClientRect(); const b = document.querySelector(s)!.getBoundingClientRect(); return { pr: p.right, br: b.right, pb: p.bottom, bt: b.top }; }, FAB);
          check(!!settled && settled.opacity === 1 && (settled.transform === 'none' || /matrix\(1, 0, 0, 1, 0, 0\)/.test(settled.transform)) && Math.abs(geo.pr - geo.br) < 2 && geo.pb <= geo.bt, 'ASSISTANT MOTION: it settles fully opaque and unscaled, anchored right above the launcher', JSON.stringify({ settled, geo }));
          check(await M.page.evaluate((s) => getComputedStyle(document.querySelector(s)!, '::before').animationName === 'none', FAB), 'ASSISTANT MOTION: the glow stops breathing while the panel is open (no needless continuous animation)');
          await M.page.click('button[aria-label="Close the AI Assistant"]');
          await sleep(40);
          const closing = await panelState();
          check(!!closing && closing.state === 'closed', 'ASSISTANT MOTION: on close the panel stays while its exit animation runs (not removed abruptly)', JSON.stringify(closing));
          await sleep(500);
          check((await panelState()) === null, 'ASSISTANT MOTION: after the exit animation the panel is removed');
          // reopen in the middle of the exit animation: it must come back and stay
          await M.page.click(FAB); await sleep(500); await M.page.click(FAB); await sleep(40); await M.page.click(FAB);
          await sleep(700);
          const back = await panelState();
          check(!!back && back.state === 'open' && back.opacity === 1 && back.count === 1, 'ASSISTANT MOTION: reopening during the exit animation brings it straight back (one panel, no flicker)', JSON.stringify(back));
          // rapid toggling ends in a consistent state
          for (let i = 0; i < 6; i++) { await M.page.click(FAB); await sleep(30); }
          await sleep(700);
          const after = await panelState();
          check(!!after && after.state === 'open' && after.count === 1 && (await M.page.getAttribute(FAB, 'aria-expanded')) === 'true', 'ASSISTANT MOTION: six quick toggles end open, consistent, with a single panel', JSON.stringify(after));
          check(kit.pageErrors.length === 0, 'ASSISTANT MOTION: no page error during repeated open / close');
        }
        await M.ctx.close();
      }
      const hrefs = await page.evaluate(() => Array.from(document.querySelectorAll('#dashIntro a')).map((a: any) => a.getAttribute('href')));
      check(hrefs.includes('/progress') && hrefs.includes('/profile'), `${vp.n} DASHBOARD: View Full Progress / Profile open the migrated Progress and Profile screens (Batch 2)`, JSON.stringify(hrefs));
      check((await overflowX(page)) <= 1, `${vp.n} DASHBOARD: no horizontal page scroll`);
      const cons = await page.evaluate(CONTRAST_JS) as { bad: string[]; skipped: number };
      check(cons.bad.length === 0, `${vp.n} CONTRAST: dashboard text meets WCAG AA (skipped gradient areas: ${cons.skipped})`, cons.bad.slice(0, 5).join(' | '));
      // ---- assistant: closed by default, overlay
      check(!(await visible(page, '#aiAssistantPanel')) && (await visible(page, 'button[aria-controls=aiAssistantPanel]')), `${vp.n} ASSISTANT: the floating button is shown and the panel starts closed`);
      if (vp.n === 'desktop') await page.click('nav[aria-label=Main] >> #navMaterials'); else { await page.click('button[aria-controls=mobileNav]'); await page.click('#mobileNav >> text=Materials'); }
      await waitText(page, '#currentCourseName', /DSA/);
      await page.waitForFunction(() => document.querySelectorAll('[id^=mat-topic-]').length === 3, null, { timeout: 10000 });

      // ---- materials + Current Topic
      const container = await page.evaluate(() => { const m = document.querySelector('main'); const cs = getComputedStyle(m); return { w: m.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }; }); const before = await rect(page, '#materialsPanel');
      check(before.w >= container.w * 0.95, `${vp.n} MATERIALS: the learning content uses the full width (nothing reserved on the right)`);
      await page.click('button[aria-controls=aiAssistantPanel]');
      check(await visible(page, '#aiAssistantPanel'), `${vp.n} ASSISTANT: the button opens the panel`);
      const pr = await rect(page, '#aiAssistantPanel'); const fr = await rect(page, 'button[aria-controls=aiAssistantPanel]');
      check(pr.x >= 0 && pr.rt <= vp.width + 0.5 && pr.y >= 0 && pr.b <= vp.height + 0.5 && pr.b <= fr.y + 1, `${vp.n} ASSISTANT: the panel fits inside the screen and sits above its button`, JSON.stringify({ pr, fr }));
      const afterOpen = await rect(page, '#materialsPanel');
      check(Math.abs(afterOpen.x - before.x) < 1 && Math.abs(afterOpen.w - before.w) < 1 && Math.abs(afterOpen.y - before.y) < 1, `${vp.n} ASSISTANT: opening it does not resize or shift the learning content`);
      await shot('materials-assistant');
      const inputBox = await rect(page, '#aiCustomInput'); const closeBox = await rect(page, 'button[aria-label="Close the AI Assistant"]');
      check(inputBox.b <= pr.b + 0.5 && closeBox.y >= pr.y - 0.5, `${vp.n} ASSISTANT: the close button and the question box are both visible when it opens`, JSON.stringify({ pr, inputBox, closeBox }));
      check((await overflowX(page)) <= 1, `${vp.n} MATERIALS: no horizontal page scroll with the assistant open`);
      await page.keyboard.press('Escape');
      check(!(await visible(page, '#aiAssistantPanel')), `${vp.n} ASSISTANT: Escape closes it`);
      await shot('materials');
      await page.click('button[aria-controls=aiAssistantPanel]'); await page.click('button[aria-label="Close the AI Assistant"]');
      check(!(await visible(page, '#aiAssistantPanel')), `${vp.n} ASSISTANT: the close button closes it`);

      await page.click('#currentTopicSearch');
      const opts = await page.evaluate(() => Array.from(document.querySelectorAll('[role=option]')).map((o: any) => (o.textContent || '').trim()));
      check(JSON.stringify([...opts].sort()) === JSON.stringify([...names].sort()), `${vp.n} TOPIC: the selector lists exactly the course's real topics`, JSON.stringify(opts));
      await page.fill('#currentTopicSearch', 'stac');
      check((await page.$$('[role=option]')).length === 1, `${vp.n} TOPIC: searching narrows the list`);
      await page.fill('#currentTopicSearch', 'zzz'); check(await visible(page, '#currentTopicEmpty'), `${vp.n} TOPIC: no match says so`);
      await page.fill('#currentTopicSearch', 'linked'); await page.keyboard.press('Enter');
      await waitText(page, '#currentTopicName', /Linked List/);
      const st = await page.evaluate((id: string) => ({ url: location.search, current: document.getElementById('mat-topic-' + id)!.getAttribute('aria-current'), screenPath: location.pathname }), topics[1].id);
      check(st.current === 'true' && st.url.includes('topic=' + topics[1].id) && st.url.includes('course=dsa') && st.screenPath === '/materials', `${vp.n} TOPIC: choosing a topic (keyboard) updates the indicator, highlights its card and records it in the address; no assessment opens`, JSON.stringify(st));
      check((await overflowX(page)) <= 1, `${vp.n} TOPIC: no horizontal scroll after selecting`);
      if (vp.n === 'desktop') {
        await page.reload({ waitUntil: 'domcontentloaded' });
        check(await waitText(page, '#currentTopicName', /Linked List/), 'TOPIC: a refresh keeps the course and the chosen topic');
        await page.goto(`http://app.test/materials?course=dsa&topic=${topics[2].id}`, { waitUntil: 'domcontentloaded' });
        check(await waitText(page, '#currentTopicName', /Stack/), 'TOPIC: a direct link to a topic works');
        await page.goto('http://app.test/materials?course=dsa&topic=does-not-exist', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[role=alert]');
        check(/not available/i.test(await page.textContent('[role=alert]') || ''), 'TOPIC: an unavailable topic shows a clear message');
        await page.click('[role=tab]:has-text("OOP Content")');
        await waitText(page, '#currentCourseName', /OOP/);
        await page.click('#currentTopicSearch');
        check(JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('[role=option]')).map((o: any) => (o.textContent || '').trim()))) === JSON.stringify(['Inheritance']), 'TOPIC: switching course shows only that course\'s topics');
        await page.keyboard.press('Escape');
        await page.click('[role=tab]:has-text("DSA Content")'); await waitText(page, '#currentCourseName', /DSA/);
        await page.waitForFunction(() => document.querySelectorAll('[id^=mat-topic-]').length === 3);

        // completion + activity logging + language filter (real database)
        const art = mats[0];
        await page.check(`input[aria-label='Mark "${art.title}" as completed']`);
        await sleep(500);
        check(!!(await prisma.materialCompletion.findFirst({ where: { userId: stu.id, materialId: art.id } })), 'MATERIALS: ticking a material saves the completion');
        await page.uncheck(`input[aria-label='Mark "${art.title}" as completed']`); await sleep(500);
        check(!(await prisma.materialCompletion.findFirst({ where: { userId: stu.id, materialId: art.id } })), 'MATERIALS: unticking removes it');
        await page.evaluate(() => { document.querySelectorAll('a[target=_blank]').forEach((a: any) => a.addEventListener('click', (e: any) => e.preventDefault())); });
        await page.click(`a:has-text("${art.title}")`); await sleep(600);
        const act = await prisma.learningActivity.findFirst({ where: { userId: stu.id, materialId: art.id, activityType: 'MATERIAL_VIEW' } });
        check(!!act, 'STUDYGUARD: opening an external resource is logged as a MATERIAL_VIEW activity');
        await page.click('button[aria-pressed]:has-text("Bangla")');
        const titles = await page.evaluate(() => Array.from(document.querySelectorAll('li a')).map((a: any) => (a.textContent || '').replace(/\(opens in a new tab\)/, '').trim()));
        check(titles.some((t: string) => /Bangla video/.test(t)) && !titles.some((t: string) => /English video/.test(t)) && titles.some((t: string) => /article/.test(t)), 'MATERIALS: the Bangla filter shows Bangla videos, hides English ones and keeps non-video resources');
        await page.click('button[aria-pressed]:has-text("All")');

        // assistant contract
        await page.click('button[aria-controls=aiAssistantPanel]');
        await page.click('button:has-text("Why use Linked List instead of Array?")');
        check(await page.waitForSelector('text=Mock tutor reply 1', { timeout: 8000 }).then(() => true).catch(() => false), 'ASSISTANT: a quick prompt gets a reply');
        const b1 = chatBodies[0];
        check(b1.courseId === dsa.id && b1.topic === 'Linked Lists' && b1.message === 'Why use Linked List instead of Array?' && Array.isArray(b1.learningPath) && typeof b1.mastery === 'number', 'ASSISTANT: the request keeps the classic contract (courseId, topic, mastery, learningPath, message)', JSON.stringify(b1));
        await page.click('button:has-text("Continue ↓")');
        check(await page.waitForSelector('text=Mock continuation.', { timeout: 8000 }).then(() => true).catch(() => false) && chatBodies[1].continueInteractionId === 'i1' && !('message' in chatBodies[1]), 'ASSISTANT: Continue sends continueInteractionId and appends the rest');
        await page.fill('#aiCustomInput', 'What is a stack?'); await page.click('#aiAssistantPanel button[type=submit]');
        await page.waitForSelector('text=Mock tutor reply 3');
        check(chatBodies[2].message === 'What is a stack?' && chatBodies[2].courseId === dsa.id, 'ASSISTANT: a typed question is sent for the current course');
        await page.click('button:has-text("Step-by-Step")'); await page.waitForSelector('text=Mock tutor reply 4');
        check(chatBodies[3].style === 'step_by_step' && /^Explain /.test(chatBodies[3].message), 'ASSISTANT: "Explain at my level" sends the style');
        kit.chatMode = 'fail'; await page.fill('#aiCustomInput', 'will fail'); await page.click('#aiAssistantPanel button[type=submit]');
        check(await page.waitForSelector("text=Sorry, I couldn't reach the AI assistant: The AI tutor is unavailable.", { timeout: 8000 }).then(() => true).catch(() => false), 'ASSISTANT: an unavailable tutor shows a readable error');
        kit.chatMode = 'ok';
        const aiInstants = await prisma.learningActivity.count({ where: { userId: stu.id, activityType: 'AI_INTERACTION' } });
        check(aiInstants >= 1, 'STUDYGUARD: AI questions are logged as AI_INTERACTION activity');
        await page.keyboard.press('Escape');
      }
      const cons2 = await page.evaluate(CONTRAST_JS) as { bad: string[]; skipped: number };
      check(cons2.bad.length === 0, `${vp.n} CONTRAST: materials page text meets WCAG AA (skipped gradient areas: ${cons2.skipped})`, cons2.bad.slice(0, 5).join(' | '));
      await ctx.close();
    }
    const logged = (await prisma.learningActivity.findMany({ where: { userId: stu.id } })).length;
    check(logged >= 2, 'STUDYGUARD: activity rows exist for the student');
    check(pageErrors.length === 0, 'no uncaught JavaScript errors', pageErrors.slice(0, 3).join(' | '));
    check(external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK: the app contacted nothing but the (blocked) web-font host', external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
    const phase1After = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'frontend', 'index.html'))).digest('hex');
    check(phase1Before === phase1After, 'PHASE 1: the classic frontend/index.html is unchanged by this run');
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Phase 2: auth, dashboard, materials, Current Topic, floating assistant; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
