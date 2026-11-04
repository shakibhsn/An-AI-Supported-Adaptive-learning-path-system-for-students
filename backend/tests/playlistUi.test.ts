/**
 * Real-browser (Chromium via Playwright) tests of the Learning Materials screen: language filter, empty states,
 * channel-link fallbacks, the single embedded player and its error fallbacks, and tracking rules. Runs against the real
 * frontend/index.html with a recording fake API and a fake YouTube IFrame API (no network, no real YouTube).
 * Real playback / real embed restrictions of YouTube cannot be tested headlessly - see the report.
 *
 * Run: npm run test:playlist:ui
 */
import path from 'path';
import { chromium } from 'playwright';

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const ActivityTracker: any;

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') { if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const mat = (id: string, topicId: string, topicName: string, title: string, type: string, url: string, language: string | null, linkKind: string, embeddable: boolean, provider = 'YouTube') =>
  ({ id, topicId, topicName, title, description: `${title} description`, type, url, provider, difficulty: 'BEGINNER', durationMinutes: null, sortOrder: 0, language, linkKind, embeddable, completed: false });
const PL = 'https://www.youtube.com/playlist?list=';
const fakeMaterials: Record<string, any[]> = {
  'course-os': [
    mat('os1', 't1', 'Processes', 'Neso playlist', 'PLAYLIST', PL + 'NESO', 'EN', 'PLAYLIST', true),
    mat('os2', 't1', 'Processes', 'Gate playlist', 'PLAYLIST', PL + 'GATE', 'HI', 'PLAYLIST', true),
    mat('os3', 't1', 'Processes', 'Process article', 'ARTICLE', 'https://www.geeksforgeeks.org/p', null, 'EXTERNAL', false),
    mat('os4', 't2', 'Threads', 'Neso threads', 'PLAYLIST', PL + 'NESO2', 'EN', 'PLAYLIST', true),
    mat('os5', 't2', 'Threads', 'Single video', 'VIDEO', 'https://www.youtube.com/watch?v=abc123', 'HI', 'VIDEO', true),
  ],
  'course-ca': [
    mat('ca1', 'c1', 'Pipelining', 'Explore Neso', 'PLAYLIST', 'https://www.youtube.com/@nesoacademy/playlists', null, 'CHANNEL', false),
    mat('ca2', 'c1', 'Pipelining', 'Verified CA playlist', 'PLAYLIST', PL + 'CAOK', 'EN', 'PLAYLIST', true),
  ],
  'course-newc': [
    mat('n1', 'nt', 'First Topic', 'Bangla playlist', 'PLAYLIST', PL + 'BN', 'BN', 'PLAYLIST', true),
    mat('n2', 'nt', 'First Topic', 'English playlist', 'PLAYLIST', PL + 'EN', 'EN', 'PLAYLIST', true),
  ],
  'course-empty': [],
};
let materialCalls = 0;

const YT_FAKE = `
window.__ytPlayers = [];
window.YT = { PlayerState: { PLAYING: 1, PAUSED: 2, ENDED: 0 }, Player: function (id, opts) { this.id = id; this.opts = opts; this.destroyed = false; window.__ytPlayers.push(this); this.destroy = () => { this.destroyed = true; }; } };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 0);`;

async function main() {
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  let ytMode: 'ok' | 'blocked' = 'ok';
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await page.route('https://www.youtube.com/iframe_api', (route) => (ytMode === 'ok' ? route.fulfill({ status: 200, contentType: 'application/javascript', body: YT_FAKE }) : route.abort()));
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const m = p.match(/^\/courses\/([^/]+)\/materials$/);
    if (m) { materialCalls++; const flat = fakeMaterials[m[1]] || []; const byTopic: Record<string, any> = {}; for (const x of flat) (byTopic[x.topicId] ||= { topicId: x.topicId, topicName: x.topicName, materials: [] }).materials.push(x); return json(200, { courseId: m[1], topics: Object.values(byTopic), flat }); }
    if (/\/books$/.test(p)) return json(200, { books: [] });
    if (p.includes('/activity')) return json(200, {});
    return json(404, {});
  });
  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    (window as any).getAuthToken = () => 'test-token';
    for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms', 'newc', 'empty']) courseIdCache[k] = 'course-' + k;
    (window as any).__trk = [];
    const T = ActivityTracker;
    T.start = async (...a: any[]) => { (window as any).__trk.push('start'); };
    T.end = () => { (window as any).__trk.push('end'); };
    T.pausePlayback = () => { (window as any).__trk.push('pause'); };
    T.resumePlayback = () => { (window as any).__trk.push('resume'); };
    T.logInstant = () => undefined;
    T.getState = () => ({ accumulatedSeconds: 0, running: false });
  });

  const show = async (course: string) => { await page.evaluate((c) => { document.querySelectorAll('.screen-view').forEach((e: any) => e.classList.remove('active')); document.getElementById('s09')!.classList.add('active'); return (window as any).renderMaterials(c); }, course); await sleep(120); };
  const titles = () => page.evaluate(() => Array.from(document.querySelectorAll('#materialsPanel .mat-link')).map((a: any) => a.textContent.trim()));
  const clickLang = async (code: string) => { await page.evaluate((c) => (document.querySelector(`.mat-lang-btn[data-lang="${c}"]`) as any).click(), code); await sleep(120); };
  const trk = () => page.evaluate(() => (window as any).__trk.slice());
  const players = () => page.evaluate(() => (window as any).__ytPlayers.map((p: any) => p.destroyed));
  const playBtn = (id: string) => page.evaluate((i) => { const b = document.querySelector(`.yt-embed-open[data-mat-id="${i}"]`) as any; if (!b) return false; b.click(); return true; }, id);
  const fireState = (idx: number, state: number) => page.evaluate(([i, s]) => (window as any).__ytPlayers[i].opts.events.onStateChange({ data: s }), [idx, state]);
  const fireError = (idx: number, code: number) => page.evaluate(([i, c]) => (window as any).__ytPlayers[i].opts.events.onError({ data: c }), [idx, code]);

  // ===== 1. existing course, default view unchanged =====
  await show('os');
  check(await page.evaluate(() => Array.from(document.querySelectorAll('.mat-lang-btn')).map((b: any) => b.textContent.trim()).join()) === 'All,Bangla,Hindi,English', 'Learning Materials shows an All / Bangla / Hindi / English filter');
  check((await titles()).length === 5, 'default (All): every existing resource is still shown (5)');
  check(await page.evaluate(() => document.querySelectorAll('.yt-embed-open').length) === 5 - 1, 'every embeddable video/playlist has its Play Here button (the article does not)');
  check(await page.evaluate(() => document.querySelector('.mat-lang-btn[data-lang="ALL"]')!.getAttribute('aria-pressed')) === 'true', 'All is the active filter by default');

  // ===== 2. language filter =====
  const callsBefore = materialCalls;
  await clickLang('HI');
  check((await titles()).join('|') === 'Gate playlist|Process article|Single video', 'Hindi: only Hindi videos (reading is unaffected)');
  check(materialCalls === callsBefore, 'changing language re-uses the loaded data (no refetch)');
  await clickLang('EN');
  check((await titles()).join('|') === 'Neso playlist|Process article|Neso threads', 'English: only English videos');
  await clickLang('BN');
  check((await titles()).join('|') === 'Process article', 'Bangla with no Bangla resources shows no videos');
  const empties = await page.evaluate(() => Array.from(document.querySelectorAll('.mat-lang-empty')).map((e: any) => e.textContent.trim()));
  check(empties.length === 2 && empties.every((t: string) => /^No Bangla videos or playlists for this topic yet\./.test(t)), 'Bangla: a clear empty state in each topic (no fake playlists)', JSON.stringify(empties));
  check(/Choose another language/.test(empties[0]), 'the empty state points to the languages that do have videos');
  await clickLang('ALL');
  check((await titles()).length === 5, 'back to All: everything returns');
  check((await page.evaluate(() => document.querySelectorAll('.yt-embed-slot').length)) === 4, 'embed slots exist only for embeddable resources');

  // ===== 3. a newly added course and an empty course =====
  await show('newc');
  await clickLang('BN');
  check((await titles()).join() === 'Bangla playlist', 'a brand-new course: Bangla filter shows its Bangla playlist');
  await clickLang('HI');
  check((await titles()).length === 0 && (await page.evaluate(() => document.querySelectorAll('.mat-lang-empty').length)) === 1, 'a brand-new course: Hindi has no resources -> empty state');
  await clickLang('ALL');
  await show('empty');
  check(/No learning materials for this course yet/.test(await page.evaluate(() => document.getElementById('materialsPanel')!.textContent)), 'a course with no materials shows the empty message');

  // ===== 4. channel fallback is clearly distinguishable =====
  await show('ca');
  const caInfo = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#materialsPanel .p-3.rounded-xl.border')) as any[];
    const explore = cards.find((c) => /Explore Neso/.test(c.textContent));
    const ok = cards.find((c) => /Verified CA playlist/.test(c.textContent));
    return { exploreBadge: /Explore on YouTube/.test(explore.textContent), exploreNote: /not a verified playlist/.test(explore.textContent), explorePlay: !!explore.querySelector('.yt-embed-open'), exploreLink: explore.querySelector('a.mat-link').getAttribute('href'), okBadge: /Playlist/.test(ok.textContent) && !/Explore on YouTube/.test(ok.textContent), okPlay: !!ok.querySelector('.yt-embed-open') };
  });
  check(caInfo.exploreBadge && caInfo.exploreNote && !caInfo.explorePlay && caInfo.exploreLink === 'https://www.youtube.com/@nesoacademy/playlists', 'channel link: labelled "Explore on YouTube", marked not verified, no Play Here, opens YouTube');
  check(caInfo.okBadge && caInfo.okPlay, 'a verified playlist keeps its Playlist badge and Play Here button');
  await clickLang('HI');
  check((await titles()).length === 0, 'a channel link (language unknown) never appears under a language filter');
  await clickLang('ALL');

  // ===== 5. one player, one timer =====
  await show('os');
  await playBtn('os1'); await sleep(150);
  check((await players()).length === 1 && (await players())[0] === false, 'Play Here creates one player');
  await playBtn('os2'); await sleep(150);
  const ps = await players();
  check(ps.length === 2 && ps[0] === true && ps[1] === false, 'opening a second video destroys the first (never two live players)');
  check(await page.evaluate(() => document.querySelectorAll('#materialsPanel iframe, #materialsPanel [id^="ytPlayerTarget"]').length) === 1, 'only one player container is in the page');
  await clickLang('EN');
  check((await players()).every((d: boolean) => d === true), 'changing the language closes the open player (no orphan)');

  // ===== 6. tracking only inside the learning experience =====
  await show('os');
  await page.evaluate(() => { (window as any).__trk.length = 0; });
  await playBtn('os1'); await sleep(150);
  const idx = (await players()).length - 1;
  await fireState(idx, 1); await sleep(50);
  check((await trk()).filter((x: string) => x === 'start').length === 1, 'playing starts exactly one tracked session');
  await fireState(idx, 2); await sleep(50);
  check((await trk()).includes('pause'), 'pausing pauses the timer');
  await page.evaluate(() => { (window as any).__trk.length = 0; (window as any)._activateScreen('s05'); });
  await sleep(100);
  const leave = await trk();
  check(leave.includes('end') && (await players())[idx] === true, 'leaving the screen ends tracking and destroys the player');
  await page.evaluate((i) => (window as any).__ytPlayers[i].opts.events.onStateChange({ data: 1 }), idx);
  await sleep(50);
  check(!(await trk()).includes('start'), 'a late PLAYING event after leaving (e.g. on the dashboard) records nothing');
  // dashboard / another screen: nothing is tracked without a player
  const dashOnly = await page.evaluate(() => { (window as any).__trk.length = 0; (window as any)._activateScreen('s05'); return (window as any).__trk.filter((x: string) => x === 'start' || x === 'resume').length; });
  check(dashOnly === 0, 'the dashboard / other pages never start video-learning tracking');

  // ===== 7. errors fall back to YouTube =====
  await show('os');
  await playBtn('os1'); await sleep(150);
  let last = (await players()).length - 1;
  await fireError(last, 150); await sleep(50);
  let msg = await page.evaluate(() => document.querySelector('.yt-embed-slot')!.textContent!);
  check(/does not allow it to be played outside YouTube/.test(msg) && /Open on YouTube/.test(msg), 'embedding disabled (101/150): clear message + external link');
  await show('os');
  await playBtn('os1'); await sleep(150);
  last = (await players()).length - 1;
  await fireError(last, 100); await sleep(50);
  msg = await page.evaluate(() => document.querySelector('.yt-embed-slot')!.textContent!);
  check(/removed or made private/.test(msg) && /Open on YouTube/.test(msg), 'deleted/private video (100): clear message + external link');
  check(await page.evaluate(() => (document.querySelector('.yt-embed-slot a') as any).getAttribute('href')) === PL + 'NESO', 'the fallback link is the resource\'s own URL');
  check((await trk()).filter((x: string) => x === 'end').length >= 1 && (await players())[last] === true, 'an errored player is destroyed and its tracking closed');
  await show('os');
  await playBtn('os1'); await sleep(150);
  last = (await players()).length - 1;
  await fireError(last, 5); await sleep(50);
  check(/not available to embed here/.test(await page.evaluate(() => document.querySelector('.yt-embed-slot')!.textContent!)), 'other player errors: generic message with fallback');

  // ===== 8. YouTube API blocked / unreachable =====
  ytMode = 'blocked';
  await page.evaluate(() => { delete (window as any).YT; });
  // loadApi caches nothing on success paths; a reload simulates a fresh visit with the API blocked
  await page.reload(); await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => { (window as any).getAuthToken = () => 'test-token'; for (const k of ['os']) courseIdCache[k] = 'course-' + k; ActivityTracker.start = async () => undefined; ActivityTracker.getState = () => ({ accumulatedSeconds: 0, running: false }); });
  await show('os');
  await playBtn('os1'); await sleep(400);
  check(/Couldn't load the YouTube player right now/.test(await page.evaluate(() => document.querySelector('.yt-embed-slot')!.textContent!)) && /Open on YouTube/.test(await page.evaluate(() => document.querySelector('.yt-embed-slot')!.textContent!)), 'YouTube API unreachable: clear message and the external link');

  // ===== 9. the REAL ActivityTracker (not the recording stub): no duplicate timers, hidden time not counted =====
  const rpage = await (await browser.newContext()).newPage();
  const rErrors: string[] = [];
  rpage.on('pageerror', (e) => rErrors.push(String(e)));
  const act = { starts: [] as string[], ends: [] as string[], seq: 0 };
  ytMode = 'ok';
  await rpage.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await rpage.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: YT_FAKE }));
  await rpage.route('http://api.test/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/activity/start') { const body = JSON.parse(req.postData() || '{}'); const id = 'act' + ++act.seq; act.starts.push(`${id}:${body.materialId}`); return json(200, { id }); }
    const end = p.match(/^\/activity\/([^/]+)\/end$/);
    if (end) { act.ends.push(end[1]); return json(200, {}); }
    if (p.includes('/heartbeat')) return json(200, {});
    const m = p.match(/^\/courses\/([^/]+)\/materials$/);
    if (m) { const flat = fakeMaterials[m[1]] || []; const byTopic: Record<string, any> = {}; for (const x of flat) (byTopic[x.topicId] ||= { topicId: x.topicId, topicName: x.topicName, materials: [] }).materials.push(x); return json(200, { courseId: m[1], topics: Object.values(byTopic), flat }); }
    if (/\/books$/.test(p)) return json(200, { books: [] });
    return json(404, {});
  });
  await rpage.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await rpage.waitForLoadState('domcontentloaded');
  await rpage.evaluate(() => { (window as any).getAuthToken = () => 'test-token'; for (const k of ['os']) courseIdCache[k] = 'course-' + k; });
  await rpage.evaluate(() => { document.querySelectorAll('.screen-view').forEach((e: any) => e.classList.remove('active')); document.getElementById('s09')!.classList.add('active'); return (window as any).renderMaterials('os'); });
  await sleep(150);
  const rPlay = (id: string) => rpage.evaluate((i) => (document.querySelector(`.yt-embed-open[data-mat-id="${i}"]`) as any).click(), id);
  const rState = (i: number, s: number) => rpage.evaluate(([a, b]) => (window as any).__ytPlayers[a].opts.events.onStateChange({ data: b }), [i, s]);
  const rTracker = () => rpage.evaluate(() => ActivityTracker.getState());

  await rPlay('os1'); await sleep(150);
  check(act.starts.length === 0, 'opening the player (before anything plays) records no learning time');
  await rState(0, 1); await sleep(150);
  check(act.starts.length === 1 && (await rTracker()).running === true, 'first PLAYING starts exactly one activity and the clock runs');
  await rState(0, 2); await sleep(50);
  check((await rTracker()).running === false, 'PAUSED stops the clock');
  await rState(0, 1); await rState(0, 1); await rState(0, 1); await sleep(150);
  check(act.starts.length === 1 && (await rTracker()).running === true, 'repeated PLAYING / pause / play events never create a second activity (no duplicate timers)');
  // hidden tab: the clock must stop even though the video is "playing"
  await rpage.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return true; } }); document.dispatchEvent(new Event('visibilitychange'));");
  check((await rTracker()).running === false, 'a hidden tab stops the clock (hidden time is not counted)');
  await rpage.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return false; } }); document.dispatchEvent(new Event('visibilitychange'));");
  check((await rTracker()).running === true, 'returning to the tab resumes it');
  // a second video: the first activity is closed before the second one can start
  await rPlay('os2'); await sleep(200);
  check(act.ends.includes('act1') && (await rpage.evaluate(() => (window as any).__ytPlayers.map((p: any) => p.destroyed))).join() === 'true,false', 'opening another video ends the first activity and destroys its player');
  await rState(1, 1); await sleep(200);
  check(act.starts.length === 2 && act.starts[1].endsWith(':os2'), 'the second video gets its own single activity');
  // leaving for the dashboard
  await rpage.evaluate(() => (window as any)._activateScreen('s05')); await sleep(200);
  check(act.ends.includes('act2') && (await rTracker()) === null, 'leaving the learning screen ends the activity; nothing keeps running');
  await rState(1, 1); await sleep(200);
  check(act.starts.length === 2 && (await rTracker()) === null, 'a late PLAYING event after leaving starts nothing');
  check(new Set(act.ends).size === act.ends.length, 'every activity was ended exactly once');
  check(rErrors.length === 0, 'no uncaught page errors (real tracker run)', rErrors.join(' | '));

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed (learning materials UI, real Chromium, fake YouTube API)`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); process.exit(1); });
