/**
 * LEARNSIGHT UI restyle, real Chromium + the CURRENT frontend/index.html + the real Express app + `minova_test` (no AI provider is called):
 *  - branding (title, header, login) and the merged dashboard introduction (greeting + profile from real data, both buttons work);
 *  - the floating AI Assistant: closed by default, opens/closes (button, close button, Escape), overlays without moving the learning content,
 *    fits desktop / tablet / mobile, and is never offered on the login screen or during an assessment;
 *  - the Current Topic selector: the course's real topics only, search, selection updates the indicator, the address and the highlighted
 *    material card, and survives a browser refresh; it never opens an assessment.
 * Run: npx tsx tests/v2/learnsightUiBrowser.minovaTest.ts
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

declare const window: any; declare const document: any; declare const location: any; declare const getComputedStyle: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HTML = fs.readFileSync(path.join(__dirname, '../../../frontend/index.html'), 'utf8');
const PASSWORD = 'LearnSight-Check-2026!';
let realBase = '';
const pageErrors: string[] = [];
const external: string[] = [];

async function openApp(browser: Browser, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await ctx.route('http://app.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: HTML }));
  await ctx.route(/^https?:\/\/(?!app\.test|api\.test)/, (route) => { external.push(route.request().url()); return route.request().resourceType() === 'document' ? route.abort() : route.abort(); });
  await ctx.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (/\/ai\//.test(u.pathname)) return route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'AI disabled in this test' }) });
    const r = await fetch(realBase + u.pathname + u.search, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() ?? undefined });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await page.goto('http://app.test/index.html', { waitUntil: 'domcontentloaded' });
  return { ctx, page };
}
const active = (page: Page) => page.evaluate(() => document.querySelector('.screen-view.active')?.id || '');
const waitActive = (page: Page, re: RegExp, ms = 10000) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.screen-view.active')?.id || ''), re.source, { timeout: ms }).then(() => true).catch(() => false);
const visible = (page: Page, sel: string) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; }, sel);
const rect = (page: Page, sel: string) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, rt: r.right }; }, sel);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const other = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const names = ['Arrays', 'Linked List', 'Stack'];
  const topics = [];
  for (const n of names) {
    const t = await prisma.topic.create({ data: { courseId: course.id, name: n } }); topics.push(t);
    for (let i = 0; i < 4; i++) await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: t.id, title: `${n} resource ${i}`, type: 'ARTICLE', url: `https://example.edu/${encodeURIComponent(n)}-${i}`, difficulty: 'EASY', sortOrder: i } as any });
  }
  const oopTopic = await prisma.topic.create({ data: { courseId: other.id, name: 'Inheritance' } });
  await prisma.learningMaterial.create({ data: { courseId: other.id, topicId: oopTopic.id, title: 'Inheritance notes', type: 'ARTICLE', url: 'https://example.edu/inh', difficulty: 'EASY', sortOrder: 1 } as any });
  const email = 'learnsight.student@example.test';
  await prisma.user.create({ data: { name: 'Nadia Rahman', studentId: '0112310001', email, passwordHash: await hashPassword(PASSWORD) } });

  const browser = await chromium.launch();
  try {
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      // ---- branding + login
      check(await waitActive(page, /^s01$/), `${vp.n}: the login screen is shown first`);
      if (vp.n === 'desktop') {
        check(/^LearnSight/.test(await page.title()) && /AI Adaptive Learning Path System for Students/.test(await page.title()), 'BRAND: the browser title is "LearnSight - An AI Adaptive Learning Path System for Students"', await page.title());
        const login = await page.evaluate(() => (document.getElementById('s01').textContent || '').replace(/\s+/g, ' '));
        check(/LearnSight/.test(login) && /An AI Adaptive Learning Path System for Students/.test(login) && /Student Portal Login/.test(login) && /UNITED INTERNATIONAL UNIVERSITY/.test(login) && /Department of Computer Science & Engineering/.test(login), 'BRAND: the login page shows LearnSight, its AI description, the existing "Student Portal Login" and the university identity');
        const header = await page.evaluate(() => (document.querySelector('header').textContent || '').replace(/\s+/g, ' '));
        check(/LearnSight/.test(header) && /AI ADAPTIVE LEARNING/.test(header) && /United International University/.test(header), 'BRAND: the header shows LearnSight with its AI identity and the university');
      }
      if (process.env.LS_SHOTS) await page.screenshot({ path: path.join(process.env.LS_SHOTS, `${vp.n}-login.png`) });
      check(!(await visible(page, '#aiAssistantFab')) && !(await visible(page, '#aiAssistantPanel')), `${vp.n}: no AI Assistant on the login screen`);
      await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD);
      await page.evaluate(() => (document.getElementById('authSubmitBtn') as any).click());
      await waitActive(page, /^(s02|s15)$/);
      if ((await active(page)) !== 's02') { await page.evaluate(() => (window as any).switchScreen('s02')); await waitActive(page, /^s02$/); }

      // ---- dashboard introduction
      await page.waitForFunction(() => /Nadia Rahman/.test(document.getElementById('ovProfileName').textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      const intro = await page.evaluate(() => { const s = document.getElementById('dashIntro'); return { has: !!s, text: (s?.textContent || '').replace(/\s+/g, ' '), ids: ['dashGreeting', 'ovProfileInitials', 'ovProfileName', 'ovProfileStudentId', 'ovProfileEmail'].every((id) => s?.contains(document.getElementById(id))) }; });
      check(intro.has && intro.ids && /Nadia Rahman/.test(intro.text) && /0112310001/.test(intro.text) && new RegExp(email.replace('.', '\\.')).test(intro.text), `${vp.n} DASHBOARD: greeting and profile are one introduction card, filled from the real account`, intro.text.slice(0, 200));
      check(/Fall Semester 2026/i.test(intro.text) && /overview of your learning journey/.test(intro.text) && /UNITED INTERNATIONAL UNIVERSITY/.test(intro.text) && /Department of Computer Science & Engineering/.test(intro.text) && /LearnSight/.test(intro.text), `${vp.n} DASHBOARD: semester, journey text, LearnSight identity and the university identity are all kept`);
      check(await page.evaluate(() => { const g = document.getElementById('dashGreeting').textContent || ''; return /^(Good (morning|afternoon|evening)|Welcome back)/.test(g.trim()); }), `${vp.n} DASHBOARD: the dynamic greeting is still filled`);
      check((await overflowX(page)) <= 1, `${vp.n} DASHBOARD: no horizontal page scroll`);
      await page.click('#dashIntro button:has-text("View Full Progress")'); check(await waitActive(page, /^s13$/), `${vp.n} DASHBOARD: View Full Progress opens the progress page`);
      await page.evaluate(() => (window as any).switchScreen('s02')); await waitActive(page, /^s02$/);
      await page.click('#dashIntro button:has-text("View Full Profile")'); check(await waitActive(page, /^s14$/), `${vp.n} DASHBOARD: View Full Profile opens the profile page`);
      await page.evaluate(() => (window as any).switchScreen('s02')); await waitActive(page, /^s02$/);

      if (process.env.LS_SHOTS) await page.screenshot({ path: path.join(process.env.LS_SHOTS, `${vp.n}-dashboard.png`) });
      // ---- shared button classes keep WCAG AA contrast (the .btn-primary class is used on onboarding, Continue Learning and Start Diagnostic)
      // (a plain-JS string: the TypeScript runner would otherwise inject helper functions that do not exist inside the page)
      const probe = (await page.evaluate(`(function () {
        function chan(v) { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
        function lum(c) { var m = (c.match(/[\\d.]+/g) || []).map(Number); return 0.2126 * chan(m[0]) + 0.7152 * chan(m[1]) + 0.0722 * chan(m[2]); }
        var out = {};
        ['btn-primary', 'btn-secondary'].forEach(function (cls) {
          var b = document.createElement('button'); b.className = cls; b.textContent = 'x'; document.body.appendChild(b);
          var cs = getComputedStyle(b); var a = lum(cs.color), c = lum(cs.backgroundColor);
          out[cls] = (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05); b.remove();
        });
        return out;
      })()`)) as Record<string, number>;
      check(probe['btn-primary'] >= 4.5 && probe['btn-secondary'] >= 4.5, `${vp.n} CONTRAST: .btn-primary and .btn-secondary text reach 4.5:1 (${probe['btn-primary'].toFixed(2)} / ${probe['btn-secondary'].toFixed(2)})`);
      // ---- floating AI Assistant
      await sleep(150);
      check((await visible(page, '#aiAssistantFab')) && !(await visible(page, '#aiAssistantPanel')), `${vp.n} ASSISTANT: the floating button is shown on the dashboard and the panel starts closed`);
      await page.click('#aiAssistantFab');
      check((await visible(page, '#aiAssistantPanel')) && (await page.getAttribute('#aiAssistantFab', 'aria-expanded')) === 'true', `${vp.n} ASSISTANT: the button opens the panel (aria-expanded true)`);
      const pr = await rect(page, '#aiAssistantPanel'); const fr = await rect(page, '#aiAssistantFab');
      check(pr.x >= 0 && pr.rt <= vp.width + 0.5 && pr.y >= 0 && pr.b <= vp.height + 0.5, `${vp.n} ASSISTANT: the panel fits inside the screen`, JSON.stringify(pr));
      check(pr.b <= fr.y + 1, `${vp.n} ASSISTANT: the panel sits above its button (the button stays usable to close it)`, JSON.stringify({ pr, fr }));
      check(await page.evaluate(() => ['aiChatLog', 'aiCustomInput', 'aiSendBtn', 'aiContextSummary', 'aiPromptsContainer'].every((id) => document.getElementById('aiAssistantPanel').contains(document.getElementById(id)))), `${vp.n} ASSISTANT: the existing chat log, input, Ask button, context summary and quick prompts are inside the floating panel (same assistant, not a second one)`);
      const inputBox = await rect(page, '#aiCustomInput'); const titleBox = await rect(page, '#aiAssistantClose');
      check(inputBox.b <= pr.b + 0.5 && inputBox.y >= pr.y && titleBox.y >= pr.y - 0.5 && titleBox.b <= pr.b, `${vp.n} ASSISTANT: on opening, both the close button and the question box are visible inside the panel`, JSON.stringify({ pr, inputBox, titleBox }));
      check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'aiCustomInput'), `${vp.n} ASSISTANT: focus moves to the question box when it opens`);
      await page.keyboard.press('Escape');
      check(!(await visible(page, '#aiAssistantPanel')) && (await page.getAttribute('#aiAssistantFab', 'aria-expanded')) === 'false', `${vp.n} ASSISTANT: Escape closes it`);
      await page.click('#aiAssistantFab'); await page.click('#aiAssistantClose');
      check(!(await visible(page, '#aiAssistantPanel')), `${vp.n} ASSISTANT: the close button closes it`);

      // ---- learning materials: full width, assistant overlays without moving anything
      await page.evaluate(() => { (window as any).switchContentTab('dsa'); (window as any).switchScreen('s09'); });
      await waitActive(page, /^s09$/);
      await page.waitForFunction(() => document.querySelectorAll('.mat-topic-card').length === 3, null, { timeout: 10000 }).catch(() => undefined);
      // measure only once the panel has finished loading and laying out (the same box twice, 400 ms apart): measuring while the materials are still
      // rendering compared a growing page with itself and failed intermittently (observed 2026-11-13); the assertion itself is unchanged
      let before = await rect(page, '#materialsPanel');
      for (let i = 0; i < 25; i++) { await sleep(400); const again = await rect(page, '#materialsPanel'); const same = Math.abs(again.y - before.y) < 0.5 && Math.abs(again.h - before.h) < 0.5 && Math.abs(again.w - before.w) < 0.5; before = again; if (same) break; }
      const container = await rect(page, '#s09 > div');
      check(before.w >= container.w * 0.95, `${vp.n} MATERIALS: the learning content uses the full width (nothing reserved on the right)`, JSON.stringify({ before, container }));
      await page.click('#aiAssistantFab');
      const after = await rect(page, '#materialsPanel');
      check(Math.abs(after.x - before.x) < 1 && Math.abs(after.w - before.w) < 1 && Math.abs(after.y - before.y) < 1, `${vp.n} MATERIALS: opening the assistant does not resize or shift the learning content`, JSON.stringify({ before, after }));
      check((await overflowX(page)) <= 1, `${vp.n} MATERIALS: no horizontal page scroll with the assistant open`);
      if (process.env.LS_SHOTS) await page.screenshot({ path: path.join(process.env.LS_SHOTS, `${vp.n}-materials-assistant.png`) });
      await page.click('#aiAssistantClose');

      // ---- Current Topic selector
      const opts = await page.evaluate(() => Array.from(document.querySelectorAll('#currentTopicSelect option')).map((o: any) => o.textContent).filter((t: string) => !/^Choose|^No /.test(t)));
      check(JSON.stringify([...opts].sort()) === JSON.stringify([...names].sort()), `${vp.n} TOPIC: the selector lists exactly the selected course's real topics (no other course's topic)`, JSON.stringify(opts));
      check(/DSA/.test(await page.textContent('#currentCourseName') || ''), `${vp.n} TOPIC: the current course is shown`);
      await page.selectOption('#currentTopicSelect', { label: 'Linked List' });
      await sleep(400);
      const st = await page.evaluate((id) => ({ name: document.getElementById('currentTopicName').textContent, url: location.search, hl: document.getElementById('mat-topic-' + id)?.classList.contains('mat-topic-current'), screen: document.querySelector('.screen-view.active').id, label: document.getElementById('explainTopicLabel').textContent }), topics[1].id);
      check(st.name === 'Linked List' && st.hl === true && st.url.includes('topic=' + topics[1].id) && st.url.includes('course=dsa') && st.screen === 's09', `${vp.n} TOPIC: choosing a topic updates the indicator, highlights its materials and records it in the address (still the materials page, no assessment opened)`, JSON.stringify(st));
      check(st.label === 'Linked List', `${vp.n} TOPIC: the AI Assistant's topic context follows the chosen topic`);
      await page.fill('#currentTopicSearch', 'stac');
      const filtered = await page.evaluate(() => Array.from(document.querySelectorAll('#currentTopicSelect option')).map((o: any) => o.textContent));
      check(filtered.length === 2 && filtered[1] === 'Stack', `${vp.n} TOPIC: searching narrows the list`, JSON.stringify(filtered));
      await page.fill('#currentTopicSearch', 'zzz-no-topic');
      check(await visible(page, '#currentTopicEmpty'), `${vp.n} TOPIC: a search with no match says so`);
      await page.fill('#currentTopicSearch', '');
      if (process.env.LS_SHOTS) await page.screenshot({ path: path.join(process.env.LS_SHOTS, `${vp.n}-topic-selected.png`) });
      if (vp.n === 'desktop') {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitActive(page, /^s09$/);
        const kept = await page.waitForFunction(() => document.getElementById('currentTopicName').textContent === 'Linked List', null, { timeout: 10000 }).then(() => true).catch(() => false);
        check(kept, 'TOPIC: a browser refresh keeps the course, the materials page and the chosen topic', await page.textContent('#currentTopicName') || '');
      }

      // ---- never during an assessment
      await page.click('#aiAssistantFab').catch(() => undefined);
      await page.evaluate(() => (window as any).switchScreen('screen_assess'));
      await sleep(150);
      check(!(await visible(page, '#aiAssistantFab')) && !(await visible(page, '#aiAssistantPanel')), `${vp.n} ASSISTANT: hidden (and closed) during an assessment`);
      await page.evaluate(() => (window as any).switchScreen('s19')); await sleep(100);
      check(!(await visible(page, '#aiAssistantFab')), `${vp.n} ASSISTANT: not offered on the Assessments / Final Test page`);
      await ctx.close();
    }
    check(pageErrors.length === 0, 'no uncaught JavaScript errors', pageErrors.slice(0, 3).join(' | '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight UI: branding, dashboard, floating assistant, current topic; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
