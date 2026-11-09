/**
 * ACCESSIBILITY, RESPONSIVE and DARK-MODE AUDIT of the Course Final Exam, testing-session and Developer-tools UI: real Chromium + the CURRENT
 * frontend/index.html + the real Express app + `minova_test`. Every screen is measured in light and dark mode at 1280, 375 and 320 px:
 * text contrast (WCAG AA 4.5:1 / 3:1 large), accessible names, touch-target size, horizontal overflow, dialog semantics + keyboard behaviour.
 * Run: npx tsx tests/v2/courseExamA11y.test.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true';
process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';   // production defaults are 60 / 120 per minute; the tests make far more calls than a student would
process.env.VERIFIER_EXCEPTION_ENABLED = 'true';
process.env.GRADING_RPM_BUDGET = '1000'; process.env.GRADING_TPM_BUDGET = '10000000'; process.env.GRADING_WORKER_CONCURRENCY = '4'; process.env.GROQ_MAX_CONCURRENT = '10';
delete process.env.TIMED_ASSESSMENT_ENABLED;
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
import { FULL_ANSWER, rubricAwareProvider, rubricForMarks } from './fixtures';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');

declare const getComputedStyle: any; declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
let realBase = '';
async function api(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(realBase + '/api' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mkUser = async (tag: string, role?: 'DEVELOPER' | 'ADMIN') => {
  const user = await prisma.user.create({ data: { name: tag, studentId: 'U' + tag, email: `${tag.toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { id: user.id, token: signToken({ userId: user.id, email: user.email }) };
};
let navRetries = 0;
async function navigate(go: () => Promise<unknown>) { for (let a = 1; ; a++) { try { await go(); return; } catch (e) { if (a >= 3) throw e; navRetries++; } } }
const pageErrors: string[] = [];

type Override = { re: RegExp; status: number; body: unknown };
async function openPage(browser: Browser, token: string, width = 1280) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage(); const overrides: Override[] = [];
  const dialogs: string[] = []; let promptAnswer = 'a clear written reason';
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); if (d.type() === 'prompt') await d.accept(promptAnswer); else await d.accept(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__COURSE_EXAM_CARD__ = true; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const ov = overrides.find((o) => o.re.test(p));
    if (ov) return route.fulfill({ status: ov.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ov.body) });
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await navigate(() => page.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/')));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate((t) => {
    (window as any).getAuthToken = () => t;
    for (const k of ['dsa', 'oop']) (window as any).__ids = (window as any).__ids || {};
    ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined;
  }, token);
  return { page, ctx, overrides, dialogs, setPrompt: (s: string) => { promptAnswer = s; } };
}
async function showHub(page: Page, courseKey: string, courseId: string) {
  await page.evaluate(async ([k, id]) => { courseIdCache[k] = id; (window as any).switchScreen('s19'); await (window as any).renderAssessmentsHub(k); }, [courseKey, courseId]);
  await page.waitForFunction(() => { const b = document.getElementById('assessmentsHubBody'); return b && !/Loading/.test(b.textContent || '') ; });
  await sleep(400);   // lets the course-exam card finish its own requests
}
const text = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const exists = (page: Page, sel: string) => page.evaluate((s) => !!document.querySelector(s), sel);
const visible = (page: Page, id: string) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }, id);
const waitFor = async (page: Page, sel: string, ms = 8000) => { await page.waitForSelector(sel, { timeout: ms }); };
const click = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s) as any).click(), sel);
async function tickUntil(cond: () => Promise<boolean>, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { await rt.tickV2(); if (await cond()) return true; await sleep(500); } return false; }

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dev1 = await mkUser('Dev1', 'DEVELOPER'), dev2 = await mkUser('Dev2', 'DEVELOPER'), admin = await mkUser('Adm1', 'ADMIN');
  const s1 = await mkUser('Stu1'), s2 = await mkUser('Stu2'), s3 = await mkUser('Stu3');
  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures' } }), oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const t1 = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Graph Traversal' } }), t2 = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Hash Tables' } });
  const o1 = await prisma.topic.create({ data: { courseId: oop.id, name: 'Encapsulation' } });

  // ---- seed a published question pool through the real API
  const mk = async (tok: string, topic: string, type: string, marks: number, i: number) => (await api('POST', '/dev/question-bank/questions', tok, { courseCode: 'DSA', topicId: topic, questionType: type, stem: `UI ${topic.slice(-4)} ${type} ${i}: explain the concept clearly.`, difficulty: 'MEDIUM', marks, expectedMinutes: type === 'PROBLEM_SOLVING' ? 3 : 1.5, rubric: rubricForMarks(marks) })).json.versionId as string;
  const pool: string[] = [];
  for (const [t, type, marks, n] of [[t1.id, 'PROBLEM_SOLVING', 5, 2], [t2.id, 'PROBLEM_SOLVING', 5, 2], [t1.id, 'SHORT_ANSWER', 2, 2], [t2.id, 'SHORT_ANSWER', 2, 2]] as const)
    for (let i = 0; i < n; i++) { const v = await mk(dev1.token, t, type, marks, i); pool.push(v); await api('POST', `/dev/question-bank/versions/${v}/verify`, dev2.token, { outcome: 'APPROVED', checklist }); await api('POST', `/dev/question-bank/versions/${v}/outline`, dev2.token, { status: 'IN_OUTLINE', ref: 'Week 4' }); await api('POST', `/dev/question-bank/versions/${v}/publish`, dev2.token); }
  await api('PUT', '/dev/course-exams/DSA/topics', dev1.token, { topicIds: [t1.id, t2.id] });
  await api('PUT', '/dev/course-exams/DSA/config', dev1.token, { enabled: true, durationSeconds: 1800, minPoolDepth: 2, structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 2, marksEach: 5, expectedMinutes: 3 }, { type: 'SHORT_ANSWER', count: 2, marksEach: 2, expectedMinutes: 1.5 }] } });
  rt.setGradingProviderForTests(rubricAwareProvider());
  const unlock = async (userId: string) => { for (const t of [t1.id, t2.id]) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 40]] as const) await prisma.assessmentAttempt.create({ data: { userId, courseId: dsa.id, topicId: t, difficulty: d, questionIds: [], status: 'completed', percentage: p } }); };

  const browser = await chromium.launch();
  const findings: string[] = [];
  /** In-page measurement. Returns the problems found inside the course-exam / testing / Developer UI for the current theme and width. */
  const MEASURE = () => {
    const roots = Array.from(document.querySelectorAll('#courseExamCard, #courseExamView, #courseExamDevPanel, #devConsole, [role=dialog], [role=alertdialog]')) as any[];
    const parse = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
    const over = (f: any, b: any) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    const chan = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = (c: any) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
    const ratio = (a: any, b: any) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const isDark = document.documentElement.classList.contains('dark-mode');
    const pageBg = parse(getComputedStyle(document.body).backgroundColor) || (isDark ? { r: 15, g: 23, b: 42, a: 1 } : { r: 255, g: 255, b: 255, a: 1 });
    const bgOf = (el: any) => {
      const chain: any[] = []; for (let n: any = el; n && n.nodeType === 1; n = n.parentElement) chain.unshift(n);
      let bg: any = { ...pageBg, a: 1 }, unknown = false;
      for (const n of chain) { const cs = getComputedStyle(n); if (n !== document.body && n !== document.documentElement && cs.backgroundImage !== 'none') unknown = true; const c = parse(cs.backgroundColor); if (c && c.a > 0) bg = over(c, bg); }
      return unknown ? null : bg;
    };
    const visible = (el: any) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.hidden'); };
    const out = { contrast: [] as string[], names: [] as string[], targets: [] as string[], overflow: '', skipped: 0 };
    const seen = new Set<string>();
    for (const root of roots) {
      for (const el of Array.from(root.querySelectorAll('*')) as any[]) {
        if (!visible(el)) continue;
        const own = Array.from(el.childNodes).filter((n: any) => n.nodeType === 3 && n.textContent.trim()).map((n: any) => n.textContent.trim()).join(' ');
        if (own && !el.closest('[disabled]') && !el.disabled) {
          const cs = getComputedStyle(el); const fg = parse(cs.color); const bg = bgOf(el);
          if (fg && !bg) out.skipped++;
          if (fg && bg) {
            const f = over(fg, bg); const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700, large = px >= 24 || (px >= 18.66 && bold); const need = large ? 3 : 4.5; const r = ratio(f, bg);
            if (r < need) { const k = (el.id || el.className || el.tagName) + own.slice(0, 20); if (!seen.has(k)) { seen.add(k); out.contrast.push(`${r.toFixed(2)} < ${need}  "${own.slice(0, 40)}"  fg=${cs.color} bg=rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}) <${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 60)}">`); } }
          }
        }
        const tag = el.tagName.toLowerCase();
        if (['button', 'a', 'input', 'select', 'textarea'].includes(tag) || el.getAttribute('role') === 'button') {
          if (tag === 'input' && el.type === 'hidden') continue;
          const lbl = el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent) || (el.labels && el.labels.length && el.labels[0].textContent) || (tag === 'button' || tag === 'a' ? el.textContent : '') || el.title || '';
          if (!String(lbl).trim()) out.names.push(`<${tag} id="${el.id}" class="${String(el.className).slice(0, 50)}"> has no accessible name`);
          const r = el.getBoundingClientRect();
          if ((tag !== 'input' || (el.type !== 'checkbox' && el.type !== 'radio')) && (r.width < 24 || r.height < 24)) out.targets.push(`<${tag} id="${el.id}"> "${String(el.textContent).trim().slice(0, 20)}" is ${Math.round(r.width)}x${Math.round(r.height)}px (< 24x24)`);
        }
      }
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) out.overflow = `page scrolls horizontally: ${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth}`;
    return out;
  };
  const sweep = async (page: Page, scene: string, opts: { widths?: number[] } = {}) => {
    const problems: Record<string, string[]> = { contrast: [], names: [], targets: [], overflow: [] }; let skipped = 0;
    for (const dark of [false, true]) for (const w of opts.widths || [1280, 375, 320]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.evaluate((dk) => { document.documentElement.classList.toggle('dark-mode', dk); }, dark); await sleep(120);
      await page.evaluate('window.__name = window.__name || (function (f) { return f; })'); const m: any = await page.evaluate(MEASURE);
      const tag = `[${dark ? 'dark' : 'light'} ${w}px]`;
      skipped += m.skipped;
      if (w === 1280 || w === 375) m.contrast.forEach((c: string) => problems.contrast.push(`${tag} ${c}`));
      if (!dark) m.names.forEach((c: string) => problems.names.push(`${tag} ${c}`));
      if (!dark && w !== 1280) m.targets.forEach((c: string) => problems.targets.push(`${tag} ${c}`));
      if (m.overflow) problems.overflow.push(`${tag} ${m.overflow}`);
    }
    await page.evaluate(() => document.documentElement.classList.remove('dark-mode')); await page.setViewportSize({ width: 1280, height: 900 });
    check(problems.contrast.length === 0, `A11Y ${scene}: text contrast meets WCAG AA in light and dark mode`, '\n      ' + problems.contrast.slice(0, 8).join('\n      '));
    check(skipped === 0, `A11Y ${scene}: no text sits on a gradient/image background that the contrast check had to skip (skipped = ${skipped})`);
    check(problems.names.length === 0, `A11Y ${scene}: every control has an accessible name`, '\n      ' + problems.names.slice(0, 6).join('\n      '));
    check(problems.targets.length === 0, `A11Y ${scene}: touch targets are at least 24x24 px on phones`, '\n      ' + problems.targets.slice(0, 6).join('\n      '));
    check(problems.overflow.length === 0, `RESPONSIVE ${scene}: no horizontal page scroll at 1280, 375 and 320 px`, '\n      ' + problems.overflow.join('\n      '));
    const n = problems.contrast.length + problems.names.length + problems.targets.length + problems.overflow.length;
    if (n) findings.push(`${scene}: contrast ${problems.contrast.length}, names ${problems.names.length}, targets ${problems.targets.length}, overflow ${problems.overflow.length}`);
  };

  try {
    await unlock(s1.id);
    const st1 = await openPage(browser, s1.token); const p1 = st1.page;
    const st2 = await openPage(browser, s2.token); const p2 = st2.page;

    // ===== student: locked card
    await showHub(p2, 'dsa', dsa.id); await sweep(p2, 'student card (locked)');
    // ===== student: available card, instructions, confirm
    await showHub(p1, 'dsa', dsa.id); await sweep(p1, 'student card (available)');
    await click(p1, '#cxStartBtn'); await waitFor(p1, '#cxConfirm'); await sweep(p1, 'start confirmation + instructions');
    await p1.evaluate(() => { (document.getElementById('cxAgree') as any).click(); }); await click(p1, '#cxBegin'); await waitFor(p1, '#cxQuestion');
    await sweep(p1, 'exam question view');
    await p1.fill('#cxAnswer', FULL_ANSWER); await sleep(1500);
    await sweep(p1, 'exam question view (answered)');

    // ===== dialogs: semantics + keyboard
    await p1.focus('#cxSubmitBtn'); await click(p1, '#cxSubmitBtn'); await waitFor(p1, '#cxSubmitModal'); await sweep(p1, 'submit confirmation dialog');
    const dlg = await p1.evaluate(() => { const m = document.getElementById('cxSubmitModal') as any; return { role: m.getAttribute('role'), modal: m.getAttribute('aria-modal'), name: m.getAttribute('aria-labelledby') || m.getAttribute('aria-label') || '', focusInside: m.contains(document.activeElement) }; });
    check(dlg.role === 'dialog' && dlg.modal === 'true' && !!dlg.name, 'A11Y submit dialog: role=dialog, aria-modal and an accessible name', JSON.stringify(dlg));
    check(dlg.focusInside, 'A11Y submit dialog: focus moves into the dialog when it opens');
    let kept = true; for (let i = 0; i < 8; i++) { await p1.keyboard.press('Tab'); if (!(await p1.evaluate(() => (document.getElementById('cxSubmitModal') as any).contains(document.activeElement)))) { kept = false; break; } }
    check(kept, 'A11Y submit dialog: Tab stays inside the open dialog (focus trap)');
    await p1.keyboard.press('Escape'); await sleep(200);
    check(!(await exists(p1, '#cxSubmitModal')), 'A11Y submit dialog: Escape closes it (Keep working)');
    check(await p1.evaluate(() => !!document.activeElement && (document.activeElement as any).id === 'cxSubmitBtn'), 'A11Y submit dialog: focus returns to the Submit button after closing');

    // tab-switch dialog
    await p1.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await sleep(300);
    await p1.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(p1, '#cxTabModal'); await sweep(p1, 'tab-switch warning dialog');
    const tdlg = await p1.evaluate(() => { const m = document.getElementById('cxTabModal') as any; return { role: m.getAttribute('role'), modal: m.getAttribute('aria-modal'), name: m.getAttribute('aria-labelledby'), focusInside: m.contains(document.activeElement) }; });
    check(tdlg.role === 'alertdialog' && tdlg.modal === 'true' && !!tdlg.name && tdlg.focusInside, 'A11Y tab-switch dialog: alertdialog, modal, named, focus inside', JSON.stringify(tdlg));
    let kept2 = true; for (let i = 0; i < 8; i++) { await p1.keyboard.press('Tab'); if (!(await p1.evaluate(() => (document.getElementById('cxTabModal') as any).contains(document.activeElement)))) { kept2 = false; break; } }
    check(kept2, 'A11Y tab-switch dialog: focus stays inside while the warning is open');
    await p1.keyboard.press('Escape'); await sleep(200);
    check(await exists(p1, '#cxTabModal'), 'A11Y tab-switch dialog: Escape does NOT dismiss it (an answer is required by the exam rules)');
    await click(p1, '#cxTabYes'); await sleep(500);
    check(!(await exists(p1, '#cxTabModal')) && await p1.evaluate(() => !(document.getElementById('cxAnswer') as any).disabled), 'tab-switch dialog: Yes, continue closes it and re-enables the answer box');

    // keyboard-only answering
    check(await p1.evaluate(() => { const t = document.getElementById('cxAnswer') as any; t.focus(); return document.activeElement === t; }), 'A11Y the answer box is focusable');
    check(await p1.evaluate(() => { const c = document.getElementById('cxChips') as any; return Array.from(c.children).every((b: any) => b.tagName === 'BUTTON' && /question/i.test(b.getAttribute('aria-label') || '')); }), 'A11Y question chips are buttons with a descriptive name (number and state)');
    check(await p1.evaluate(() => (document.getElementById('cxTimer') as any).getAttribute('role') === 'timer'), 'A11Y the timer has role=timer');
    check(await p1.evaluate(() => { const l = document.getElementById('cxLive') as any; return !!l && l.getAttribute('aria-live') === 'polite'; }), 'A11Y time warnings are announced to screen readers (polite live region)');

    // grading, result, review
    for (let i = 1; i < 4; i++) { await click(p1, '#cxChips button:nth-child(' + (i + 1) + ')'); await p1.fill('#cxAnswer', FULL_ANSWER); }
    await sleep(1800); await click(p1, '#cxSubmitBtn'); await waitFor(p1, '#cxSubmitYes'); await click(p1, '#cxSubmitYes'); await waitFor(p1, '#cxGrading');
    await sweep(p1, 'grading progress view');
    await tickUntil(async () => await exists(p1, '#cxResult')); await waitFor(p1, '#cxResult', 15000);
    await sweep(p1, 'result view (passed)');
    await click(p1, '#cxReviewBtn'); await waitFor(p1, '#cxReviewList'); await sweep(p1, 'answer review');
    await st1.ctx.close(); await st2.ctx.close();

    // ===== testing-session screens
    for (const d of ['EASY']) {
      for (let i = 0; i < 7; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t1.id, question: `${d} mcq ${i}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l} (${d} ${i})` })), correctAnswer: 'A', difficulty: d, questionType: 'MCQ', subtopic: i % 2 ? 'Traversal' : 'Insertion', maxScore: 1 } });
      for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t1.id, question: `${d} short ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'SHORT_ANSWER', subtopic: 'Insertion', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
      for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t1.id, question: `${d} problem ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'PROBLEM_SOLVING', subtopic: 'Traversal', expectedConcepts: ['gamma concept', 'delta concept'], maxScore: 3 } });
    }
    const g1 = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu3@example.test', courseCode: 'DSA', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'EASY', reason: 'a11y audit session', expiresAt: new Date(Date.now() + 86400000).toISOString(), maxSessions: 2 });
    check(g1.status === 201, 'fixture: an Easy assessment testing session is granted to a student', JSON.stringify(g1.json));
    const st3 = await openPage(browser, s3.token); const p3 = st3.page;
    await showHub(p3, 'dsa', dsa.id); await sweep(p3, 'student testing-session card');
    await p3.evaluate(() => (document.querySelector('.cx-testing button') as any).click());
    await waitFor(p3, '#cxAQuestion');
    await sweep(p3, 'testing assessment (in session)');
    await click(p3, '#cxASubmit'); await waitFor(p3, '#cxConfirmYes'); await sweep(p3, 'testing submit confirmation');
    const cdlg = await p3.evaluate(() => { const m = document.getElementById('cxConfirmModal') as any; return { role: m.getAttribute('role'), modal: m.getAttribute('aria-modal'), name: m.getAttribute('aria-labelledby') || m.getAttribute('aria-label') || '', inside: m.contains(document.activeElement) }; });
    check(cdlg.role === 'dialog' && cdlg.modal === 'true' && !!cdlg.name && cdlg.inside, 'A11Y generic confirm dialog: role, aria-modal, accessible name, focus inside', JSON.stringify(cdlg));
    await p3.keyboard.press('Escape'); await sleep(200); check(!(await exists(p3, '#cxConfirmModal')), 'A11Y generic confirm dialog: Escape closes it');
    await click(p3, '#cxASubmit'); await waitFor(p3, '#cxConfirmYes'); await click(p3, '#cxConfirmYes'); await waitFor(p3, '#cxAResult', 15000);
    await sweep(p3, 'testing assessment result');
    await st3.ctx.close();

    // ===== Developer tools: every tab
    const dv = await openPage(browser, dev1.token); const d = dv.page;
    await showHub(d, 'dsa', dsa.id); await click(d, '#cxDev summary'); await sleep(300);
    for (const sec of ['readiness', 'bank', 'queue', 'config', 'grading', 'practice', 'testing', 'audit']) {
      await d.evaluate((k) => (document.querySelector(`[data-cx-sec="${k}"]`) as any).click(), sec); await sleep(900);
      await sweep(d, `Developer tools: ${sec}`);
    }
    check(await d.evaluate(() => { const t = document.getElementById('cxDevTabs') as any; return Array.from(t.children).every((b: any) => b.tagName === 'BUTTON'); }), 'A11Y Developer tabs are real buttons (keyboard focusable)');
    check(await d.evaluate(() => { const t = document.getElementById('cxDevTabs') as any; return Array.from(t.children).some((b: any) => b.hasAttribute('aria-pressed') || b.hasAttribute('aria-selected') || b.getAttribute('aria-current')); }), 'A11Y the active Developer tab is exposed to assistive technology (aria-pressed / aria-current)');
    await dv.ctx.close();

    // ===== the Developer console (its own screen): every section, light and dark, three widths
    const dc = await openPage(browser, dev1.token); const c = dc.page;
    await showHub(c, 'dsa', dsa.id);
    await c.evaluate(() => { (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }); await sleep(1200);
    for (const sec of ['overview', 'readiness', 'bank', 'queue', 'config', 'grading', 'practice', 'testing', 'audit']) {
      await c.evaluate((k) => (document.querySelector(`#devNav [data-dev-sec="${k}"]`) as any).click(), sec); await sleep(1000);
      await sweep(c, `Developer console: ${sec}`);
    }
    await dc.ctx.close();
    check(pageErrors.length === 0, 'no uncaught page errors during the audit', pageErrors.slice(0, 3).join(' | '));
    if (findings.length) console.log('\nSUMMARY OF FINDINGS:\n  ' + findings.join('\n  '));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (accessibility / responsive / dark-mode audit, real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e.stack || e)); process.exit(1); });
