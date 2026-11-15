/**
 * LEARNSIGHT REACT, FINAL STAGE B (extended in Day 1 / Phase 3): visual and accessibility sweep of EVERY screen (real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`).
 * Real data is created through the real API (diagnostic, practice, follow-up, Easy / Medium / Hard, a passed Final Test, a testing grant), then each
 * screen is opened at 360 / 390 / 768 / 1280 / 1440 px in light AND dark mode and checked for: horizontal overflow (page and individual elements), WCAG AA text
 * contrast, layout shift (CLS), an accessible name on every button / link / field, a real label on every form control, one h1 and no skipped heading level,
 * touch targets of at least 24 x 24 px on phones, a visible keyboard focus indicator (Tab through the first controls), internal links that point at a real
 * route, uncaught errors and console errors. LS_VIEWPORTS=desktop,mobile limits the run to those viewport names. Screenshots are
 * written when LS_SHOTS is set. AI endpoints are mocked in the browser; server grading uses a fake Groq host (anything else throws).
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactStageBVisual.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
process.env.API_PER_USER_PER_MIN = '100000'; process.env.GROQ_BREAKER_FAILURES = '100000'; process.env.AI_RATE_PER_USER_PER_MIN = '1000';
process.env.FINAL_TEST_SOURCE = 'legacy'; process.env.FINAL_TEST_DURATION_MODE = 'fixed';
delete process.env.FINAL_TEST_GRADING_PROVIDER; delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;

const calls = { ai: 0, gemini: 0, other: [] as string[] };
const jres = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('https://groq.mock/')) { calls.ai++; let mx = 1; try { mx = JSON.parse(JSON.parse(String(init?.body)).messages.find((m: any) => m.role === 'user').content).maxScore || 1; } catch { /* default */ } return jres(200, { choices: [{ message: { content: JSON.stringify({ earnedScore: mx, matchedConcepts: [], feedback: 'Covers the main idea.' }) }, finish_reason: 'stop' }] }); }
  if (u.startsWith('https://gemini.mock/')) { calls.gemini++; return jres(500, {}); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

import http from 'http';
import fs from 'fs';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { CONTRAST_JS, DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword, signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');

declare const document: any; declare const window: any; declare const location: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-StageB-2026!';
const SHOTS = process.env.LS_SHOTS;
// every React route pattern (from src/app/App.tsx): an internal link must match one of them
const ROUTES = [/^\/$/, /^\/login$/, /^\/materials$/, /^\/courses$/, /^\/courses\/[^/]+$/, /^\/course$/, /^\/progress$/, /^\/profile$/, /^\/welcome$/, /^\/onboarding\/(courses|diagnostic|ready)$/, /^\/diagnostic(\/[^/]+)?$/, /^\/diagnostic\/[^/]+\/result$/, /^\/gaps$/, /^\/study-plan$/, /^\/practice\/[^/]+$/, /^\/follow-up(\/[^/]+)?$/, /^\/follow-up\/[^/]+\/result$/, /^\/assessments$/, /^\/assessments\/[^/]+$/, /^\/final-test\/[^/]+$/, /^\/final-test\/[^/]+\/review$/, /^\/testing\/assessment\/[^/]+$/, /^\/dev$/, /^\/dev\/exam\/[^/]+\/[^/]+$/];

const A11Y_JS = `(function () {
  var bad = [];
  function visible(e) { var r = e.getBoundingClientRect(); var s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; }
  function name(e) {
    if (e.getAttribute('aria-label')) return e.getAttribute('aria-label');
    var lb = e.getAttribute('aria-labelledby'); if (lb) { var t = lb.split(' ').map(function (i) { var x = document.getElementById(i); return x ? x.textContent : ''; }).join(' ').trim(); if (t) return t; }
    if ((e.textContent || '').trim()) return e.textContent.trim();
    if (e.title) return e.title;
    if (e.id) { var l = document.querySelector('label[for="' + e.id + '"]'); if (l && l.textContent.trim()) return l.textContent.trim(); }
    if (e.closest('label') && e.closest('label').textContent.trim()) return e.closest('label').textContent.trim();
    var img = e.querySelector('img[alt]'); if (img && img.alt) return img.alt;
    return '';
  }
  document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=radio], [role=tab]').forEach(function (e) {
    if (!visible(e)) return;
    if (!name(e) && !(e.placeholder && e.tagName !== 'BUTTON')) bad.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' "' + (e.outerHTML || '').slice(0, 70) + '"');
  });
  document.querySelectorAll('img').forEach(function (i) { if (visible(i) && i.getAttribute('alt') === null) bad.push('img without alt ' + (i.src || '').slice(0, 40)); });
  var hrefs = Array.from(document.querySelectorAll('a[href^="/"]')).map(function (a) { return a.getAttribute('href').split('?')[0].split('#')[0]; });
  return { bad: bad, hrefs: Array.from(new Set(hrefs)), heading: !!document.querySelector('h1, [role=heading]') };
})()`;

const STRUCT_JS = `(function () {
  function visible(e) { var r = e.getBoundingClientRect(); var s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > 0; }
  function inScroller(e) { for (var p = e.parentElement; p && p !== document.body; p = p.parentElement) { var o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') && p.getBoundingClientRect().width <= window.innerWidth + 1) return true; } return false; }
  var out = { h1: 0, skips: [], unlabelled: [], offscreen: [], small: [] };
  var hs = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).filter(visible || function () { return true; });
  out.h1 = hs.filter(function (h) { return h.tagName === 'H1'; }).length;
  var prev = 0; hs.forEach(function (h) { var l = Number(h.tagName[1]); if (prev && l > prev + 1) out.skips.push('h' + prev + ' -> h' + l + ' "' + h.textContent.trim().slice(0, 30) + '"'); prev = l; });
  document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea').forEach(function (e) {
    if (!visible(e)) return;
    var ok = e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e.id && document.querySelector('label[for="' + e.id + '"]')) || e.closest('label');
    if (!ok) out.unlabelled.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' [' + (e.getAttribute('type') || '') + '] ' + (e.placeholder || '').slice(0, 30));
  });
  var W = window.innerWidth;
  document.querySelectorAll('body *').forEach(function (e) {
    if (e.closest('[aria-hidden=true],.sr-only,.ls-ai-fab') || !visible(e)) return;
    var r = e.getBoundingClientRect(); if (r.right > W + 1 && !inScroller(e)) out.offscreen.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className).slice(0, 30) + ' right=' + Math.round(r.right));
  });
  if (W <= 500) document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=radio], [role=checkbox]').forEach(function (e) {
    if (!visible(e) || e.disabled || e.closest('.sr-only')) return;
    var r = e.getBoundingClientRect(); if (r.width >= 24 && r.height >= 24) return;
    if (e.tagName === 'A' && e.closest('p, li, span.contents') && getComputedStyle(e).display === 'inline') return;   // a link inside a sentence is exempt (WCAG 2.5.8)
    if (e.tagName === 'INPUT' && (e.type === 'checkbox' || e.type === 'radio') && e.closest('label')) return;       // the whole label is the target
    out.small.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20) + '"');
  });
  return out;
})()`;
const FOCUS_JS = `(function () {
  var e = document.activeElement; if (!e || e === document.body) return 'none';
  var s = getComputedStyle(e); var outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0; var shadow = s.boxShadow && s.boxShadow !== 'none';
  return outline || shadow ? 'ok' : ((e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT') && /ring|border/.test(String(e.className)) ? 'ok' : e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' "' + (e.textContent || '').trim().slice(0, 24) + '"');
})()`;

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const apiAs = async (token: string, method: string, p: string, body?: unknown) => { const r = await fetch(`${kit.realBase}/api${p}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) }); let json: any = null; try { json = await r.json(); } catch { /* empty */ } return { status: r.status, json }; };

  // ---------------------------------------------------------------- data
  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms', description: 'Core data structures and algorithm analysis.' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming', description: 'Classes, objects and design.' } });
  const LL = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  const ST = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Stack' } });
  await prisma.topic.create({ data: { courseId: dsa.id, name: 'Queue' } });
  await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: LL.id, title: 'Linked List playlist', type: 'PLAYLIST', url: 'https://www.youtube.com/playlist?list=PLx', difficulty: 'EASY', sortOrder: 1, language: 'EN' } as any });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: LL.id, title: 'Linked List notes', type: 'ARTICLE', url: 'https://example.edu/ll', difficulty: 'EASY', sortOrder: 2 } as any });
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  const dq = (course: any, topic: any, id: string) => prisma.diagnosticQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${id}: which one is right?`, optionA: `${id} right`, optionB: `${id} wrong 1`, optionC: `${id} wrong 2`, optionD: `${id} wrong 3`, correctAnswer: 'A' } });
  for (const [t, id] of [[LL, 'L1'], [LL, 'L2'], [ST, 'S1'], [ST, 'S2']] as const) await dq(dsa, t, id);
  const pq = (data: any) => prisma.practiceQuestion.create({ data: { courseId: dsa.id, options: [], correctAnswer: '', ...data } as any });
  for (let i = 1; i <= 5; i++) await pq({ topicId: LL.id, question: `P${i}: which one is right?`, options: opts(`P${i}`), correctAnswer: 'A', explanation: `P${i} explained.`, difficulty: 'MEDIUM' });
  for (let i = 1; i <= 2; i++) await pq({ topicId: LL.id, question: `F${i}: which one is right?`, options: opts(`F${i}`), correctAnswer: 'A', isFollowUp: true });
  const bank = async (topic: any, diff: string, mcq: number, sa: number, ps: number) => {
    for (let i = 1; i <= mcq; i++) await pq({ topicId: topic.id, question: `${diff[0]}${topic.name[0]}${i}: which one is right?`, options: opts(`${diff[0]}${topic.name[0]}${i}`), correctAnswer: 'A', explanation: `Explained ${i}.`, difficulty: diff, subtopic: i % 2 ? 'Insertion' : 'Deletion', questionType: 'MCQ', maxScore: 1 });
    for (let i = 1; i <= sa; i++) await pq({ topicId: topic.id, question: `${diff[0]}SA${i}: explain how nodes are linked.`, difficulty: diff, subtopic: 'Traversal', questionType: 'SHORT_ANSWER', maxScore: 2, expectedConcepts: ['pointer', 'node'], explanation: 'Model explanation.' });
    for (let i = 1; i <= ps; i++) await pq({ topicId: topic.id, question: `${diff[0]}PS${i}: trace the list operations step by step.`, difficulty: diff, subtopic: 'Traversal', questionType: 'PROBLEM_SOLVING', maxScore: 2, expectedConcepts: ['pointer', 'node'] });
  };
  await bank(LL, 'EASY', 10, 2, 2); await bank(LL, 'MEDIUM', 10, 0, 0); await bank(LL, 'HARD', 10, 0, 0); await bank(ST, 'HARD', 10, 0, 0); await bank(ST, 'MEDIUM', 10, 0, 0);
  await prisma.examConfig.create({ data: { topicId: LL.id, durationSeconds: 1800, passPercentage: 50, distribution: { MCQ: 4, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } });
  const mk = async (name: string, email: string, sid: string, role?: 'DEVELOPER' | 'ADMIN') => { const u = await prisma.user.create({ data: { name, email, studentId: sid, passwordHash: await hashPassword(PASSWORD) } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role } }); return { ...u, token: signToken({ userId: u.id, email }) }; };
  const stu = await mk('Nafisa Karim', 'nafisa@example.test', '0112310010'); const dev = await mk('Dev One', 'dev1@example.test', 'DEV-1', 'DEVELOPER'); const adm = await mk('Admin One', 'admin1@example.test', 'ADM-1', 'ADMIN');
  const T = stu.token;

  // ---------------------------------------------------------------- real learning history through the real API
  const dqs = (await apiAs(T, 'GET', `/courses/${dsa.id}/diagnostic`)).json as any[];
  const diag = await apiAs(T, 'POST', '/diagnostic/submit', { courseId: dsa.id, answers: dqs.map((q) => ({ questionId: q.id, selectedAnswer: /^L/.test(q.question) ? 'B' : 'A' })) });
  await apiAs(T, 'POST', '/learning-path/generate', { courseId: dsa.id });
  const pr = (await apiAs(T, 'GET', `/topics/${LL.id}/practice/next?count=5`)).json;
  await apiAs(T, 'POST', '/practice/submit', { courseId: dsa.id, topicId: LL.id, answers: pr.questions.map((q: any, i: number) => ({ questionId: q.id, selectedAnswer: i % 2 ? q.correctAnswer : 'B' })) });
  const fu = (await apiAs(T, 'GET', `/courses/${dsa.id}/follow-up`)).json as any[];
  await apiAs(T, 'POST', '/follow-up/submit', { courseId: dsa.id, answers: fu.map((q) => ({ questionId: q.id, selectedAnswer: 'A' })) });
  const answerAll = (qs: any[]) => qs.map((q) => (q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: (q.options.find((o: any) => /right$/.test(o.text)) || q.options[0]).letter } : { questionId: q.id, answerText: 'Each node keeps a pointer to the next node.' }));
  const attempts: Record<string, string> = {};
  for (const d of ['EASY', 'MEDIUM', 'HARD']) {
    const s = await apiAs(T, 'POST', `/topics/${LL.id}/assessment/start`, { difficulty: d });
    if (!s.json.questions) throw new Error(`assessment ${d} start failed: ${s.status} ${JSON.stringify(s.json).slice(0, 200)}`);
    const r = await apiAs(T, 'POST', `/assessment-attempts/${s.json.attemptId}/submit`, { answers: answerAll(s.json.questions) });
    attempts[d] = s.json.attemptId; if (r.status !== 200) console.log('assessment', d, r.status, JSON.stringify(r.json).slice(0, 120));
  }
  const ex = await apiAs(T, 'POST', `/topics/${LL.id}/exam/start`, {});
  for (const q of ex.json.questions || []) { const a = q.questionType === 'MCQ' ? { selectedAnswer: (q.options.find((o: any) => /right$/.test(o.text)) || q.options[0]).letter } : { answerText: 'Each node keeps a pointer to the next node.' }; await apiAs(T, 'PUT', `/exam-attempts/${ex.json.attemptId}/answer`, { questionId: q.id, rev: Date.now(), ...a }); }
  const exSub = await apiAs(T, 'POST', `/exam-attempts/${ex.json.attemptId}/submit`, {});
  const examId = ex.json.attemptId;
  check(diag.status === 200 && Object.keys(attempts).length === 3 && exSub.status === 200 && (await prisma.examAttempt.findUnique({ where: { id: examId } }))!.passed === true, 'SETUP: a real learning history (diagnostic, practice, follow-up, Easy / Medium / Hard, a passed Final Test) was created through the API', `${diag.status} ${exSub.status}`);
  const grant = await apiAs(dev.token, 'POST', '/dev/testing-overrides', { studentId: stu.id, courseCode: 'DSA', scopeType: 'TOPIC_ASSESSMENT', topicId: ST.id, difficulty: 'HARD', reason: 'Checking the Hard level visually', expiresAt: new Date(Date.now() + 3 * 86400000).toISOString(), maxSessions: 2 });
  const grantF = await apiAs(dev.token, 'POST', '/dev/testing-overrides', { studentId: stu.id, courseCode: 'DSA', scopeType: 'TOPIC_FINAL', topicId: ST.id, reason: 'Checking the Final Test visually', expiresAt: new Date(Date.now() + 3 * 86400000).toISOString(), maxSessions: 1 });
  check(grant.status === 201 && grantF.status === 201, 'SETUP: testing grants created by a Developer');
  // a finished testing attempt for the result screen
  const ts = await apiAs(T, 'POST', `/testing-assessments/${grant.json.id ?? grant.json.overrideId}/start`);
  await apiAs(T, 'POST', `/testing-assessment-attempts/${ts.json.attemptId}/submit`, { answers: answerAll(ts.json.questions) });
  const testingOv = grant.json.id ?? grant.json.overrideId;
  // a second grant so the testing-start screen is also available
  await apiAs(dev.token, 'POST', '/dev/testing-overrides', { studentId: stu.id, courseCode: 'DSA', scopeType: 'TOPIC_ASSESSMENT', topicId: ST.id, difficulty: 'MEDIUM', reason: 'Checking the Medium level visually', expiresAt: new Date(Date.now() + 3 * 86400000).toISOString(), maxSessions: 1 });
  const ovRows = await prisma.$queryRawUnsafe(`SELECT id FROM "TestingOverride" WHERE difficulty='MEDIUM' AND "studentId"=$1`, stu.id) as any[];
  // a small verified + published bank and a matching course-exam configuration, so the Developer practice run can start
  const checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
  for (const type of ['PROBLEM_SOLVING', 'SHORT_ANSWER']) {
    const r = await apiAs(dev.token, 'POST', '/dev/question-bank/questions', { courseCode: 'DSA', topicId: LL.id, subtopic: 'Traversal', questionType: type, stem: `Bank ${type}: explain how a list links its nodes.`, difficulty: 'MEDIUM', marks: 2, expectedMinutes: 2, rubric: [{ id: 'c1', text: 'pointer to next', marks: 1 }, { id: 'c2', text: 'node holds data', marks: 1 }] });
    await apiAs(adm.token, 'POST', `/dev/question-bank/versions/${r.json.versionId}/verify`, { outcome: 'APPROVED', checklist });
    await apiAs(adm.token, 'POST', `/dev/question-bank/versions/${r.json.versionId}/outline`, { status: 'IN_OUTLINE', ref: 'Week 2' });
    await apiAs(adm.token, 'POST', `/dev/question-bank/versions/${r.json.versionId}/publish`, {});
  }
  await apiAs(dev.token, 'PUT', '/dev/course-exams/DSA/config', { enabled: true, durationSeconds: 1800, passPercentage: 50, maxAttempts: 3, cooldownHours: 0, minPoolDepth: 1, structure: { sections: [{ type: 'PROBLEM_SOLVING', label: 'Problem solving', count: 1, marksEach: 2, expectedMinutes: 2 }, { type: 'SHORT_ANSWER', label: 'Short theory', count: 1, marksEach: 2, expectedMinutes: 2 }] } });
  await apiAs(dev.token, 'PUT', '/dev/course-exams/DSA/topics', { topicIds: [LL.id] });
  const examAttemptOfDev = await apiAs(dev.token, 'POST', '/dev/course-exams/DSA/practice', {});
  check(examAttemptOfDev.status === 201 || examAttemptOfDev.status === 200, 'SETUP: the Developer practice run started', `${examAttemptOfDev.status} ${JSON.stringify(examAttemptOfDev.json).slice(0, 120)}`);

  // ---------------------------------------------------------------- the sweep
  type Screen = { name: string; path: string; ready: string; role?: 'student' | 'developer' | 'admin'; act?: (p: Page) => Promise<void> };
  const startQuiz = (level: string) => async (p: Page) => { await p.click(`[data-level=${level}] button`); await p.waitForSelector('[data-testid=assess-quiz]'); };
  const screens: Screen[] = [
    { name: 'dashboard', path: '/', ready: '#dashGreeting' },
    { name: 'materials', path: '/materials?course=dsa', ready: '[data-mat-id]' },
    { name: 'my-courses', path: '/courses', ready: 'main a[href^="/courses/"]' },
    { name: 'course', path: '/courses/dsa', ready: '#adaptiveCard' },
    { name: 'progress', path: '/progress?course=dsa', ready: 'main h1' },
    { name: 'profile', path: '/profile', ready: 'main h1' },
    { name: 'welcome', path: '/welcome', ready: '[data-testid=welcome]' },
    { name: 'onboarding-courses', path: '/onboarding/courses', ready: '[data-testid=choose-courses]' },
    { name: 'diagnostic-intro', path: '/diagnostic/dsa', ready: '[data-testid=diag-intro]' },
    { name: 'diagnostic-quiz', path: '/diagnostic/dsa?start=1', ready: '[data-testid=diag-quiz]' },
    { name: 'gaps', path: '/gaps?course=dsa', ready: '#gapsList' },
    { name: 'study-plan', path: '/study-plan?course=dsa', ready: '#planContent' },
    { name: 'practice', path: `/practice/${LL.id}?course=dsa`, ready: '[data-testid=practice-quiz]' },
    { name: 'follow-up', path: '/follow-up/dsa', ready: '[data-testid=followup-quiz]' },
    { name: 'assessments-hub', path: '/assessments?course=dsa', ready: '[data-topic-row="Linked List"]' },
    { name: 'assessment-levels', path: `/assessments/${LL.id}?course=dsa`, ready: '[data-testid=final-test-card][data-state]' },
    { name: 'assessment-quiz', path: `/assessments/${ST.id}?course=dsa`, ready: '[data-testing-level=HARD]', act: async (p) => { await p.click('[data-testing-start=HARD]'); await p.waitForSelector('[data-testid=testing-quiz]'); } },
    { name: 'assessment-result', path: `/assessments/${LL.id}?course=dsa&attempt=${attempts.EASY}`, ready: '[data-testid=assess-review]' },
    { name: 'final-test-result', path: `/final-test/${examId}?course=dsa`, ready: '[data-testid=ft-result]' },
    { name: 'final-test-review', path: `/final-test/${examId}/review?course=dsa`, ready: '[data-testid=ft-review]' },
    { name: 'testing-start', path: `/testing/assessment/${ovRows[0].id}?course=dsa`, ready: '[data-testid=testing-quiz]' },
    { name: 'not-found', path: '/no-such-page', ready: 'main h1' },
    { name: 'dev-overview', path: '/dev?section=overview&course=dsa', ready: '#devOverviewCards', role: 'developer' },
    { name: 'dev-bank', path: '/dev?section=bank&course=dsa', ready: '#cxQList', role: 'developer' },
    { name: 'dev-readiness', path: '/dev?section=readiness&course=dsa', ready: '#cxTopicMatrix', role: 'developer' },
    { name: 'dev-config', path: '/dev?section=config&course=dsa', ready: '#cxCfg', role: 'developer' },
    { name: 'dev-grading', path: '/dev?section=grading&course=dsa', ready: '#cxGradingStats', role: 'developer' },
    { name: 'dev-ftreview', path: '/dev?section=ftreview&course=dsa', ready: '#ftReviewList', role: 'developer' },
    { name: 'dev-practice', path: '/dev?section=practice&course=dsa', ready: '#cxPracticeBox', role: 'developer' },
    { name: 'dev-testing', path: '/dev?section=testing&course=dsa', ready: '#tdMonBody', role: 'developer' },
    { name: 'dev-audit', path: '/dev?section=audit&course=dsa', ready: '#cxAuditOut', role: 'admin' },
    { name: 'dev-exam-runner', path: `/dev/exam/practice/${examAttemptOfDev.json.attemptId ?? examAttemptOfDev.json.id}?course=dsa`, ready: '[data-testid=cx-exam], [data-testid=cx-grading]', role: 'developer' },
  ];
  void ts; void testingOv;

  const browser = await launchBrowser();
  const rows: string[] = [];
  const unknownLinks = new Set<string>(); const consoleErrors: string[] = [];
  try {
    const only = (process.env.LS_VIEWPORTS || '').split(',').filter(Boolean);
    for (const vp of [{ n: 'mobile-s', width: 360, height: 800 }, { n: 'mobile', width: 390, height: 844 }, { n: 'tablet', width: 768, height: 1024 }, { n: 'desktop', width: 1280, height: 800 }, { n: 'wide', width: 1440, height: 900 }].filter((v) => !only.length || only.includes(v.n))) {
      const emails: Record<string, string> = { student: stu.email, developer: dev.email, admin: adm.email };
      const sessions: Record<string, { ctx: any; page: Page }> = {};
      for (const role of ['student', 'developer', 'admin']) {
        const s = await openApp(browser, vp);
        await s.page.addInitScript(`window.__cls = 0; try { new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (!e.hadRecentInput) window.__cls += e.value; }); }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}`);
        s.page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon|fonts\.g/i.test(m.text())) consoleErrors.push(`${vp.n} ${role}: ${m.text().slice(0, 140)}`); });
        await s.page.waitForSelector('#loginEmail'); await s.page.fill('#loginEmail', emails[role]); await s.page.fill('#loginPassword', PASSWORD); await s.page.click('button[type=submit]');
        await s.page.waitForFunction(() => location.pathname !== '/login', null, { timeout: 15000 }); await sleep(500);
        sessions[role] = s;
      }
      for (const dark of [false, true]) {
        for (const role of ['student', 'developer', 'admin']) {
          const { page } = sessions[role];
          const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark-mode'));
          if (isDark !== dark) { await page.click('#themeToggle'); await sleep(500); }
        }
        for (const s of screens) {
          const { page } = sessions[s.role || 'student'];
          const mode = dark ? 'dark' : 'light'; const tag = `${vp.n} ${mode} ${s.name}`;
          try {
            await page.goto('http://app.test' + s.path, { waitUntil: 'domcontentloaded' });
            await page.waitForSelector(s.ready, { timeout: 15000 }); if (s.act) await s.act(page);
            await sleep(900);
          } catch (e) {
            // diagnostic only: record what the page DID show, so a timeout can be explained instead of guessed
            const shown = await page.evaluate(() => `${location.pathname} | ${(document.querySelector('[data-testid]') as any)?.getAttribute('data-testid') ?? 'no testid'} | ${(document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 220)}`).catch(() => 'page unavailable');
            check(false, `${tag}: opens`, `${String(e).split('\n')[0]} || PAGE SHOWED: ${shown}`); continue;
          }
          const ov = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
          const c = await page.evaluate(CONTRAST_JS) as { bad: string[] };
          const cls = await page.evaluate(() => window.__cls || 0);
          const a = await page.evaluate(A11Y_JS) as { bad: string[]; hrefs: string[]; heading: boolean };
          a.hrefs.filter((h) => !ROUTES.some((r) => r.test(h))).forEach((h) => unknownLinks.add(`${s.name}: ${h}`));
          const ok = ov <= 1 && c.bad.length === 0 && cls < 0.25 && a.bad.length === 0 && a.heading;
          rows.push(`${tag.padEnd(46)} overflow=${ov} contrast=${c.bad.length} cls=${cls.toFixed(3)} a11y=${a.bad.length} ${ok ? 'OK' : 'ISSUE'}`);
          check(ov <= 1, `${tag}: no horizontal overflow`, `overflow ${ov}px`);
          check(c.bad.length === 0, `${tag}: text contrast meets WCAG AA`, c.bad.slice(0, 3).join(' | '));
          check(cls < 0.25, `${tag}: no significant layout shift`, `CLS ${cls.toFixed(3)}`);
          check(a.bad.length === 0, `${tag}: every control has an accessible name`, a.bad.slice(0, 3).join(' | '));
          check(a.heading, `${tag}: the screen has a heading`);
          const st = await page.evaluate(STRUCT_JS) as { h1: number; skips: string[]; unlabelled: string[]; offscreen: string[]; small: string[] };
          check(st.h1 === 1, `${tag}: exactly one h1`, `h1 count ${st.h1}`);
          check(st.skips.length === 0, `${tag}: no skipped heading level`, st.skips.slice(0, 3).join(' | '));
          check(st.unlabelled.length === 0, `${tag}: every form control has a real label`, st.unlabelled.slice(0, 3).join(' | '));
          check(st.offscreen.length === 0, `${tag}: no element sticks out of the viewport`, st.offscreen.slice(0, 3).join(' | '));
          if (vp.width <= 500) check(st.small.length === 0, `${tag}: touch targets are at least 24 x 24 px`, st.small.slice(0, 4).join(' | '));
          if (!dark && (vp.n === 'desktop' || vp.n === 'mobile-s')) {   // keyboard: Tab through the first controls, each must show a focus indicator
            await page.evaluate(() => (document.activeElement as any)?.blur?.()); const noRing: string[] = [];
            for (let i = 0; i < 24; i++) { await page.keyboard.press('Tab'); const r = await page.evaluate(FOCUS_JS) as string; if (r !== 'ok' && r !== 'none') noRing.push(r); }
            check(noRing.length === 0, `${tag}: keyboard focus is visible on the first 24 tab stops`, [...new Set(noRing)].slice(0, 3).join(' | '));
          }
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/sb-${vp.n}-${mode}-${s.name}.png`, fullPage: true });
        }
      }
      for (const k of Object.keys(sessions)) await sessions[k].ctx.close();
    }
    check(unknownLinks.size === 0, 'LINKS: every internal link on every screen points at a real route', [...unknownLinks].slice(0, 5).join(' | '));
    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors in the whole sweep', kit.pageErrors.slice(0, 3).join(' | '));
    check(consoleErrors.length === 0, 'no console errors in the whole sweep', consoleErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK (browser): nothing but the (blocked) web-font host was contacted');
    check(calls.other.length === 0 && calls.gemini === 0, 'NETWORK (server): no real host and no Gemini call; written answers went only to the fake Groq host', calls.other.slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
    if (process.env.SWEEP_TABLE) fs.writeFileSync(process.env.SWEEP_TABLE, rows.join('\n') + '\n');
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Stage B visual sweep: ${screens.length} screens x ${process.env.LS_VIEWPORTS ? process.env.LS_VIEWPORTS.split(',').length : 5} viewports x 2 themes; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
