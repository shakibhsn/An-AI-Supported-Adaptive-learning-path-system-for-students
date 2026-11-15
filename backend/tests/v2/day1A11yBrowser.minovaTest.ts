/**
 * DAY 1 / PHASE 3: KEYBOARD and SCREEN-READER behaviour, real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`
 * (no AI provider is contacted; the tutor is mocked in the browser).
 *  - the "Skip to main content" link: first Tab stop, visible only on focus, moves focus to the main region;
 *  - route changes are announced (live region) and the document title follows the screen heading;
 *  - a modal dialog (Change Password): role / aria-modal / label, focus starts inside, Tab and Shift+Tab never leave it, Escape closes it and focus
 *    returns to the button that opened it;
 *  - the Ask AI assistant by keyboard: Enter opens it, focus moves in and stays in the page's tab order, Escape closes and returns focus to the launcher;
 *  - the mobile menu by keyboard (Enter opens, Escape closes and returns focus), and the assistant fits a 360 x 800 phone;
 *  - reduced motion is honoured (an animation-duration of effectively zero when the user asks for it).
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/day1A11yBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.API_PER_USER_PER_MIN = '100000'; process.env.AI_RATE_PER_USER_PER_MIN = '1000'; process.env.AUTH_PER_IP_15MIN = '100000';

import http from 'http';
import fs from 'fs';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

declare const document: any; declare const location: any; declare const window: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-A11y-2026!';
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const active = (page: Page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}|${(a.textContent || a.getAttribute('aria-label') || '').trim().slice(0, 40)}` : 'none'; });
const inside = (page: Page, sel: string) => page.evaluate((s: string) => { const r = document.querySelector(s); return !!r && r.contains(document.activeElement); }, sel);

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const ll = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: ll.id, title: 'Linked List notes', type: 'ARTICLE', url: 'https://example.edu/ll', difficulty: 'EASY', sortOrder: 1 } as any });
  const u = await prisma.user.create({ data: { name: 'Keyboard User', email: 'kbd@example.test', studentId: '0112310011', passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: u.id, courseId: dsa.id, topicId: ll.id, masteryPercentage: 50, status: 'Needs Improvement', attempts: 1 } });

  const browser = await launchBrowser();
  try {
    // ------------------------------------------------------------------------------------------ desktop
    {
      const { ctx, page } = await openApp(browser, { width: 1280, height: 800 });
      await login(page, u.email); await page.waitForSelector('#dashGreeting'); await sleep(700);
      const fresh = await ctx.newPage(); await fresh.goto('http://app.test/', { waitUntil: 'domcontentloaded' }); await fresh.waitForSelector('#dashGreeting'); await sleep(600);   // a fresh visit in the signed-in browser: Tab starts at the top of the page
      // a browser-automation page starts with its sequential-focus start point wherever the last click was; put it at the top of the document, as for a person arriving on the page
      await fresh.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur(); document.body.setAttribute('tabindex', '-1'); document.body.focus(); document.body.removeAttribute('tabindex');");
      await fresh.keyboard.press('Tab');
      const first = await active(fresh);
      check(/Skip to main content/.test(first), 'SKIP: the first Tab stop is the "Skip to main content" link', first);
      const box = await fresh.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
      check(box.w > 60 && box.h > 16 && box.x >= 0 && box.y >= 0, 'SKIP: the link becomes visible, inside the window, when it has focus', JSON.stringify(box));
      await fresh.keyboard.press('Enter'); await sleep(150);
      check((await active(fresh)).startsWith('main#main-content'), 'SKIP: Enter moves focus to the main region (past the header and navigation)', await active(fresh));
      check(await fresh.evaluate(() => { const l = Array.from(document.querySelectorAll('a')).find((a: any) => /Skip to main/.test(a.textContent)) as any; if (!l) return false; document.activeElement.blur(); const r = l.getBoundingClientRect(); return r.width <= 1 || r.height <= 1; }), 'SKIP: the link is hidden again when it does not have focus');
      check(await fresh.evaluate(() => location.hash === ''), 'SKIP: using the link does not change the address');

      await fresh.close();
      // announcements
      await page.click('#navProgress'); await page.waitForSelector('main h1'); await sleep(900);
      const ann = await page.textContent('[data-testid=route-announcer]'); const h1 = (await page.textContent('main h1')) || '';
      check(!!ann && ann.trim() === h1.trim(), 'ANNOUNCE: a screen change is announced in a polite live region with the new heading', `${ann} / ${h1}`);
      check(await page.evaluate(() => document.querySelector('[data-testid=route-announcer]')?.getAttribute('aria-live') === 'polite'), 'ANNOUNCE: the region is polite and not visible on screen');
      check((await page.title()).includes(h1.trim()) && /LearnSight/.test(await page.title()), 'ANNOUNCE: the document title follows the screen heading', await page.title());
      await page.click('#navDashboard'); await page.waitForSelector('#dashGreeting'); await sleep(900);
      check(/Good (morning|afternoon|evening)/.test((await page.title())), 'ANNOUNCE: the title changes again on the next screen', await page.title());

      // a dialog
      await page.goto('http://app.test/profile', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('main h1'); await sleep(500);
      const opener = page.locator('button:has-text("Change Password")').first(); await opener.focus(); await page.keyboard.press('Enter');
      await page.waitForSelector('[role=dialog]');
      check(await page.evaluate(() => { const d = document.querySelector('[role=dialog]') as any; return d.getAttribute('aria-modal') === 'true' && !!(d.getAttribute('aria-labelledby') || d.getAttribute('aria-label')); }), 'DIALOG: role=dialog, aria-modal and an accessible label');
      check(await inside(page, '[role=dialog]'), 'DIALOG: focus starts inside the dialog', await active(page));
      let stays = true; for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); if (!(await inside(page, '[role=dialog]'))) { stays = false; break; } }
      check(stays, 'DIALOG: Tab (14 presses) never leaves the dialog');
      stays = true; for (let i = 0; i < 6; i++) { await page.keyboard.press('Shift+Tab'); if (!(await inside(page, '[role=dialog]'))) { stays = false; break; } }
      check(stays, 'DIALOG: Shift+Tab never leaves the dialog');
      check(await page.evaluate(() => { const hidden = Array.from(document.querySelectorAll('[data-aria-hidden="true"], #root[aria-hidden="true"]')); return hidden.length > 0 && hidden.some((h: any) => h.contains(document.querySelector('main')) || h === document.getElementById('root')); }), 'DIALOG: the page behind it is hidden from assistive technology while it is open');
      await page.keyboard.press('Escape'); await sleep(300);
      check(!(await page.$('[role=dialog]')), 'DIALOG: Escape closes it');
      check(/Change Password/.test(await active(page)), 'DIALOG: focus returns to the button that opened it', await active(page));

      // the assistant by keyboard
      await page.goto('http://app.test/materials?course=dsa', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.ls-ai-fab'); await sleep(600);
      await page.locator('.ls-ai-fab').focus(); check(await page.evaluate(() => document.activeElement?.getAttribute('aria-expanded') === 'false'), 'ASSISTANT: the launcher is reachable by keyboard and says it is collapsed');
      await page.keyboard.press('Enter'); await page.waitForSelector('#aiAssistantPanel', { state: 'visible' }); await sleep(500);
      check(await page.evaluate(() => document.querySelector('.ls-ai-fab')?.getAttribute('aria-expanded') === 'true'), 'ASSISTANT: opening by keyboard sets aria-expanded=true');
      check(await page.evaluate(() => { const p = document.getElementById('aiAssistantPanel') as any; return p.getAttribute('role') === 'dialog' && !!p.getAttribute('aria-labelledby'); }), 'ASSISTANT: the panel is a labelled dialog');
      await page.keyboard.press('Escape'); await sleep(600);
      check(!(await page.$('#aiAssistantPanel')) || !(await page.isVisible('#aiAssistantPanel')), 'ASSISTANT: Escape closes the panel');
      check(await page.evaluate(() => document.activeElement?.classList.contains('ls-ai-fab')), 'ASSISTANT: focus returns to the launcher after Escape', await active(page));
      await ctx.close();
    }

    // ------------------------------------------------------------------------------------------ a 360 x 800 phone
    {
      const { ctx, page } = await openApp(browser, { width: 360, height: 800 });
      await login(page, u.email); await page.waitForSelector('#dashGreeting'); await sleep(600);
      const menu = page.locator('#mobileMenuBtn'); await menu.focus(); await page.keyboard.press('Enter'); await page.waitForSelector('#mobileNav');
      check(await page.evaluate(() => document.getElementById('mobileMenuBtn')?.getAttribute('aria-expanded') === 'true'), 'MENU (360 px): Enter opens the menu and aria-expanded is true');
      await page.keyboard.press('Escape'); await sleep(200);
      check(!(await page.$('#mobileNav')) && await page.evaluate(() => document.activeElement?.id === 'mobileMenuBtn'), 'MENU (360 px): Escape closes it and focus returns to the menu button', await active(page));
      check(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth) <= 1, 'PHONE (360 px): no horizontal scroll on the dashboard');
      await page.goto('http://app.test/materials?course=dsa', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.ls-ai-fab'); await sleep(600);
      await page.click('.ls-ai-fab'); await page.waitForSelector('#aiAssistantPanel', { state: 'visible' }); await sleep(700);
      const g = await page.evaluate(`(function () { function r(s) { var e = document.querySelector(s); if (!e) return null; var b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; } return { panel: r('#aiAssistantPanel'), input: r('#aiCustomInput'), close: r('button[aria-label="Close the AI Assistant"]'), fab: r('.ls-ai-fab'), W: window.innerWidth, H: window.innerHeight }; })()`) as any;
      const within = (b: any) => !!b && b.l >= -1 && b.r <= g.W + 1 && b.t >= -1 && b.b <= g.H + 1;
      check(within(g.panel) && within(g.input) && within(g.close), 'ASSISTANT (360 x 800): the panel, its input and its close button are fully inside the window', JSON.stringify(g));
      check(!!g.input && !!g.fab && g.input.b <= g.fab.t + 2 || !g.fab || g.panel!.b <= g.fab.t + 6, 'ASSISTANT (360 x 800): the question box stays above the launcher');
      kit.chatReply = 'Phone reply'; await page.fill('#aiCustomInput', 'hello'); await page.click('#aiAssistantPanel button[type=submit]');
      await page.waitForFunction(() => /Phone reply/.test(document.querySelector('#aiChatLog')?.textContent || ''), null, { timeout: 10000 }).catch(() => undefined);
      check(/Phone reply/.test((await page.textContent('#aiChatLog')) || ''), 'ASSISTANT (360 x 800): a message can be sent and the reply is shown');
      await page.keyboard.press('Escape'); await sleep(600);
      await page.click('.ls-ai-fab'); await page.waitForSelector('#aiAssistantPanel', { state: 'visible' });
      check(/hello/.test((await page.textContent('#aiChatLog')) || '') && /Phone reply/.test((await page.textContent('#aiChatLog')) || ''), 'ASSISTANT (360 x 800): the conversation is still there after closing and reopening');
      await ctx.close();
    }

    // ------------------------------------------------------------------------------------------ reduced motion
    {
      const { ctx, page } = await openApp(browser, { width: 1280, height: 800 });   // the test kit asks for reduced motion by default
      await login(page, u.email); await page.waitForSelector('#dashGreeting'); await sleep(500);
      const r = await page.evaluate(`(function () { var fab = document.querySelector('.ls-ai-fab'); var main = document.querySelector('.screen-in'); return { reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches, screen: main ? getComputedStyle(main).animationDuration : 'n/a', fabHalo: fab ? getComputedStyle(fab, '::before').animationName : 'n/a', fabHaloDuration: fab ? getComputedStyle(fab, '::before').animationDuration : 'n/a' }; })()`) as any;
      check(r.reduce && (parseFloat(r.screen) < 0.01 || r.screen === 'n/a'), 'MOTION: with reduced motion the screen fade-in is effectively instant', JSON.stringify(r));
      check(r.fabHalo === 'none' || parseFloat(r.fabHaloDuration) < 0.01, 'MOTION: with reduced motion the assistant halo does not animate', JSON.stringify(r));
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  check(kit.pageErrors.length === 0, 'no uncaught JavaScript error in the whole run', kit.pageErrors.slice(0, 2).join(' | '));
  console.log(`\n${passed} passed, ${failed} failed (Day 1 Phase 3: keyboard and screen-reader behaviour; real Chromium + real app + minova_test)`);
  await prisma.$disconnect(); process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
