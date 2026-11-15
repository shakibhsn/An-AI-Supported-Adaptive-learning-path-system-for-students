/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/courses', () => ({ useCourses: () => ({ courses: [], loading: false, error: null, reload: () => undefined }) }));
import CourseExamRunner from '@/features/admin/exam-runner/CourseExamRunner';

/**
 * Hardening regression: the Developer exam runner reports "left / returned to the exam tab" to the server. A request cancelled by a navigation or a
 * dropped connection (status 0) must be retried a few times with the SAME event id, must never throw or leave an unhandled rejection, and when it still
 * cannot be delivered the screen must SAY so (not hide it). A normal delivery must be unchanged.
 */
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;

let root: Root; let host: HTMLElement;
const visits: { state: string; eventId: string }[] = [];
let visibilityScript: ('cancel' | 'ok')[] = [];
const unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => { unhandled.push(e); };

function installFetch() {
  (globalThis as any).fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('/visibility')) {
      const b = JSON.parse(String(init?.body));
      visits.push({ state: b.state, eventId: b.eventId });
      const step = visibilityScript.shift() ?? 'ok';
      if (step === 'cancel') throw new TypeError('Load failed');                       // what a cancelled / dropped request looks like
      return new Response(JSON.stringify({ submitted: false, tab: { confirmationRequired: false } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (/\/final-exam-attempts\/[^/]+$/.test(u)) {
      return new Response(JSON.stringify({ status: 'in_progress', rev: 0, remainingMs: 3_600_000, questions: [{ id: 'q1', versionId: 'v1', type: 'SHORT_ANSWER', marks: 2, label: 'VERIFIED', stem: 'Explain a stack.', topicId: 't1' }], savedAnswers: {}, tab: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
}
const setVisibility = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};
const text = () => host.textContent || '';

beforeEach(async () => {
  visits.length = 0; unhandled.length = 0;
  localStorage.setItem('adaptive_learning_path_token', 'test-token');
  installFetch();
  process.on('unhandledRejection', onUnhandled);
  // the tab-change listener is attached by a React effect AFTER the exam renders: wait for the listener itself, not for the text, before hiding the tab
  const listen = vi.spyOn(document, 'addEventListener');
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  root.render(createElement(MemoryRouter, { initialEntries: ['/dev/exam/practice/att1?course=dsa'] }, createElement(Routes, null, createElement(Route, { path: '/dev/exam/:mode/:attemptId', element: createElement(CourseExamRunner) }))));
  await vi.waitFor(() => expect(text()).toContain('All answers saved'), { timeout: 5000 });
  await vi.waitFor(() => expect(listen.mock.calls.some((c) => c[0] === 'visibilitychange')).toBe(true), { timeout: 5000 });
});
afterEach(() => { root.unmount(); host.remove(); process.off('unhandledRejection', onUnhandled); vi.restoreAllMocks(); });

describe('Developer exam runner: tab-visibility report (hardening regression)', () => {
  it('a normal delivery is unchanged: one request, no error text', async () => {
    visibilityScript = ['ok'];
    setVisibility('hidden');
    await vi.waitFor(() => expect(visits.length).toBe(1), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(visits).toHaveLength(1);
    expect(visits[0].state).toBe('hidden');
    expect(text()).not.toContain('Could not report');
    expect(unhandled).toEqual([]);
  });

  it('a cancelled request is retried with the SAME event id and then succeeds, with nothing unhandled and no error shown', async () => {
    visibilityScript = ['cancel', 'cancel', 'ok'];
    setVisibility('hidden');
    await vi.waitFor(() => expect(visits.length).toBe(3), { timeout: 8000 });
    expect(new Set(visits.map((v) => v.eventId)).size).toBe(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(text()).not.toContain('Could not report');
    expect(unhandled).toEqual([]);
  }, 15000);

  it('when every attempt is cancelled the screen says so (4 attempts, one event id), and nothing is left unhandled', async () => {
    visibilityScript = ['cancel', 'cancel', 'cancel', 'cancel'];
    setVisibility('hidden');
    await vi.waitFor(() => expect(text()).toContain('Could not report that you left or returned to the exam tab'), { timeout: 12000 });
    expect(visits).toHaveLength(4);
    expect(new Set(visits.map((v) => v.eventId)).size).toBe(1);
    expect(unhandled).toEqual([]);
  }, 20000);
});
