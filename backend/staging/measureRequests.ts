/**
 * Performance evidence against the running STAGING instance (React build, minova_test, no AI provider): signs in as a staging test student, opens each
 * main screen in a real Chromium and counts the API requests of that page load, reporting any identical request (same method + URL) made twice.
 * Read-only apart from the sign-in. Run: cd backend && npx tsx staging/measureRequests.ts
 */
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { PORT, RUN, readCreds } from './common';

const BASE = `http://127.0.0.1:${PORT}`;
const SCREENS: [string, string, string][] = [
  ['dashboard', '/', '#dashGreeting'], ['my-courses', '/courses', '#myCoursesGrid'], ['course', '/courses/dsa', '#courseTopicList'],
  ['materials', '/materials?course=dsa', 'h1, h2'], ['assessments', '/assessments?course=dsa', '#topicAssessList'], ['progress', '/progress?course=dsa', '#progressStats'],
  ['profile', '/profile', '#profileActivityFeed'], ['gaps', '/gaps?course=dsa', 'h1'], ['study-plan', '/study-plan?course=dsa', 'h1'],
];
async function main() {
  const { password } = readCreds();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('#loginEmail', 'android.tester@staging.test');
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => u.pathname === '/' || u.pathname === '/welcome', { timeout: 20000 });
  const report: Record<string, { requests: number; duplicates: string[]; jsBytes: number }> = {};
  for (const [name, url, ready] of SCREENS) {
    const seen: string[] = []; let jsBytes = 0;
    const onReq = (r: import('playwright').Request) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) seen.push(`${r.method()} ${u.pathname}${u.search}`); };
    const onRes = async (r: import('playwright').Response) => { if (/\.js$/.test(new URL(r.url()).pathname)) { try { jsBytes += (await r.body()).length; } catch { /* cached */ } } };
    page.on('request', onReq); page.on('response', onRes);
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(ready, { timeout: 20000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    page.off('request', onReq); page.off('response', onRes);
    const counts = seen.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
    report[name] = { requests: seen.length, duplicates: Object.entries(counts).filter(([, n]) => n > 1).map(([k, n]) => `${k} x${n}`), jsBytes };
    console.log(`${name.padEnd(12)} ${String(seen.length).padStart(3)} API requests, duplicates: ${report[name].duplicates.join('; ') || 'none'}`);
  }
  await browser.close();
  fs.writeFileSync(path.join(RUN, 'request-measurement.json'), JSON.stringify(report, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
