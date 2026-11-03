/**
 * Real-browser (Chromium via Playwright) checks of the approved frontend changes,
 * run against the actual frontend/index.html with the API replaced by canned
 * responses (UI stub - there is no backend or provider involved).
 *
 *  1. AI replies are rendered as text, never as HTML/script.
 *  2. The Continue button appears only when the backend says more is available,
 *     and a double click sends exactly ONE continue request.
 *  3. The chat ignores a second send while one is in flight.
 *
 * Run: npm run test:frontend
 */

import path from 'path';
import { chromium } from 'playwright';

// Code inside page.evaluate() runs in the browser; these names only satisfy the Node-side type checker.
declare const window: any;
declare const document: any;
declare const courseIdCache: any; // script-level const in index.html (reachable by bare name, not via window)
declare const ActivityTracker: any;

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  const chatRequests: any[] = [];
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await page.route('http://api.test/**', async (route) => {
    const url = route.request().url();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.endsWith('/ai/chat')) {
      const body = JSON.parse(route.request().postData() || '{}');
      chatRequests.push(body);
      await sleep(250);
      if (body.continueInteractionId) return json(200, { success: true, source: 'llm', reply: 'REST OF THE ANSWER', truncated: false, canContinue: false, interactionId: 'i2' });
      if (body.message === 'complete answer') return json(200, { success: true, source: 'llm', reply: 'A complete answer.', truncated: false, canContinue: false, interactionId: 'i3' });
      return json(200, { success: true, source: 'llm', reply: 'FIRST PART <img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>', truncated: true, canContinue: true, interactionId: 'i1' });
    }
    if (url.includes('/gaps')) return json(200, { ranked: [], all: [] });
    return json(404, {});
  });

  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    (window as any).getAuthToken = () => 'test-token';
    courseIdCache.dsa = 'course-1';
    ActivityTracker.logInstant = () => undefined;
  });

  // --- 1. safe rendering ---
  await page.evaluate(() => {
    const log = document.getElementById('aiChatLog')!;
    (window as any).appendAiBubble(log, '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script> **text**');
  });
  const probe = await page.evaluate(() => ({
    pwned: (window as any).__pwned,
    imgs: document.querySelectorAll('#aiChatLog img').length,
    scripts: document.querySelectorAll('#aiChatLog script').length,
    text: document.getElementById('aiChatLog')!.textContent || '',
  }));
  check(probe.imgs === 0 && probe.scripts === 0 && probe.pwned === undefined, 'HTML/script in an AI reply is not parsed or executed');
  check(probe.text.includes('<img src=x onerror="window.__pwned=1">') && probe.text.includes('**text**'), 'the markup is shown literally as text');

  // --- 2. Continue button, double click = one request ---
  await page.evaluate(() => { document.getElementById('aiChatLog')!.innerHTML = ''; });
  await page.evaluate(() => (window as any).sendChatToBackend('dsa', 'Linked Lists', 'explain'));
  await page.waitForSelector('#aiChatLog button', { state: 'attached' }); // the chat lives on a screen that is not currently displayed
  check((await page.evaluate(() => (window as any).__pwned)) === undefined, 'the (malicious) reply from the API still executed nothing');
  const label = await page.evaluate(() => (document.querySelector('#aiChatLog button') as any).textContent);
  check(/Continue/.test(label || ''), 'Continue appears when the backend reports canContinue');
  const before = chatRequests.length;
  await page.evaluate(() => { const b = document.querySelector('#aiChatLog button') as any; b.click(); b.click(); });
  await page.waitForFunction(() => !document.querySelector('#aiChatLog button'));
  const continueReqs = chatRequests.slice(before).filter((r) => r.continueInteractionId === 'i1');
  check(continueReqs.length === 1, 'double-clicking Continue sends exactly one continue request', `got ${continueReqs.length}`);
  check((await page.textContent('#aiChatLog'))!.includes('REST OF THE ANSWER'), 'the continuation is appended to the conversation');
  check((await page.$$('#aiChatLog button')).length === 0, 'no Continue is offered once the answer is complete');

  // a complete answer never shows Continue
  await page.evaluate(() => { document.getElementById('aiChatLog')!.innerHTML = ''; });
  await page.evaluate(() => (window as any).sendChatToBackend('dsa', 'Linked Lists', 'complete answer'));
  await page.waitForFunction(() => document.getElementById('aiChatLog')!.textContent!.includes('A complete answer.'));
  check((await page.$$('#aiChatLog button')).length === 0, 'Continue is not shown for a complete answer');

  // --- 3. in-flight guard ---
  await page.evaluate(() => { document.getElementById('aiChatLog')!.innerHTML = ''; });
  const beforeSend = chatRequests.length;
  await page.evaluate(() => {
    const input = document.getElementById('aiCustomInput') as any;
    input.value = 'complete answer';
    (window as any).sendAiCustomMessage();
    const disabledWhileBusy = (document.getElementById('aiSendBtn') as any).disabled && input.disabled;
    input.disabled = false; input.value = 'complete answer'; input.disabled = true;
    (window as any).sendAiCustomMessage(); // second attempt while busy
    (window as any).__disabledWhileBusy = disabledWhileBusy;
  });
  await page.waitForFunction(() => !(document.getElementById('aiSendBtn') as any).disabled);
  check(await page.evaluate(() => (window as any).__disabledWhileBusy), 'send button and input are disabled while a request is processing');
  check(chatRequests.slice(beforeSend).length === 1, 'a second send during processing is ignored (one chat request)', `got ${chatRequests.slice(beforeSend).length}`);
  check((await page.evaluate(() => (document.getElementById('aiCustomInput') as any).disabled)) === false, 'controls are re-enabled after the reply');

  check(consoleErrors.length === 0, 'no JavaScript errors were thrown on the page', consoleErrors.join(' | '));
  await browser.close();
}

main()
  .catch((e) => { failed++; console.log('FAIL: unexpected exception', e instanceof Error ? e.stack : e); })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed (frontend safety)`);
    process.exit(failed > 0 ? 1 : 0);
  });
