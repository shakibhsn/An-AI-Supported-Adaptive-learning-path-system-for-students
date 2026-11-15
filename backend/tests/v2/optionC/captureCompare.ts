/**
 * OPTION C - Classic vs React side-by-side capture (a review TOOL, not a pass/fail suite).
 *
 * Both frontends run against the SAME real Express app on the isolated `minova_test` database, seeded with the SAME staging data
 * (`staging/seedStaging.ts`, re-run before each frontend so both see identical data), the same accounts, viewport, colour scheme and the same mocked
 * AI answers (no provider is ever called; Open Library and YouTube are answered locally; every other outside host except Google Fonts is blocked,
 * and both pages load the same Inter font from it).
 *
 * For every screen it saves  <out>/<viewport>/<screen>.classic.png, .react.png and .side.png (the two side by side, Classic on the left), and writes
 * <out>/compare.json with the pixel difference and a few layout measurements per screen.
 *
 * Run (staging must be stopped; it shares minova_test):   cd backend && npx tsx tests/v2/optionC/captureCompare.ts [screenFilter] [viewportFilter]
 * Env: OC_OUT (output folder, default deliverables/phase2/optionC/compare), OC_ONLY=classic|react (capture one side only), OC_DARK=1 (dark mode).
 */
import '../../integration/testEnv';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import type { AddressInfo } from 'net';
import { chromium, type Browser, type Page } from 'playwright';

declare const window: any; declare const document: any; declare const getComputedStyle: any; declare const Image: any;

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const BACKEND = path.join(ROOT, 'backend');
const CLASSIC_HTML = path.join(ROOT, 'frontend', 'index.html');
const CLASSIC_ASSETS = path.join(ROOT, 'frontend', 'assets');
const DIST = path.join(ROOT, 'frontend-react', 'dist');
const OUT = path.resolve(process.env.OC_OUT || path.join(ROOT, 'deliverables', 'phase2', 'optionC', 'compare'));
const DARK = process.env.OC_DARK === '1';
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Side = 'classic' | 'react';
interface Ctx { page: Page; side: Side; ids: Ids }
interface Ids { dsaId: string; linkedListId: string }
interface Screen { name: string; who: 'ready' | 'new' | 'dev' | 'none'; classic: (c: Ctx) => Promise<void>; react: (c: Ctx) => Promise<void> }

// ---------------------------------------------------------------- navigation helpers
const cl = (js: string) => async ({ page }: Ctx) => { await page.evaluate(js); };
const go = (p: string) => async ({ page }: Ctx) => { await page.goto('http://ls.test' + p, { waitUntil: 'domcontentloaded' }); };
async function clickText(page: Page, re: RegExp) { const el = page.getByRole('button', { name: re }).or(page.getByRole('link', { name: re })).first(); await el.click({ timeout: 8000 }); }

/** The 21 classic screens (plus the open assistant), each with how to reach it in either frontend. */
const SCREENS: Screen[] = [
  { name: 's01-login', who: 'none', classic: async () => {}, react: go('/login') },
  { name: 's02-dashboard', who: 'ready', classic: cl("switchScreen('s02')"), react: go('/') },
  { name: 's03-course', who: 'ready', classic: cl("switchScreen('s03'); switchOverviewTab('dsa')"), react: go('/course') },
  { name: 's20-my-courses', who: 'ready', classic: cl("switchScreen('s20')"), react: go('/courses') },
  { name: 's07-weak-topics', who: 'ready', classic: cl("switchScreen('s07')"), react: go('/gaps') },
  { name: 'diag-quiz', who: 'ready', classic: cl("startDiag('dsa')"), react: go('/diagnostic/DSA?start=1') },
  { name: 's08-study-plan', who: 'ready', classic: cl("switchScreen('s08'); switchPlanTab('dsa')"), react: go('/study-plan') },
  { name: 's09-materials', who: 'ready', classic: cl("switchScreen('s09')"), react: go('/materials') },
  { name: 'practice', who: 'ready', classic: async (c) => { await c.page.evaluate(`startAdaptivePractice('dsa', ${JSON.stringify(c.ids.linkedListId)}, 'Linked List')`); }, react: async (c) => go('/practice/' + c.ids.linkedListId + '?course=dsa')(c) },
  { name: 's19-assessments', who: 'ready', classic: cl("switchScreen('s19'); switchAssessmentsTab('dsa')"), react: go('/assessments') },
  { name: 'topic-assessment', who: 'ready', classic: async (c) => { await c.page.evaluate(`switchScreen('screen_assess'); openAssessmentHub('dsa', ${JSON.stringify(c.ids.linkedListId)}, 'Linked List')`); }, react: async (c) => go('/assessments/' + c.ids.linkedListId + '?course=dsa')(c) },
  { name: 's11-follow-up', who: 'ready', classic: cl("startFollowup('dsa')"), react: go('/follow-up/DSA') },
  { name: 's13-progress', who: 'ready', classic: cl("switchScreen('s13')"), react: go('/progress') },
  { name: 's14-profile', who: 'ready', classic: cl("switchScreen('s14')"), react: go('/profile') },
  { name: 'ask-ai-open', who: 'ready', classic: async ({ page }) => { await page.evaluate("switchScreen('s09')"); await sleep(800); await page.evaluate('openAiAssistant()'); await sleep(500); }, react: async ({ page }) => { await page.goto('http://ls.test/materials', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.ls-ai-fab', { timeout: 15000 }); await sleep(800); await page.click('.ls-ai-fab'); await sleep(700); } },
  { name: 's15-welcome', who: 'new', classic: cl("switchScreen('s15')"), react: go('/welcome') },
  { name: 's16-choose-courses', who: 'new', classic: cl("switchScreen('s16')"), react: go('/onboarding/courses') },
  { name: 's17-onboarding-diagnostic', who: 'new', classic: cl("switchScreen('s17')"), react: go('/onboarding/diagnostic') },
  { name: 's18-ready', who: 'new', classic: cl("switchScreen('s18')"), react: go('/onboarding/ready') },
  { name: 'sDev-console', who: 'dev', classic: cl("switchScreen('sDev')"), react: go('/dev') },
];

const VIEWPORTS = process.env.OC_VIEWPORTS ? process.env.OC_VIEWPORTS.split(',').map((v) => { const [n, wh] = v.split(':'); const [w, h] = wh.split('x').map(Number); return { n, width: w, height: h }; }) : [{ n: 'desktop', width: 1440, height: 900 }, { n: 'mobile', width: 390, height: 844 }];   // OC_VIEWPORTS="name:WxH,..." overrides

// ---------------------------------------------------------------- mocked outside services (same answers for both)
const BOOKS = { books: [{ title: 'Introduction to Algorithms', authors: ['Thomas H. Cormen'], year: 2009, url: 'https://openlibrary.org/works/OL1W', coverUrl: null, source: 'openlibrary' }, { title: 'Data Structures and Algorithm Analysis', authors: ['Mark Allen Weiss'], year: 2011, url: 'https://openlibrary.org/works/OL2W', coverUrl: null, source: 'openlibrary' }] };
const YT_FAKE = `window.YT = { PlayerState: { PLAYING: 1, PAUSED: 2, ENDED: 0 }, Player: function (el, opts) { var f = document.createElement('iframe'); f.setAttribute('data-yt-fake','1'); f.setAttribute('width', String((opts && opts.width) || 640)); f.setAttribute('height', String((opts && opts.height) || 390)); f.style.background = '#111'; var t0 = typeof el === 'string' ? document.getElementById(el) : el; t0.parentNode.replaceChild(f, t0); this.destroy = function () { if (f.parentNode) f.parentNode.removeChild(f); }; } }; setTimeout(function () { if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady(); }, 0);`;
function aiMock(p: string, method: string, body: any): { status: number; body: unknown } | null {
  if (method !== 'POST') return null;
  if (p === '/api/ai/chat') return { status: 200, body: { reply: 'Mock tutor reply (no AI provider is called in this capture).', source: 'ai', canContinue: false, interactionId: 'i1' } };
  if (p === '/api/ai/advisor' || /\/ai\/advisor$/.test(p)) return { status: 200, body: { enabled: true, success: true, provider: 'groq', generatedAt: '2026-11-11T10:00:00.000Z', insights: { weakTopics: [{ topic: 'Queue', reasons: ['latest score 30%', 'below the 80% threshold'] }], suggestedNext: { action: 'revise', topic: 'Queue', reason: 'Your score is low.' }, dataSufficient: true, evidence: { assessmentsCompleted: 3, practiceAnswers: 5, studyMinutes: 12 } }, report: { summary: 'You are doing well on Linked List but Queue needs practice.', nextStep: { action: 'revise', topic: 'Queue', reason: 'Revise the basics first.' }, nextGoal: 'Reach 80% on Queue.', encouragement: 'Keep going!', recommendedMaterials: [] } } };
  if (p === '/api/ai/personalize') return { status: 200, body: { source: 'ai', data: { summary: 'Focus on Queue and Stack before moving on.', todaysPlan: [{ activity: 'Watch the Queue sample video', minutes: 25 }, { activity: 'Practise Stack questions', minutes: 20 }], topicGuidance: [{ topic: 'Queue', whyItMatters: 'Many algorithms use queues.', howToApproach: 'Trace enqueue and dequeue by hand.', recommendedMaterialTitles: [] }], encouragement: 'You can do this!' } } };
  if (p === '/api/ai/analyze-progress') return { status: 200, body: { analysis: 'Your mastery of Linked List is improving.', source: 'ai' } };
  void body; return null;
}

let realBase = '';
async function openSide(browser: Browser, side: Side, vp: { width: number; height: number }, token: string | null) {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: 'reduce', colorScheme: DARK ? 'dark' : 'light' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url().replace('http://ls.test', '')); });
  await page.addInitScript(([t, dark, isClassic]: any) => {
    try { localStorage.clear(); if (t) localStorage.setItem('adaptive_learning_path_token', t); localStorage.setItem(isClassic ? 'adaptive_learning_path_theme' : 'learnsight-theme', dark ? 'dark' : 'light'); localStorage.setItem('adaptive_learning_path_theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
    if (isClassic) (window as any).__API_BASE__ = 'http://ls.test/api';
  }, [token, DARK, side === 'classic']);
  await ctx.route(/^https?:\/\/(?!ls\.test|fonts\.googleapis\.com|fonts\.gstatic\.com)/, (route) => {
    if (/^https:\/\/www\.youtube\.com\/iframe_api/.test(route.request().url())) return route.fulfill({ status: 200, contentType: 'text/javascript', body: YT_FAKE });
    return route.abort();
  });
  await ctx.route('http://ls.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url());
    if (u.pathname.startsWith('/api/')) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const m = aiMock(u.pathname, req.method(), req.postData());
      if (m) return route.fulfill({ status: m.status, contentType: 'application/json', body: JSON.stringify(m.body) });
      if (/^\/api\/topics\/[^/]+\/books$/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOOKS) });
      const r = await fetch(realBase + u.pathname + u.search, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() ?? undefined });
      return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
    }
    if (side === 'classic') {
      if (u.pathname.startsWith('/assets/')) { const f = path.join(CLASSIC_ASSETS, path.basename(u.pathname)); if (fs.existsSync(f)) return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); return route.fulfill({ status: 404, body: '' }); }
      return route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(CLASSIC_HTML) });
    }
    let file = path.join(DIST, decodeURIComponent(u.pathname));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    return route.fulfill({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  return { ctx, page, errors };
}

/** waits until the page stops changing: no running fetches for a moment and fonts loaded */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await sleep(700);
}

const MEASURE = `(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > 0; };
  const header = [...document.querySelectorAll('header, [role=banner]')].find(vis);
  const side = [...document.querySelectorAll('aside, nav')].find((e) => { if (!vis(e)) return false; const r = e.getBoundingClientRect(); return r.left < 40 && r.height > innerHeight * 0.6 && r.width < 340; });
  const heads = [...document.querySelectorAll('h1,h2,h3')].filter(vis).slice(0, 8).map((h) => { const s = getComputedStyle(h); return h.tagName + ' ' + s.fontSize + '/' + s.fontWeight + ' ' + h.textContent.trim().replace(/\\s+/g, ' ').slice(0, 50); });
  const cards = [...document.querySelectorAll('div,section,article')].filter((e) => { if (!vis(e)) return false; const s = getComputedStyle(e); return parseFloat(s.borderTopLeftRadius) >= 12 && s.boxShadow !== 'none' && e.getBoundingClientRect().width > 160; }).length;
  const bs = getComputedStyle(document.body);
  return { docH: document.documentElement.scrollHeight, headerH: header ? Math.round(header.getBoundingClientRect().height) : 0, sidebarW: side ? Math.round(side.getBoundingClientRect().width) : 0, heads, cards, bodyBg: bs.backgroundColor, bodyImg: bs.backgroundImage !== 'none', font: bs.fontFamily.split(',')[0], overflowX: Math.max(0, document.documentElement.scrollWidth - innerWidth) };
})()`;

/** pixel difference of two screenshots (same width; compared over the shorter height), computed in a browser canvas - no extra dependency */
async function pixelDiff(page: Page, a: Buffer, b: Buffer): Promise<{ pct: number; hA: number; hB: number }> {
  // a plain string: tsx would otherwise inject its __name helper into the function, which does not exist in the page
  const fn = `async ([da, db]) => {
    const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
    const [ia, ib] = await Promise.all([load(da), load(db)]);
    const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height, 6000);
    const ca = document.createElement('canvas'); ca.width = w; ca.height = h; const xa = ca.getContext('2d'); xa.drawImage(ia, 0, 0);
    const cb = document.createElement('canvas'); cb.width = w; cb.height = h; const xb = cb.getContext('2d'); xb.drawImage(ib, 0, 0);
    const pa = xa.getImageData(0, 0, w, h).data, pb = xb.getImageData(0, 0, w, h).data;
    let diff = 0; for (let i = 0; i < pa.length; i += 4) { if (Math.abs(pa[i] - pb[i]) > 40 || Math.abs(pa[i + 1] - pb[i + 1]) > 40 || Math.abs(pa[i + 2] - pb[i + 2]) > 40) diff++; }
    return { pct: Math.round((diff / (w * h)) * 1000) / 10, hA: ia.height, hB: ib.height };
  }`;
  return page.evaluate(`(${fn})(${JSON.stringify(['data:image/png;base64,' + a.toString('base64'), 'data:image/png;base64,' + b.toString('base64')])})`) as any;
}

async function sideBySide(browser: Browser, a: Buffer, b: Buffer, file: string, w: number) {
  const ctx = await browser.newContext({ viewport: { width: w * 2 + 24, height: 400 } }); const p = await ctx.newPage();
  const img = (buf: Buffer, label: string) => `<figure style="margin:0;width:${w}px"><figcaption style="font:700 14px system-ui;padding:6px 0;color:#111">${label}</figcaption><img style="width:${w}px;display:block;border:1px solid #999" src="data:image/png;base64,${buf.toString('base64')}"></figure>`;
  await p.setContent(`<body style="margin:0;padding:8px;background:#fff;display:flex;gap:8px;align-items:flex-start">${img(a, 'CLASSIC (localhost:4000 design)')}${img(b, 'REACT (localhost:5173)')}</body>`);
  await p.screenshot({ path: file, fullPage: true }); await ctx.close();
}

function seed() {
  execFileSync(process.execPath, [path.join(BACKEND, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'staging/seedStaging.ts'], { cwd: BACKEND, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(BACKEND, 'staging', 'run', 'CREDENTIALS.local.json'), 'utf8')) as { password: string; accounts: { role: string; email: string; note: string }[] };
}
async function login(email: string, password: string): Promise<string> {
  const r = await fetch(realBase + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const j: any = await r.json(); if (!j.token) throw new Error('login failed for a seeded test account (status ' + r.status + ')'); return j.token;
}

async function main() {
  const screenFilter = process.argv[2] ? new RegExp(process.argv[2]) : null;
  const vpFilter = process.argv[3] ? new RegExp(process.argv[3]) : null;
  const only = process.env.OC_ONLY as Side | undefined;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { prisma } = require('../../../src/prisma') as typeof import('../../../src/prisma');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  // this process only: one capture opens ~40 pages per frontend from one address and one account, which the per-IP / per-user limits would refuse
  process.env.AUTH_PER_IP_15MIN = '100000'; process.env.API_PER_USER_PER_MIN = '100000';
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { app } = require('../../../src/app') as typeof import('../../../src/app');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('frontend-react/dist is missing: run npm run build in frontend-react first');

  const browser = await chromium.launch();
  const shots: Record<string, Partial<Record<Side, Buffer>>> = {};
  const report: any[] = [];
  const sides: Side[] = only ? [only] : ['classic', 'react'];
  const screens = SCREENS.filter((s) => !screenFilter || screenFilter.test(s.name));
  const vps = VIEWPORTS.filter((v) => !vpFilter || vpFilter.test(v.n));
  const suffix = DARK ? '-dark' : '';
  try {
    for (const side of sides) {
      // identical data for both frontends. Another process on this machine can empty minova_test while a long capture runs; the tool then seeds again
      // and signs in again (logged), instead of photographing a login page.
      const prepare = async () => {
        const creds = seed();
        const email = (who: string) => creds.accounts.find((a) => (who === 'ready' ? /android.tester/ : who === 'new' ? /iphone.tester/ : /^dev@/).test(a.email))!.email;
        const dsa = (await prisma.course.findFirst({ where: { code: 'DSA' } })) as any; const ll = (await prisma.topic.findFirst({ where: { name: 'Linked List' } })) as any;
        for (let i = 1; i <= 5; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: ll.id, question: `Linked List F${i}: which statement is correct?`, options: ['A', 'B', 'C', 'D'].map((l, k) => ({ letter: l, text: k === 0 ? `Linked List F${i} - the correct statement` : `Linked List F${i} - wrong option ${k + 1}` })), correctAnswer: 'A', difficulty: 'MEDIUM', isFollowUp: true } as any });
        const ids: Ids = { dsaId: ((await prisma.course.findFirst({ where: { code: 'DSA' } })) as any).id, linkedListId: ((await prisma.topic.findFirst({ where: { name: 'Linked List' } })) as any).id };
        const tokens: Record<string, string> = {};
        for (const who of ['ready', 'new', 'dev']) tokens[who] = await login(email(who), creds.password);
        return { ids, tokens };
      };
      let world = await prepare();
      const alive = async (who: string) => { try { const r = await fetch(realBase + '/api/auth/me', { headers: { Authorization: 'Bearer ' + world.tokens[who] } }); return r.status === 200; } catch { return false; } };
      for (const vp of vps) {
        const dir = path.join(OUT, vp.n + suffix); fs.mkdirSync(dir, { recursive: true });
        for (const s of screens) {
          if (s.who !== 'none' && !(await alive(s.who))) { console.log('  (the test database was emptied by another process: seeding again before ' + s.name + ')'); world = await prepare(); }
          const ids = world.ids;
          const { ctx, page, errors } = await openSide(browser, side, vp, s.who === 'none' ? null : world.tokens[s.who]);
          try {
            await page.goto('http://ls.test/', { waitUntil: 'domcontentloaded' });
            await settle(page);
            await s[side]({ page, side, ids });
            await settle(page);
            const buf = await page.screenshot({ fullPage: true });
            fs.writeFileSync(path.join(dir, `${s.name}.${side}.png`), buf);
            (shots[vp.n + '/' + s.name] ||= {})[side] = buf;
            const m = (await page.evaluate(MEASURE)) as any;
            report.push({ screen: s.name, viewport: vp.n + suffix, side, url: page.url().replace('http://ls.test', ''), errors, ...m });
            console.log(`${side.padEnd(7)} ${vp.n.padEnd(7)} ${s.name.padEnd(28)} h=${m.docH} header=${m.headerH} sidebar=${m.sidebarW} cards=${m.cards} errors=${errors.length}`);
          } catch (e: any) {
            console.log(`${side} ${vp.n} ${s.name} CAPTURE FAILED: ${String(e.message || e).slice(0, 200)}`);
            report.push({ screen: s.name, viewport: vp.n + suffix, side, failed: String(e.message || e).slice(0, 300) });
          } finally { await ctx.close(); }
        }
      }
    }
    if (!only) {
      const diffCtx = await browser.newContext(); const dp = await diffCtx.newPage(); await dp.setContent('<body></body>');
      for (const [key, pair] of Object.entries(shots)) {
        if (!pair.classic || !pair.react) continue;
        const [vpn, name] = key.split('/'); const vp = VIEWPORTS.find((v) => v.n === vpn)!;
        const d = await pixelDiff(dp, pair.classic, pair.react);
        await sideBySide(browser, pair.classic, pair.react, path.join(OUT, vpn + suffix, `${name}.side.png`), vp.width > 800 ? 720 : 390);
        report.push({ screen: name, viewport: vpn + suffix, side: 'diff', diffPct: d.pct, classicH: d.hA, reactH: d.hB });
        console.log(`DIFF    ${vpn.padEnd(7)} ${name.padEnd(28)} ${String(d.pct).padStart(5)}% of pixels differ  (heights ${d.hA} vs ${d.hB})`);
      }
      await diffCtx.close();
    }
  } finally {
    await browser.close(); server.close();
    const f = path.join(OUT, `compare${suffix}${only ? '.' + only : ''}.json`); fs.mkdirSync(OUT, { recursive: true });
    const prev = fs.existsSync(f) && (screenFilter || vpFilter) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
    const keep = prev.filter((r: any) => !report.some((n) => n.screen === r.screen && n.viewport === r.viewport && n.side === r.side));
    fs.writeFileSync(f, JSON.stringify([...keep, ...report], null, 1));
    await prisma.$disconnect();
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
