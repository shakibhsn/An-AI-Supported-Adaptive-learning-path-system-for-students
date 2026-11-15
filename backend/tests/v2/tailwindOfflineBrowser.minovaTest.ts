/**
 * LOCAL TAILWIND BUILD, verified OFFLINE: real Chromium + the CURRENT frontend/index.html + the real Express app + `minova_test`, with EVERY request that
 * leaves the app (CDN, fonts, YouTube ...) aborted, as on a campus network that blocks the internet.
 *  - static: no Tailwind CDN script, no runtime config script, one embedded build block in the right place of <head>, and it is up to date;
 *  - offline: the page boots and is styled with no external access; Tailwind utilities, the custom 400px `xs` screen and the md/sm breakpoints work;
 *  - cascade: the page's own classes and Tailwind utilities keep the same precedence as with the old CDN runtime (the utility wins a tie);
 *  - layouts: desktop 1280, tablet 820, mobile 390 - login and every main screen fit the width, the topic page and the course page render;
 *  - nothing requested Tailwind from anywhere.
 * OPTIONAL one-off BEFORE/AFTER pixel comparison (needs the old page and the old CDN script, both served from local files, still no internet):
 *   TW_BEFORE_HTML=<old index.html> TW_CDN_JS=<old tailwindcss.min.js> npx tsx tests/v2/tailwindOfflineBrowser.minovaTest.ts
 * No AI provider is called. Run: npx tsx tests/v2/tailwindOfflineBrowser.minovaTest.ts
 */
import '../integration/testEnv';
// the same student signs in many times here (3 viewports, and an old and a new page): the per-student AI limiter (5 per minute in tests) would answer the Adaptive
// Learning card with "Too many AI requests" for whichever page loads it later, which changes the CONTENT being compared. Read at module load, so set before the app loads.
process.env.AI_RATE_PER_USER_PER_MIN = '1000';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

declare const window: any; declare const document: any; declare const getComputedStyle: any; declare const courseIdCache: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FRONTEND = path.join(__dirname, '../../../frontend');
const HTML = fs.readFileSync(path.join(FRONTEND, 'index.html'), 'utf8');
const BEFORE_HTML = process.env.TW_BEFORE_HTML ? fs.readFileSync(process.env.TW_BEFORE_HTML, 'utf8') : null;
const CDN_JS = process.env.TW_CDN_JS ? fs.readFileSync(process.env.TW_CDN_JS, 'utf8') : null;
const CDN_URL = 'https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js';
const PASSWORD = 'Offline-Check-2026!';
let realBase = '';
const pageErrors: string[] = [];
const external: string[] = [];          // every request that tried to leave the app (all aborted)

async function openApp(browser: Browser, viewport: { width: number; height: number }, html = HTML, cdn: string | null = null) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await ctx.route('http://app.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await ctx.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  // OFFLINE: everything else is aborted and recorded (the old CDN script is served from a local file only in the optional before/after mode)
  await ctx.route(/^https?:\/\/(?!app\.test|api\.test)/, (route) => {
    const url = route.request().url();
    if (cdn && url === CDN_URL) return route.fulfill({ status: 200, contentType: 'application/javascript', body: cdn });
    external.push(url); return route.abort();
  });
  for (let a = 1; ; a++) { try { await page.goto('http://app.test/index.html', { waitUntil: 'domcontentloaded' }); break; } catch (e) { if (a >= 3) throw e; } }
  return { ctx, page };
}
const waitActive = (page: Page, re: RegExp, ms = 10000) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.screen-view.active')?.id || ''), re.source, { timeout: ms }).then(() => true).catch(() => false);
const isVisible = (page: Page, sel: string) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string, password: string) {
  await page.fill('#loginEmail', email); await page.fill('#loginPassword', password);
  await page.evaluate(() => (document.getElementById('authSubmitBtn') as any).click());
}
/** Waits until the old CDN runtime has finished generating CSS (only needed in the optional before/after mode). */
async function settleCdn(page: Page) {
  let last = -1, same = 0;
  for (let i = 0; i < 40 && same < 3; i++) { await sleep(300); const n = await page.evaluate(() => { const s = Array.from(document.head.querySelectorAll('style')).pop() as any; return s ? s.textContent.length : 0; }); same = n === last ? same + 1 : 0; last = n; }
}
/** Applies classes to a fresh element and reads the computed style: the cheapest way to see which CSS is really live. */
const probe = (page: Page, classes: string, props: string[]) => page.evaluate(([c, ps]) => {
  const d = document.createElement('div'); d.className = c as string; d.textContent = 'x'; document.body.appendChild(d);
  const cs = getComputedStyle(d); const o: Record<string, string> = {}; for (const p of ps as string[]) o[p] = cs.getPropertyValue(p); d.remove(); return o;
}, [classes, props] as [string, string[]]);

const SIZES = [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1180 }, { n: 'mobile', width: 390, height: 844 }];
const SCREENS = ['s02', 's20', 's13', 's14', 's16'];

async function main() {
  // ================================================= STATIC
  check(!/<script[^>]+src=["']https?:/i.test(HTML), 'STATIC: the page has no external <script src> tag');
  check(!/gstatic\.com\/antigravity|cdn\.tailwindcss\.com|tailwind\.config\s*=/.test(HTML), 'STATIC: no Tailwind CDN URL and no runtime `tailwind.config` script remain');
  const blockStart = HTML.indexOf('<style id="tailwind-build">'), headEnd = HTML.indexOf('</head>');
  const customStyle = HTML.indexOf('<style>');
  check(blockStart > 0 && (HTML.match(/<style id="tailwind-build">/g) || []).length === 1, 'STATIC: exactly one embedded Tailwind build block');
  check(customStyle > 0 && blockStart > customStyle && blockStart < headEnd, 'STATIC: the embedded block comes AFTER the page\'s own <style> and inside <head> (the position the CDN runtime used, so the cascade is unchanged)');
  check(/tailwind-build:start/.test(HTML) && /tailwind-build:end/.test(HTML) && /tailwindcss v3\.4\.17/.test(HTML), 'STATIC: the block carries its markers and the pinned Tailwind version (3.4.17)');
  // the probes below only mean something if their classes are really compiled (Tailwind builds only the classes the page uses)
  const embedded = HTML.slice(HTML.indexOf('tailwind-build:start'), HTML.indexOf('tailwind-build:end'));
  const probeClasses = ['.xs\\:inline-block', '.sm\\:block', '.md\\:flex', '.bg-brand-600', '.bg-emerald-600', '.rounded-xl', '.p-4', '.text-xl', '.hidden'];
  check(probeClasses.every((c) => embedded.includes(c + ' {')), 'STATIC: every class the probes below rely on is present in the embedded CSS', probeClasses.filter((c) => !embedded.includes(c + ' {')).join(' '));
  // Classes ASSEMBLED AT RUNTIME from a variable (a template such as `bg-${x}-500`) cannot be found by a build step, which only reads literal text. The CDN
  // runtime never had this limit. Every such class must be listed in the safelist of tailwind.config.js, so: (1) the page may only contain the known
  // fragment expressions, and (2) every value those expressions can take (read from the page's own data) must be compiled.
  // (comment lines are ignored: a `bg-${x}` mentioned in a // comment is documentation, not a class the page builds)
  const pageText = (HTML.slice(0, blockStart) + HTML.slice(HTML.indexOf('</style>', blockStart) + '</style>'.length)).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  const UTIL = /^(?:[a-z0-9]+:)*-?(?:bg|text|border|ring|from|to|via|shadow|fill|stroke|divide|outline|decoration|placeholder|accent|caret|w|h|size|p[xytblr]?|m[xytblr]?|gap|rounded|opacity|z|space|grid|col|row|top|left|right|bottom|inset|translate|rotate|scale|min|max|flex|basis|order|leading|tracking|font)-/;
  const fragments = [...pageText.matchAll(/([A-Za-z0-9:.\/\[\]-]*-)\$\{([^}]+)\}([A-Za-z0-9-]*)/g)].filter((m) => UTIL.test(m[1]));
  const fragExprs = [...new Set(fragments.map((m) => m[2].trim()))];
  check(fragExprs.length > 0 && fragExprs.every((e) => e === 'theme.accent' || e === 'c'), 'STATIC: the only runtime-assembled class fragments are the known ones (theme.accent, c); any new one must be added to the safelist or written out in full', fragExprs.join(', '));
  const themeBlock = pageText.slice(pageText.indexOf('const COURSE_THEME = {'), pageText.indexOf('};', pageText.indexOf('const COURSE_THEME = {')));
  const accents = [...new Set([...themeBlock.matchAll(/accent:\s*'([a-z]+)'/g)].map((m) => m[1]))];
  const diffColors = [...new Set([...(pageText.match(/const colors = \{ EASY: '[a-z]+', MEDIUM: '[a-z]+', HARD: '[a-z]+' \}/) || [''])[0].matchAll(/: '([a-z]+)'/g)].map((m) => m[1]))];
  check(accents.length >= 6 && diffColors.length === 3, 'STATIC: the page data was read (course accents and difficulty colours)', `${accents} | ${diffColors}`);
  const wanted = [...accents.flatMap((a) => [`.text-${a}-600 {`, `.text-${a}-700 {`, `.border-l-${a}-500 {`]), ...diffColors.flatMap((c) => [`.bg-${c}-600 {`, `.hover\\:bg-${c}-700:hover`])];
  const absent = wanted.filter((w) => !embedded.includes(w));
  check(absent.length === 0, `STATIC: every runtime-assembled class value is compiled (${wanted.length} checked: course accents ${accents.join('/')}, difficulty colours ${diffColors.join('/')})`, absent.join(' '));
  const fresh = spawnSync(process.execPath, [path.join(FRONTEND, 'scripts', 'build-css.cjs'), '--check'], { cwd: FRONTEND, encoding: 'utf8', timeout: 120000 });
  check(fresh.status === 0, 'STATIC: the embedded CSS is up to date with the classes in index.html (npm run check:css)', (fresh.stdout + fresh.stderr).slice(0, 200));
  check(JSON.parse(fs.readFileSync(path.join(FRONTEND, 'package.json'), 'utf8')).devDependencies.tailwindcss === '3.4.17', 'STATIC: Tailwind is pinned to an exact version in frontend/package.json');

  // ================================================= SETUP
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const course = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const arrays = await prisma.topic.create({ data: { courseId: course.id, name: 'Arrays' } });
  for (let i = 0; i < 3; i++) await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: arrays.id, title: `Arrays resource ${i}`, type: 'ARTICLE', url: `https://example.edu/arrays-${i}`, difficulty: 'EASY', sortOrder: i } as any });
  const email = 'offline.student@example.test';
  await prisma.user.create({ data: { name: 'Offline Student', studentId: 'OF-0001', email, passwordHash: await hashPassword(PASSWORD) } });

  const browser = await chromium.launch();
  const shots = new Map<string, Buffer>();      // only filled in the optional before/after mode
  const computed: Record<string, any> = {};
  try {
    for (const v of SIZES) {
      const L = await openApp(browser, { width: v.width, height: v.height }); const q = L.page;
      check(await waitActive(q, /^s01$/), `OFFLINE ${v.n} ${v.width}px: the login screen boots with every external request blocked`);
      const css = await q.evaluate(() => { const b = document.body; const cs = getComputedStyle(b); const btn = document.getElementById('authSubmitBtn') as any; return { display: cs.display, dir: cs.flexDirection, minH: cs.minHeight, btnBg: btn ? getComputedStyle(btn).backgroundColor : '', btnRadius: btn ? getComputedStyle(btn).borderTopLeftRadius : '', vh: window.innerHeight }; });
      check(css.display === 'flex' && css.dir === 'column' && css.minH === `${css.vh}px`, `OFFLINE ${v.n}: Tailwind utilities on <body> (flex, flex-col, min-h-screen) are applied`, JSON.stringify(css));
      const o1 = await overflowX(q);
      check(o1 <= 1 && await isVisible(q, '#loginEmail') && await isVisible(q, '#authSubmitBtn'), `LAYOUT ${v.n} ${v.width}px: login form fully visible, no horizontal scroll`, `overflow=${o1}`);

      // breakpoints, including the custom `xs` (400px) screen from tailwind.config.js
      // (the probe element is a child of the flex <body>, so an inline-block is blockified to "block"; "none" means the breakpoint is not active)
      const xs = (await probe(q, 'hidden xs:inline-block', ['display'])).display, sm = (await probe(q, 'hidden sm:block', ['display'])).display, md = (await probe(q, 'hidden md:flex', ['display'])).display;
      check(xs === (v.width >= 400 ? 'block' : 'none'), `BREAKPOINT ${v.n} ${v.width}px: the custom xs (400px) screen ${v.width >= 400 ? 'applies' : 'does not apply'}`, xs);
      check(sm === (v.width >= 640 ? 'block' : 'none'), `BREAKPOINT ${v.n} ${v.width}px: sm (640px) ${v.width >= 640 ? 'applies' : 'does not apply'}`, sm);
      check(md === (v.width >= 768 ? 'flex' : 'none'), `BREAKPOINT ${v.n} ${v.width}px: md (768px) ${v.width >= 768 ? 'applies' : 'does not apply'}`, md);
      // design tokens from the moved config + the default scale
      const tok = await probe(q, 'p-4 bg-brand-600 rounded-xl text-xl', ['padding-top', 'background-color', 'border-top-left-radius', 'font-size']);
      check(tok['padding-top'] === '16px' && tok['background-color'] === 'rgb(196, 74, 0)' && tok['border-top-left-radius'] === '12px' && tok['font-size'] === '20px', `TOKENS ${v.n}: the brand colour from tailwind.config.js and the default spacing, radius and type scale resolve`, JSON.stringify(tok));
      // cascade: a page-level class (.btn-primary) vs a utility on the SAME element. With the old CDN the utility, injected last, won the tie.
      const casc = (await probe(q, 'btn-primary bg-emerald-600', ['background-color']))['background-color'];
      check(casc === 'rgb(5, 150, 105)', `CASCADE ${v.n}: a utility (bg-emerald-600) still beats the page's .btn-primary on the same element, as with the CDN`, casc);
      computed[`${v.n}:probe`] = { xs, sm, tok, casc, css };

      await login(q, email, PASSWORD); await waitActive(q, /^(s02|s15)$/);
      const bad: string[] = [];
      for (const s of SCREENS) {
        await q.evaluate((id) => (window as any).switchScreen(id), s); await waitActive(q, new RegExp('^' + s + '$')); await sleep(700);
        const o = await overflowX(q); if (o > 1) bad.push(`${s}:+${o}px`);
        if (BEFORE_HTML) shots.set(`${v.n}-${s}`, await q.screenshot({ fullPage: true }));
      }
      check(bad.length === 0, `LAYOUT ${v.n} ${v.width}px: overview, My Courses, Progress, Profile and Course Selection have no horizontal page scroll (offline)`, bad.join(' '));
      await q.evaluate(([cid, tid]) => { courseIdCache['dsa'] = cid; (window as any).openAssessmentHub('dsa', tid, 'Arrays'); }, [course.id, arrays.id]);
      const hubOk = await q.waitForFunction(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length === 3 && /Final Test/.test(document.getElementById('examCard')?.textContent || ''), null, { timeout: 10000 }).then(() => true).catch(() => false);
      await sleep(500);
      const hubInside = await q.evaluate(() => Array.from(document.querySelectorAll('#assessHubLevels [data-start-difficulty]')).concat([document.getElementById('examCard')]).every((e: any) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.right <= window.innerWidth + 1; }));
      check(hubOk && hubInside && (await overflowX(q)) <= 1, `LAYOUT ${v.n} ${v.width}px: the topic page shows Easy / Medium / Hard and the Final Test card inside the screen width (offline)`);
      if (BEFORE_HTML) shots.set(`${v.n}-hub`, await q.screenshot({ fullPage: true }));
      await q.evaluate(() => { (window as any).switchScreen('s03'); (window as any).switchOverviewTab('dsa'); });
      const cardOk = await q.waitForFunction(() => !!document.getElementById('adaptiveCard'), null, { timeout: 10000 }).then(() => true).catch(() => false);
      await sleep(600);
      check(cardOk && (await overflowX(q)) <= 1, `LAYOUT ${v.n} ${v.width}px: the Course page and its Adaptive Learning card render inside the width (offline)`);
      if (BEFORE_HTML) shots.set(`${v.n}-course`, await q.screenshot({ fullPage: true }));
      await q.evaluate((cid) => { (window as any).currentChatCourse = 'dsa'; (window as any).switchScreen('s09'); }, course.id);
      await waitActive(q, /^s09$/); await sleep(700);
      check((await overflowX(q)) <= 1 && await isVisible(q, '.screen-view.active'), `LAYOUT ${v.n} ${v.width}px: the Learning materials screen renders inside the width (offline)`);
      if (BEFORE_HTML) shots.set(`${v.n}-materials`, await q.screenshot({ fullPage: true }));
      await L.ctx.close();
    }
    check(external.length > 0 && external.every((u) => /fonts\.(googleapis|gstatic)\.com|youtube\.com|ytimg\.com|example\.edu|covers\.openlibrary\.org/.test(u)), 'EXTERNAL: the only requests that tried to leave the app were Google Fonts, YouTube, Open Library covers and the sample material links (none is Tailwind)', [...new Set(external.map((u) => new URL(u).host))].join(', '));
    check(!external.some((u) => /tailwind|antigravity|cdn\./i.test(u)), 'EXTERNAL: nothing requested Tailwind (or any CDN) from anywhere');
    check(pageErrors.length === 0, 'ERRORS: no uncaught page error while fully offline', pageErrors.slice(0, 3).join(' | '));
    console.log('external hosts attempted (all blocked):', [...new Set(external.map((u) => new URL(u).host))].join(', '));

    // ================================================= OPTIONAL: BEFORE / AFTER pixel comparison against the OLD page (CDN runtime from a local file)
    if (BEFORE_HTML && CDN_JS) {
      console.log('--- before/after pixel comparison (old page + old CDN script served locally) ---');
      // reads a stylesheet through the CSSOM (selectors split, shorthands expanded), so formatting and minification cannot matter; 'last' = the CDN's sheet, 'embedded' = ours
      const WALK_FN = `((which) => {
        const splitTop = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(' || ch === '[') d++; if (ch === ')' || ch === ']') d--; if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
        const out = new Map();
        const walk = (rules, ctx) => { for (const r of rules) {
          if (r instanceof CSSStyleRule) { for (const sel of splitTop(r.selectorText)) { const k = ctx + ' | ' + sel; const m = out.get(k) || new Map(); for (let i = 0; i < r.style.length; i++) { const p = r.style[i]; m.set(p, r.style.getPropertyValue(p) + (r.style.getPropertyPriority(p) ? ' !important' : '')); } out.set(k, m); } }
          else if (r instanceof CSSMediaRule) walk(r.cssRules, ctx + '@media ' + r.media.mediaText + ' ');
          else if (r instanceof CSSSupportsRule) walk(r.cssRules, ctx + '@supports ' + r.conditionText + ' ');
          else { const m = new Map(); m.set('rule', r.cssText.replace(/\\s+/g, ' ')); out.set(ctx + ' | ' + (r.name ? '@' + r.constructor.name + ' ' + r.name : r.cssText.slice(0, 60)), m); }
        } };
        // the CDN's generated sheet is by far the largest <style> in the old page (a later injected style, such as the screenshot freeze, is tiny)
        const st = which === 'last' ? Array.from(document.head.querySelectorAll('style')).sort((a, b) => b.textContent.length - a.textContent.length)[0] : document.getElementById('tailwind-build');
        walk(st.sheet.cssRules, '');
        return JSON.stringify(Array.from(out).map(([k, m]) => [k, Array.from(m)]));
      })`;
      const cdnRules = new Map<string, Map<string, string>>(), embeddedRules = new Map<string, Map<string, string>>();
      const before = new Map<string, Buffer>(); const freeze = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
      const dp = await (await browser.newContext()).newPage();
      // NOTE: a STRING page function is evaluated as an expression and is not called with an argument, so the data is embedded in the call expression
      const DIFF_FN = `(async ([a, b]) => {
        const load = (u) => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = u; });
        const [x, y] = await Promise.all([load(a), load(b)]);
        if (x.width !== y.width || x.height !== y.height) return { sizeMismatch: [x.width, x.height, y.width, y.height] };
        const c = document.createElement('canvas'); c.width = x.width; c.height = x.height; const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(x, 0, 0); const A = g.getImageData(0, 0, c.width, c.height).data; g.clearRect(0, 0, c.width, c.height); g.drawImage(y, 0, 0); const B = g.getImageData(0, 0, c.width, c.height).data;
        let d = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
        for (let i = 0; i < A.length; i += 4) if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) { d++; const p = i / 4, px = p % c.width, py = Math.floor(p / c.width); if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
        return { pixels: A.length / 4, diff: d, ...(d ? { box: [x0, y0, x1, y1] } : {}) };
      })`;
      const diffOf = (a: Buffer, b: Buffer): Promise<any> => dp.evaluate(`(${DIFF_FN})(${JSON.stringify(['data:image/png;base64,' + a.toString('base64'), 'data:image/png;base64,' + b.toString('base64')])})`);
      for (const v of SIZES) {
        const O = await openApp(browser, { width: v.width, height: v.height }, BEFORE_HTML, CDN_JS); const q = O.page;
        await waitActive(q, /^s01$/); await settleCdn(q); await q.addStyleTag({ content: freeze });
        before.set(`${v.n}-login`, await q.screenshot({ fullPage: true }));
        await login(q, email, PASSWORD); await waitActive(q, /^(s02|s15)$/);
        for (const s of SCREENS) { await q.evaluate((id) => (window as any).switchScreen(id), s); await waitActive(q, new RegExp('^' + s + '$')); await sleep(700); await settleCdn(q); await q.addStyleTag({ content: freeze }); before.set(`${v.n}-${s}`, await q.screenshot({ fullPage: true })); }
        await q.evaluate(([cid, tid]) => { courseIdCache['dsa'] = cid; (window as any).openAssessmentHub('dsa', tid, 'Arrays'); }, [course.id, arrays.id]);
        await q.waitForFunction(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length === 3, null, { timeout: 10000 }).catch(() => undefined); await sleep(500); await settleCdn(q);
        before.set(`${v.n}-hub`, await q.screenshot({ fullPage: true }));
        await q.evaluate(() => { (window as any).switchScreen('s03'); (window as any).switchOverviewTab('dsa'); }); await sleep(900); await settleCdn(q);
        before.set(`${v.n}-course`, await q.screenshot({ fullPage: true }));
        await q.evaluate(() => { (window as any).currentChatCourse = 'dsa'; (window as any).switchScreen('s09'); }); await waitActive(q, /^s09$/); await sleep(700); await settleCdn(q);
        before.set(`${v.n}-materials`, await q.screenshot({ fullPage: true }));
        // RUNTIME PARITY: the rules the old CDN runtime generated for the classes it actually SAW in the live DOM while walking these screens
        for (const [k, m] of JSON.parse(await q.evaluate(`(${WALK_FN})('last')`)) as [string, [string, string][]][]) if (!cdnRules.has(k)) cdnRules.set(k, new Map(m));
        await O.ctx.close();
        // the NEW page, same walk, same freeze
        const N = await openApp(browser, { width: v.width, height: v.height }); const n = N.page;
        await waitActive(n, /^s01$/); await n.addStyleTag({ content: freeze }); shots.set(`${v.n}-login`, await n.screenshot({ fullPage: true }));
        await login(n, email, PASSWORD); await waitActive(n, /^(s02|s15)$/);
        for (const s of SCREENS) { await n.evaluate((id) => (window as any).switchScreen(id), s); await waitActive(n, new RegExp('^' + s + '$')); await sleep(700); await n.addStyleTag({ content: freeze }); shots.set(`${v.n}-${s}`, await n.screenshot({ fullPage: true })); }
        await n.evaluate(([cid, tid]) => { courseIdCache['dsa'] = cid; (window as any).openAssessmentHub('dsa', tid, 'Arrays'); }, [course.id, arrays.id]);
        await n.waitForFunction(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length === 3, null, { timeout: 10000 }).catch(() => undefined); await sleep(500);
        shots.set(`${v.n}-hub`, await n.screenshot({ fullPage: true }));
        await n.evaluate(() => { (window as any).switchScreen('s03'); (window as any).switchOverviewTab('dsa'); }); await sleep(900);
        shots.set(`${v.n}-course`, await n.screenshot({ fullPage: true }));
        await n.evaluate(() => { (window as any).currentChatCourse = 'dsa'; (window as any).switchScreen('s09'); }); await waitActive(n, /^s09$/); await sleep(700);
        shots.set(`${v.n}-materials`, await n.screenshot({ fullPage: true }));
        if (!embeddedRules.size) for (const [k, m] of JSON.parse(await n.evaluate(`(${WALK_FN})('embedded')`)) as [string, [string, string][]][]) embeddedRules.set(k, new Map(m));
        await N.ctx.close();
      }
      // every rule the CDN produced for a class it saw in the DOM must exist, with the same declarations, in the embedded CSS (vendor-prefixed list entries aside)
      const stripVendor = (v: string) => String(v).split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('-webkit-')).join(', ');
      const missingRules: string[] = [], differentRules: string[] = [];
      for (const [k, m] of cdnRules) {
        const e = embeddedRules.get(k); if (!e) { missingRules.push(k); continue; }
        for (const [p, val] of m) if (e.get(p) !== val && !(p === 'transition-property' && e.has(p) && stripVendor(val) === stripVendor(e.get(p) as string))) differentRules.push(`${k} ${p}`);
      }
      check(cdnRules.size > 300 && missingRules.length === 0 && differentRules.length === 0, `RUNTIME PARITY: all ${cdnRules.size} rules the old CDN generated for the classes it saw while walking these screens exist, unchanged, in the embedded CSS`, `missing: ${missingRules.slice(0, 8).join(' ; ')} | different: ${differentRules.slice(0, 5).join(' ; ')}`);
      let total = 0, differing = 0;
      for (const [k, b] of before) {
        const a = shots.get(k); if (!a) continue; const d = await diffOf(b, a); total++;
        const same = !d.sizeMismatch && d.diff === 0; if (!same) differing++;
        if (!same && process.env.TW_SHOT_DIR) { fs.mkdirSync(process.env.TW_SHOT_DIR, { recursive: true }); fs.writeFileSync(path.join(process.env.TW_SHOT_DIR, `${k}.before.png`), b); fs.writeFileSync(path.join(process.env.TW_SHOT_DIR, `${k}.after.png`), a); }
        check(same, `VISUAL ${k}: the page renders pixel for pixel like the old CDN version`, JSON.stringify(d));
      }
      console.log(`before/after screens compared: ${total}, differing: ${differing}`);
    }
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (local Tailwind build, offline)`);
  process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
