/**
 * Shared set-up for the LearnSight React browser suites (real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`).
 * Nothing external is ever contacted: the AI tutor endpoint, Open Library books and the YouTube player API are answered here, and every other
 * outside host is blocked (web fonts are blocked and recorded).
 */
import fs from 'fs';
import path from 'path';
import { chromium, firefox, webkit, type Browser } from 'playwright';

/** The browser under test: LS_BROWSER = chromium (default) | chrome | msedge (the installed Google Chrome / Microsoft Edge) | firefox. */
export const BROWSER_NAME = process.env.LS_BROWSER || 'chromium';
export async function launchBrowser(): Promise<Browser> {
  if (BROWSER_NAME === 'firefox') return firefox.launch();
  if (BROWSER_NAME === 'webkit') return webkit.launch();
  if (BROWSER_NAME === 'chrome' || BROWSER_NAME === 'msedge') return chromium.launch({ channel: BROWSER_NAME });
  return chromium.launch();
}

declare const window: any;

export const ROOT = path.join(__dirname, '..', '..', '..');
export const DIST = process.env.LS_DIST ? path.resolve(process.env.LS_DIST) : path.join(ROOT, 'frontend-react', 'dist');   // LS_DIST: audit only, point the suites at another build
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

export const kit = {
  realBase: '',
  pageErrors: [] as string[],
  /** WebKit only: a fetch cancelled by a navigation is reported as a page error even though the app handles the rejection; counted here and printed, never hidden. */
  cancelledFetches: [] as string[],
  external: [] as string[],
  chatBodies: [] as any[],
  chatMode: 'ok' as 'ok' | 'fail',
  /** when set, the mocked tutor answers with exactly this text (security tests use a hostile reply) */
  chatReply: '' as string,
  chatCount: 0,
  bookRequests: [] as string[],
  /** topicId -> books response; anything else answers "no books" */
  books: {} as Record<string, unknown>,
  /** Adaptive Learning card (POST /ai/advisor) and AI progress analysis (POST /ai/analyze-progress) */
  advisorMode: 'report' as 'report' | 'disabled' | 'insufficient' | 'unavailable' | 'fail',
  advisorBodies: [] as any[],
  advisorMaterialId: '',
  analyzeMode: 'ok' as 'ok' | 'fallback' | 'fail',
  analyzeBodies: [] as any[],
  /** AI study plan (POST /ai/personalize) */
  personalizeMode: 'ok' as 'ok' | 'fallback' | 'fail',
  personalizeBodies: [] as any[],
  personalizeRecTitles: [] as string[],
};

/** A fake YouTube IFrame API: records every Player and lets the test fire its events (onReady, onStateChange, onError). */
const YT_FAKE = `
window.YT = { PlayerState: { PLAYING: 1, PAUSED: 2, ENDED: 0 }, Player: function (el, opts) {
  window.__yt = window.__yt || []; window.__yt.push(this); this.opts = opts; this.destroyed = false; this.el = el;
  // like the real IFrame API: the given element is REPLACED by an iframe whose width / height attributes come from the options (default 640 x 390)
  var f = document.createElement('iframe'); f.setAttribute('data-yt-fake', '1'); f.title = 'fake player';
  f.setAttribute('width', String((opts && opts.width) || 640)); f.setAttribute('height', String((opts && opts.height) || 390));
  var t0 = typeof el === 'string' ? document.getElementById(el) : el; t0.parentNode.replaceChild(f, t0);
  this.destroy = function () { this.destroyed = true; if (f.parentNode) f.parentNode.removeChild(f); };
} };
setTimeout(function () { if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady(); }, 0);`;

export async function openApp(browser: Browser, viewport: { width: number; height: number }, startPath = '/', opts: { motion?: boolean } = {}) {
  // LS_TOUCH=1 (audit): phone-sized viewports (<= 500 px) get touch and, where the engine supports it, mobile emulation with a 2x pixel ratio
  const phone = process.env.LS_TOUCH === '1' && viewport.width <= 500;
  // Suites run with REDUCED MOTION (count-up numbers and transitions finish at once, so every check reads final values). A suite can ask for
  // motion (opts.motion) to check the animations themselves; LS_MOTION=1 turns motion on for a whole run.
  const reducedMotion = opts.motion || process.env.LS_MOTION === '1' ? 'no-preference' as const : 'reduce' as const;
  const ctx = await browser.newContext(phone ? { viewport, hasTouch: true, isMobile: BROWSER_NAME !== 'firefox', deviceScaleFactor: 2, reducedMotion } : { viewport, reducedMotion });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => {
    const msg = String(e);
    if (BROWSER_NAME === 'webkit' && /^(TypeError: )?Fetch API cannot load .+ due to access control checks\.?$/.test(msg.trim())) { kit.cancelledFetches.push(msg); console.log('NOTE (WebKit): request cancelled mid-navigation, handled by the app: ' + msg.slice(0, 140)); return; }
    kit.pageErrors.push(msg + ' @ ' + String((e as any).stack || '').split(/\r?\n/).slice(0, 3).join(' | '));
  });
  await ctx.route(/^https?:\/\/(?!app\.test)/, (route) => {
    const url = route.request().url();
    if (/^https:\/\/www\.youtube\.com\/iframe_api/.test(url)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: YT_FAKE });
    kit.external.push(url); return route.abort();
  });
  await ctx.route('http://app.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url());
    if (u.pathname.startsWith('/api/')) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      if (u.pathname === '/api/ai/chat' && req.method() === 'POST') {          // the only provider-facing endpoint: answered here, never forwarded
        const body = JSON.parse(req.postData() || '{}'); kit.chatBodies.push(body); kit.chatCount++;
        if (kit.chatMode === 'fail') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The AI tutor is unavailable.' }) });
        const cont = !!body.continueInteractionId;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply: kit.chatReply || (cont ? 'Mock continuation.' : `Mock tutor reply ${kit.chatCount}`), source: 'ai', canContinue: !cont, interactionId: `i${kit.chatCount}` }) });
      }
      if (u.pathname === '/api/ai/advisor' && req.method() === 'POST') {            // Adaptive Learning card: answered here, never forwarded to a provider
        const body = JSON.parse(req.postData() || '{}'); kit.advisorBodies.push(body);
        const insights = { weakTopics: [{ topic: 'Linked List', reasons: ['latest score 30%', 'below the 80% threshold'] }], suggestedNext: { action: 'revise', topic: 'Linked List', reason: 'Your score is low.' }, dataSufficient: true, evidence: { assessmentsCompleted: 2, practiceAnswers: 5, studyMinutes: 12 } };
        const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
        if (kit.advisorMode === 'fail') return json(500, { error: 'advisor exploded' });
        if (kit.advisorMode === 'insufficient') return json(200, { enabled: false, insights: { weakTopics: [], suggestedNext: null, dataSufficient: false, message: 'Not enough learning activity yet.', evidence: null } });
        if (kit.advisorMode === 'disabled') return json(200, { enabled: false, success: false, code: 'ADVISOR_DISABLED', message: 'AI recommendations are not enabled yet.', insights });
        if (kit.advisorMode === 'unavailable') return json(200, { enabled: true, success: false, message: 'AI recommendations are temporarily unavailable.', insights });
        return json(200, { enabled: true, success: true, provider: 'groq', generatedAt: '2026-11-11T10:00:00.000Z', insights, report: { summary: 'You are strong on Arrays but need Linked List practice.', nextStep: { action: 'revise', topic: 'Linked List', reason: 'Revise pointers first.' }, nextGoal: 'Reach 80% on Linked List.', encouragement: 'Keep going!', recommendedMaterials: [{ materialId: kit.advisorMaterialId, title: 'Linked List playlist', topic: 'Linked List', type: 'PLAYLIST', completed: false, why: 'Covers pointer basics.' }] } });
      }
      if (u.pathname === '/api/ai/personalize' && req.method() === 'POST') {         // AI study plan: answered here, never forwarded to a provider
        kit.personalizeBodies.push(JSON.parse(req.postData() || '{}'));
        if (kit.personalizeMode === 'fail') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The AI is unavailable.' }) });
        const plan = { summary: 'Focus on Linked List before Stack.', todaysPlan: [{ activity: 'Watch the Linked List playlist', minutes: 25 }, { activity: 'Practise pointer questions', minutes: 20 }], topicGuidance: [{ topic: 'Linked List', whyItMatters: 'Stacks build on it.', howToApproach: 'Draw the pointers.', recommendedMaterialTitles: kit.personalizeRecTitles }], encouragement: 'You can do this!' };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: kit.personalizeMode === 'fallback' ? 'fallback' : 'ai', data: plan }) });
      }
      if (u.pathname === '/api/ai/analyze-progress' && req.method() === 'POST') {   // on-demand AI progress analysis: answered here
        kit.analyzeBodies.push(JSON.parse(req.postData() || '{}'));
        if (kit.analyzeMode === 'fail') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Analysis is unavailable.' }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ analysis: 'Your mastery of Linked List is improving.', source: kit.analyzeMode === 'fallback' ? 'fallback' : 'ai' }) });
      }
      const books = /^\/api\/topics\/([^/]+)\/books$/.exec(u.pathname);
      if (books) {                                                              // Open Library is an outside service: answered here
        kit.bookRequests.push(books[1]);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(kit.books[books[1]] ?? { books: [] }) });
      }
      const r = await fetch(kit.realBase + u.pathname + u.search, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() ?? undefined });
      return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
    }
    let file = path.join(DIST, decodeURIComponent(u.pathname));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');   // SPA fallback
    return route.fulfill({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  await page.goto('http://app.test' + startPath, { waitUntil: 'domcontentloaded' });
  return { ctx, page };
}

/** Text contrast on solid backgrounds (WCAG AA); text on a gradient / image background is counted as skipped, never as passed. Works in light and dark mode. */
export const CONTRAST_JS = `(function () {
  function parse(c) { var m = c.match(/[\\d.]+/g); if (!m) return null; var n = m.map(Number); return { r: n[0], g: n[1], b: n[2], a: n.length > 3 ? n[3] : 1 }; }
  function chan(v) { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function lum(c) { return 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b); }
  function over(fg, bg) { return { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 }; }
  var dark = document.documentElement.classList.contains('dark-mode');
  var bad = [], skipped = 0, seen = {};
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  var node;
  while ((node = walker.nextNode())) {
    var text = (node.textContent || '').trim(); if (!text) continue;
    var el = node.parentElement; if (!el || el.closest('[data-yt-fake],iframe')) continue;
    var r = el.getBoundingClientRect(); var cs = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue;
    var dis = el.closest('button:disabled, input:disabled'); if (dis) continue;
    var bg = dark ? { r: 15, g: 23, b: 42, a: 1 } : { r: 255, g: 255, b: 255, a: 1 }, chain = [], p = el, gradient = false;
    while (p) { var pcs = getComputedStyle(p); if (pcs.backgroundImage && pcs.backgroundImage !== 'none' && p !== document.body && p !== document.documentElement) { gradient = true; break; } var b = parse(pcs.backgroundColor); if (b && b.a > 0) { chain.push(b); if (b.a >= 1) break; } p = p.parentElement; }
    if (gradient) { skipped++; continue; }
    for (var i = chain.length - 1; i >= 0; i--) bg = over(chain[i], bg);
    var fg = parse(cs.color); if (!fg) continue; fg = over({ r: fg.r, g: fg.g, b: fg.b, a: fg.a * (parseFloat(cs.opacity) || 1) }, bg);
    var l1 = lum(fg), l2 = lum(bg); var ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    var px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700, large = px >= 24 || (px >= 18.66 && bold); var need = large ? 3 : 4.5;
    if (ratio < need) { var k = text.slice(0, 24); if (!seen[k]) { seen[k] = 1; bad.push(ratio.toFixed(2) + ' < ' + need + ' "' + text.slice(0, 40) + '" fg=' + cs.color); } }
  }
  return { bad: bad, skipped: skipped };
})()`;
