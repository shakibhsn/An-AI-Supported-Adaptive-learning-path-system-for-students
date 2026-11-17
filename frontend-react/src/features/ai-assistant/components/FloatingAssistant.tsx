import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Gauge, Send, Sparkles, Target, X } from 'lucide-react';
import { appConfig } from '@/config/app';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { useAuth } from '@/features/auth';
import { useAssistantTarget } from '@/features/ai-assistant/AssistantContext';
import { EXPLAIN_STYLES, QUICK_PROMPTS, type ExplainStyle, type QuickPrompt } from '@/features/ai-assistant/utils/prompts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { ChatReply, Course, GapsResponse } from '@/types/api';
import { assistantApi } from '@/features/ai-assistant/services/assistantApi';
import { learnerApi } from '@/services/api/learnerApi';

interface Message { id: number; role: 'user' | 'ai' | 'error'; text: string; fallback?: boolean; continueId?: string }
/** 'all' or a course code that has quick prompts: the filters come from the prompt data, so no course is hard-coded here. */
type Filter = string;
const FILTERS: Filter[] = ['all', ...new Set(QUICK_PROMPTS.map((p) => p.course))];

/**
 * The existing LearnSight AI Assistant as a floating panel: the same backend endpoint (POST /ai/chat), the same quick prompts, explain styles and
 * Continue behaviour as Phase 1. It overlays the page (never resizes or shifts it), starts closed, closes with its button or Escape, and is
 * offered only on the screens that render it. Keys stay on the server.
 */
export default function FloatingAssistant({ courses }: { courses: Course[] }) {
  const { user } = useAuth();
  const { target, setTarget, open, setOpen } = useAssistantTarget();
  const [filter, setFilter] = useState<Filter>('all');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [ctxSummary, setCtxSummary] = useState<{ mastery: string; weak: string; focus: string }>({ mastery: '—', weak: '—', focus: '—' });
  const idRef = useRef(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);

  const courseCode = target.courseCode || courses[0]?.code.toLowerCase() || null;
  const course = courses.find((c) => c.code.toLowerCase() === courseCode) || null;
  // with no topic chosen, the course's own first topic (the real list from the API), never a topic of some other course
  const [firstTopic, setFirstTopic] = useState<{ courseId: string; name: string } | null>(null);
  useEffect(() => {
    if (!open || !course || target.topic || firstTopic?.courseId === course.id) return;
    let cancelled = false;
    learnerApi.getTopics<{ id: string; name: string }[]>(course.id).then((ts) => { if (!cancelled && Array.isArray(ts) && ts[0]) setFirstTopic({ courseId: course.id, name: ts[0].name }); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [open, course, target.topic, firstTopic?.courseId]);
  const topic = target.topic || (course && firstTopic?.courseId === course.id ? firstTopic.name : '') || QUICK_PROMPTS.find((p) => p.course === courseCode)?.topic || course?.name || '';
  const firstName = (user?.name || '').trim().split(/\s+/)[0] || 'there';

  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finishLeaving = useCallback(() => { if (leaveTimer.current) clearTimeout(leaveTimer.current); leaveTimer.current = null; setLeaving(false); }, []);
  const close = useCallback(() => {
    if (!open) return;                                              // already closed or closing: no repeated transition
    if (!reducedMotion()) { setLeaving(true); if (leaveTimer.current) clearTimeout(leaveTimer.current); leaveTimer.current = setTimeout(finishLeaving, 400); }
    setOpen(false); fabRef.current?.focus();
  }, [open, setOpen, finishLeaving]);
  useEffect(() => { if (open) finishLeaving(); }, [open, finishLeaving]);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);
  const show = open || leaving;
  const motionOk = !reducedMotion();   // no transform at all for anyone who asked for reduced motion (not even a first animation frame)
  // the real course list, not a fixed "DSA, OOP and SPL": a new course is named here automatically
  const courseList = (() => { const codes = courses.map((c) => c.code.toUpperCase()); try { return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(codes); } catch { return codes.join(', '); } })() || 'your courses';
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [messages, busy]);

  // real, backend-derived context (mastery / weak areas / focus for the current course); an honest "not assessed yet" when there is no data
  useEffect(() => {
    if (!open || !course) return;
    let cancelled = false;
    (async () => {
      try {
        const gaps = await learnerApi.getGaps<GapsResponse>(course.id);
        if (cancelled) return;
        if (!gaps.all || gaps.all.length === 0) { setCtxSummary({ mastery: 'Not assessed yet', weak: '—', focus: 'Take a diagnostic to get started' }); return; }
        const avg = Math.round(gaps.all.reduce((s, t) => s + t.score, 0) / gaps.all.length);
        const weakNames = (gaps.ranked || []).map((t) => t.topic);
        let focus = weakNames[0] || 'All caught up';
        try {
          const f = await learnerApi.getFocus<{ focuses?: { courseCode: string; topic: string }[] }>();
          const mine = (f.focuses || []).find((x) => x.courseCode.toLowerCase() === courseCode);
          focus = mine ? mine.topic : 'All caught up';
        } catch { /* keep the fallback */ }
        if (!cancelled) setCtxSummary({ mastery: `${avg}% avg`, weak: weakNames.length ? weakNames.join(', ') : 'None - on track', focus });
      } catch {
        if (!cancelled) setCtxSummary({ mastery: 'Not assessed yet', weak: '—', focus: 'Take a diagnostic to get started' });
      }
    })();
    return () => { cancelled = true; };
  }, [open, course, courseCode]);

  const push = useCallback((m: Omit<Message, 'id'>) => setMessages((all) => [...all, { ...m, id: ++idRef.current }]), []);

  async function ask(args: { course: Course; topic: string; message?: string; style?: ExplainStyle; continueId?: string }) {
    setBusy(true);
    try {
      let mastery = 0;
      if (!args.continueId) {                                       // best-effort context; the backend re-derives the real mastery itself
        try {
          const gaps = await learnerApi.getGaps<GapsResponse>(args.course.id);
          const hit = [...gaps.ranked, ...gaps.all].find((t) => t.topic === args.topic);
          if (hit) mastery = hit.score;
        } catch { /* non-fatal */ }
        studyGuard.logInstant('AI_INTERACTION', { courseId: args.course.id, source: 'in_app' });
      }
      const result = await assistantApi.chat<ChatReply>({ body: args.continueId
          ? { courseId: args.course.id, topic: args.topic, continueInteractionId: args.continueId }
          : { courseId: args.course.id, topic: args.topic, mastery, learningPath: [], message: args.message, style: args.style } });
      if (args.continueId && result.source === 'fallback') return false;   // the backend kept Continue available
      push({ role: 'ai', text: result.reply, fallback: result.source === 'fallback', continueId: result.source !== 'fallback' && result.canContinue && result.interactionId ? result.interactionId : undefined });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      if (args.continueId && /nothing to continue/i.test(msg)) return true;
      if (args.continueId) return false;
      push({ role: 'error', text: `Sorry, I couldn't reach the AI assistant: ${msg}` });
      return true;
    } finally { setBusy(false); }
  }

  function send(e?: FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy || !course) return;
    push({ role: 'user', text }); setDraft('');
    void ask({ course, topic, message: text });
  }
  function quick(p: (typeof QUICK_PROMPTS)[number]) {
    if (busy) return;
    const c = courses.find((x) => x.code.toLowerCase() === p.course);
    if (!c) { push({ role: 'error', text: `The ${p.course.toUpperCase()} course is not available for your account.` }); return; }
    setTarget({ courseCode: p.course, topic: p.topic });          // the context follows the prompt (as in the classic app)
    push({ role: 'user', text: p.q });
    void ask({ course: c, topic: p.topic, message: p.q });
  }
  function explain(style: ExplainStyle, bubble: string) {
    if (busy || !course) return;
    push({ role: 'user', text: `${bubble}: ${topic}` });
    void ask({ course, topic, message: `Explain ${topic}`, style });
  }
  async function cont(m: Message) {
    if (busy || !course || !m.continueId) return;
    const ok = await ask({ course, topic, continueId: m.continueId });
    if (ok) setMessages((all) => all.map((x) => (x.id === m.id ? { ...x, continueId: undefined } : x)));
  }

  // a course with no written quick prompts (any course added later) gets generic ones built from the topic being studied
  const generic: QuickPrompt[] = course && courseCode && topic && !QUICK_PROMPTS.some((p) => p.course === courseCode) ? [
    { key: 'g_simple', q: `Explain ${topic} in simple terms`, course: courseCode, topic },
    { key: 'g_mistakes', q: `What are common mistakes with ${topic}?`, course: courseCode, topic },
    { key: 'g_example', q: `Give me a worked example of ${topic}`, course: courseCode, topic },
    { key: 'g_check', q: `Ask me one question to check my understanding of ${topic}`, course: courseCode, topic },
  ] : [];
  const shownPrompts = [...QUICK_PROMPTS.filter((p) => filter === 'all' || p.course === filter), ...(filter === 'all' ? generic : [])];
  const count = (f: Filter) => (f === 'all' ? QUICK_PROMPTS.length : QUICK_PROMPTS.filter((p) => p.course === f).length);

  const orb = (size: string) => <span className={cn('ls-ai-orb flex shrink-0 items-center justify-center rounded-full text-ink', size)} aria-hidden="true"><Sparkles className="h-[55%] w-[55%]" /></span>;
  return (
    <>
      <button
        ref={fabRef} type="button" onClick={() => (open ? close() : setOpen(true))} aria-expanded={open} aria-controls="aiAssistantPanel"
        aria-label={open ? 'Close the LearnSight AI Assistant' : 'Open the LearnSight AI Assistant'}
        className="ls-ai-fab group fixed bottom-5 right-5 z-[60] isolate inline-flex items-center gap-2 rounded-full py-3.5 pl-4 pr-5 text-sm font-extrabold text-ink transition-[transform,box-shadow] duration-300 ease-out-expo hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] sm:bottom-6 sm:right-6"
      >
        <span className="ls-ai-sheen" aria-hidden="true" />
        <span className="relative flex h-5 w-5 items-center justify-center" aria-hidden="true">
          <Sparkles className={cn('absolute h-5 w-5 transition-all duration-300', open ? 'rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100 group-hover:rotate-12')} />
          <X className={cn('absolute h-5 w-5 transition-all duration-300', open ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0')} />
        </span>
        <span className="relative">{open ? 'Close' : 'Ask AI'}</span>
      </button>

      {show && (
        <div
          id="aiAssistantPanel" ref={panelRef} role="dialog" aria-modal="false" aria-labelledby="aiAssistantTitle" data-state={open ? 'open' : 'closed'}
          onAnimationEnd={(e) => { if (!open && e.target === e.currentTarget) finishLeaving(); }}
          {...(!open ? { inert: true, 'aria-hidden': true } : {})}
          className={cn(
            'hub-card ls-ai-panel fixed bottom-[5.25rem] right-3 left-3 z-[61] flex h-[min(44rem,calc(100vh-6.75rem))] origin-bottom-right flex-col overflow-hidden rounded-2xl p-5 sm:bottom-[5.75rem] sm:left-auto sm:right-6 sm:w-[52rem] sm:max-w-[calc(100vw-3rem)] sm:h-[min(44rem,calc(100vh-8rem))]',
            motionOk && (open
              ? 'animate-in fade-in-0 zoom-in-[0.96] slide-in-from-bottom-4 duration-380 ease-out-expo'
              : 'pointer-events-none animate-out fade-out-0 zoom-out-[0.96] slide-out-to-bottom-3 fill-mode-forwards duration-220 ease-in-soft'),
          )}
        >
          <div className="ls-ai-header sticky -top-5 -mx-5 -mt-5 z-10 flex items-center justify-between rounded-t-2xl border-b border-slate-100 px-5 pb-3 pt-5">
            <div className="flex items-center gap-3">
              <span className="relative">
                {orb('h-10 w-10')}
                <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3" aria-hidden="true"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex h-3 w-3 rounded-full border-2 border-white bg-emerald-500" /></span>
              </span>
              <div>
                <h2 id="aiAssistantTitle" className="text-sm font-extrabold text-slate-900">LearnSight AI Assistant</h2>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">Context: {courseCode ? courseCode.toUpperCase() : '—'} ({topic})</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge className="hidden sm:inline-flex">{appConfig.institution.shortName} Copilot</Badge>
              <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" aria-label="Close the AI Assistant" onClick={close}><X className="h-4 w-4" aria-hidden="true" /></Button>
            </div>
          </div>

          {/* Phone: the controls get at most ~40% of the panel and scroll on their own; the chat takes the rest and keeps its question box pinned at the bottom,
              so the box is visible the moment the panel opens (the whole area still scrolls as a fallback on very short screens). md and up: two columns, as before. */}
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-3 md:grid md:grid-cols-2 md:gap-4 md:overflow-hidden">
          <section className="flex max-h-[40%] shrink-0 flex-col gap-3 overflow-y-auto pr-1 md:max-h-none md:min-h-0 md:shrink md:pr-2">
          <div className="grid grid-cols-3 gap-2 text-[10px]">
            {([['Mastery', ctxSummary.mastery, Gauge], ['Weak Areas', ctxSummary.weak, AlertTriangle], ['Recommended Focus', ctxSummary.focus, Target]] as const).map(([k, v, Icon]) => (
              <div key={k} className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-2">
                <div className="flex items-center gap-1 font-bold uppercase tracking-wide text-slate-600"><Icon className="h-3 w-3 shrink-0" aria-hidden="true" />{k}</div>
                <div className="mt-1 truncate text-[11px] font-extrabold text-slate-800" title={v}>{v}</div>
              </div>
            ))}
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">Topic Prompt Filters:</div>
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
                  className={cn('rounded-full px-3 py-1 text-[11px] font-bold transition-colors', filter === f ? 'bg-brand-500 text-ink shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
                  {f === 'all' ? 'All' : f.toUpperCase()} ({count(f)})
                </button>
              ))}
            </div>
            <div className="mb-1.5 mt-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-600"><span>Quick Academic Prompts:</span><span className="normal-case font-medium">Click to ask instantly</span></div>
            <div className="flex max-h-[92px] flex-wrap gap-1.5 overflow-y-auto pr-1 sm:max-h-[140px]">
              {shownPrompts.map((p) => (
                <button key={p.key} type="button" disabled={busy} onClick={() => quick(p)} className="rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-left text-[11px] font-semibold text-brand-800 transition-all hover:-translate-y-px hover:bg-brand-100 hover:shadow-sm disabled:opacity-60">{p.q}</button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">Explain “{topic}” at my level:</div>
            <div className="grid grid-cols-2 gap-1.5">
              {EXPLAIN_STYLES.map((s) => (
                <Button key={s.style} variant="secondary" size="sm" className="rounded-full text-[10px]" disabled={busy || !course} onClick={() => explain(s.style, s.bubble)}>{s.button}</Button>
              ))}
            </div>
          </div>

          </section>
          <section className="flex min-h-[11rem] min-w-0 flex-1 flex-col md:min-h-0">
          <div ref={logRef} id="aiChatLog" className="min-h-0 flex-1 space-y-3 overflow-y-auto border-t border-slate-100 py-3 text-xs" aria-live="polite">
            <div className="flex items-start gap-2">
              {orb('mt-0.5 h-7 w-7')}
              <div className="rounded-2xl rounded-tl-sm bg-slate-100 p-3 text-slate-700"><span className="font-bold text-slate-900">LearnSight AI:</span> Hi {firstName}! I am your AI academic tutor for {courseList}. Click a quick prompt above or ask your own question about your weak topics.</div>
            </div>
            {messages.map((m) => (
              <div key={m.id} className={cn(motionOk && 'animate-in fade-in-0 slide-in-from-bottom-1 duration-200')}>
                {m.role === 'user' && <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm border border-brand-100 bg-brand-50 p-3 font-semibold text-brand-900">{m.text}</div>}
                {m.role === 'ai' && (
                  <div className="flex items-start gap-2">
                    {orb('mt-0.5 h-7 w-7')}
                    <div className="min-w-0 flex-1">
                      <div className={cn('whitespace-pre-wrap rounded-2xl rounded-tl-sm border border-slate-200/60 bg-slate-100 p-3 leading-relaxed text-slate-700', m.fallback && 'opacity-80')}><span className="font-bold text-brand-700">LearnSight AI: </span>{m.text}</div>
                      {m.continueId && <Button size="sm" className="ml-1 mt-1 min-h-8 rounded-full px-3 py-1.5 text-[11px]" disabled={busy} onClick={() => void cont(m)}>{busy ? 'Continuing…' : 'Continue ↓'}</Button>}
                    </div>
                  </div>
                )}
                {m.role === 'error' && <div role="alert" className="rounded-2xl rounded-tl-sm border border-red-200 bg-red-50 p-3 text-red-700">{m.text}</div>}
              </div>
            ))}
            {busy && (
              <div className={cn('flex items-center gap-2', motionOk && 'animate-in fade-in-0 duration-200')}>
                {orb('h-7 w-7')}
                <div className="rounded-2xl rounded-tl-sm bg-slate-100 px-3.5 py-3"><span className="ls-typing" aria-hidden="true"><i /><i /><i /></span><span className="sr-only">LearnSight AI is thinking...</span></div>
              </div>
            )}
          </div>

          <form onSubmit={send} className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3">
            <Input ref={inputRef} id="aiCustomInput" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={busy} maxLength={2000} aria-label="Ask the AI Assistant" placeholder={`Ask about ${courseList} topics...`} className="rounded-full py-2 text-xs" />
            <Button type="submit" size="sm" className="rounded-full" disabled={busy || !draft.trim() || !course} aria-label="Ask"><Send className="h-3.5 w-3.5" aria-hidden="true" /><span>Ask</span></Button>
          </form>
          </section>
          </div>
        </div>
      )}
    </>
  );
}
