import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { useCourses } from '@/features/courses';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/state';
import DevBank from '@/features/admin/question-bank/QuestionBankSection';
import DevTesting from '@/features/admin/testing-access/TestingAccessSection';
import { Overview } from '@/features/admin/overview/OverviewSection';
import { Readiness } from '@/features/admin/readiness/ReadinessSection';
import { Config } from '@/features/admin/config/ConfigSection';
import { Grading } from '@/features/admin/grading/GradingSection';
import { FinalTestReview } from '@/features/admin/teacher-review/FinalTestReviewSection';
import { Audit } from '@/features/admin/audit/AuditSection';
import { OnboardingDev } from '@/features/admin/onboarding/OnboardingSection';
import type { CourseExamState } from '@/features/admin/types';
import type { SectionProps } from '@/features/admin/shared/sectionProps';
import { DBTN, Field, INPUT, MsgCtx, VBTN, useSay } from '@/features/admin/shared/devUi';
import { api, dev, errOf } from '@/features/admin/services/adminApi';
import { cn } from '@/lib/utils';
import type { TopicRow } from '@/types/api';

const DEVNAV: [string, string][] = [['overview', 'Overview'], ['readiness', 'Coverage and readiness'], ['bank', 'Question bank'], ['queue', 'Verification queue'], ['config', 'Courses, topics and exam'], ['grading', 'Grading and AI status'], ['ftreview', 'Final Test review'], ['practice', 'Practice run'], ['testing', 'Testing sessions'], ['onboarding', 'Student onboarding'], ['audit', 'Audit logs']];

/** Practice run: the Developer's OWN attempt of the course exam on the published and verified pool; never official, never a student's testing session. */
function Practice({ code, state }: SectionProps) {
  const say = useSay(); const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const openId = state?.practiceOpenAttemptId ?? null;
  async function start() {
    setBusy(true); const r = await dev(`/course-exams/${code}/practice`, { method: 'POST', body: {} }); setBusy(false);
    if (!r.ok) { say(errOf(r), true); return; }
    navigate(`/dev/exam/practice/${encodeURIComponent(r.data.attemptId || r.data.id)}?course=${code.toLowerCase()}`);
  }
  return (
    <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3" id="cxPracticeBox">
      <p className="text-xs font-bold text-violet-800">Developer practice run - try the course exam yourself with the real configuration. It is NOT an official attempt and NOT a real-student testing session: nothing is recorded as a result, eligibility, mastery, progress or achievement.</p>
      <p className="text-xs text-slate-700">It uses only VERIFIED and PUBLISHED questions. To test with unverified questions or with a real student, use Testing sessions.</p>
      <button type="button" className={VBTN} id="cxPracticeStart" disabled={busy} onClick={() => void start()}>{openId ? 'Resume practice run' : 'Start practice run'}</button>
    </div>
  );
}

/**
 * The Developer console (the classic sDev screen): its own screen and navigation for DEVELOPER / ADMIN accounts. The role shown here is a display
 * hint; every section asks the server (course-exam state `canManage`) and every /dev call is authorised again on the server.
 */
export default function DevConsolePage() {
  const { user } = useAuth();
  const { courses, loading, error, reload } = useCourses();
  const [params, setParams] = useSearchParams();
  const section = DEVNAV.some(([k]) => k === params.get('section')) ? params.get('section')! : 'overview';
  const code = ((params.get('course') || courses[0]?.code || '') as string).toUpperCase();
  const course = courses.find((c) => c.code.toUpperCase() === code) || null;
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; s: CourseExamState | null; topics: TopicRow[] }>({ kind: 'loading' });
  const [msg, setMsg] = useState<{ text: string; bad: boolean }>({ text: '', bad: false });
  const [nonce, setNonce] = useState(0);
  const say = useCallback((text: string, bad = false) => setMsg({ text, bad }), []);

  const set = (k: string, v: string) => { const p = new URLSearchParams(params); p.set(k, v); setParams(p); };
  useEffect(() => {
    if (!course) return;
    let live = true; setState({ kind: 'loading' }); setMsg({ text: '', bad: false });
    void (async () => {
      const r = await api(`/course-exams/${code}/state`);
      if (!live) return;
      if (!r.ok) { setState({ kind: 'error', message: r.status === 404 ? 'The Developer functions are switched off on this server.' : errOf(r) }); return; }
      if (!r.data.canManage) { setState({ kind: 'error', message: 'Your account does not have Developer access.' }); return; }
      const t = await api<TopicRow[]>(`/courses/${course.id}/topics`);
      if (live) setState({ kind: 'ready', s: r.data, topics: t.ok ? t.data : [] });
    })();
    return () => { live = false; };
  }, [course?.id, code, section, nonce]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <LoadingState label="Loading…" />;
  if (error) return <ErrorState message={`Could not load the courses: ${error}`} onRetry={reload} />;
  const label = DEVNAV.find(([k]) => k === section)?.[1] || '';
  const props: SectionProps | null = state.kind === 'ready' ? { code, topics: state.topics, state: state.s, go: (k) => set('section', k) } : null;
  return (
    <MsgCtx.Provider value={say}>
      <div className="mx-auto max-w-[1440px] space-y-4" data-testid="dev-console">
        <Card className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-violet-500 p-4 md:p-5">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-violet-800">{user?.role === 'ADMIN' ? 'Admin console' : 'Developer console'}</span>
            <h1 className="text-lg font-bold text-slate-900 md:text-xl">Question bank, exams, testing sessions and grading</h1>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Course"><select id="devCourseSel" aria-label="Course" className={INPUT} value={code} onChange={(e) => set('course', e.target.value.toLowerCase())}>{courses.map((c) => <option key={c.id} value={c.code.toUpperCase()}>{c.code.toUpperCase()}</option>)}</select></Field>
            <button type="button" className={DBTN} onClick={() => setNonce((n) => n + 1)}>Reload</button>
          </div>
        </Card>
        <div className="grid items-start gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
          <nav aria-label="Developer sections" id="devNav" className="hub-card flex gap-1 overflow-x-auto rounded-xl p-2 md:flex-col">
            {DEVNAV.map(([k, t]) => <button key={k} type="button" data-dev-sec={k} aria-current={section === k ? 'page' : undefined} onClick={() => set('section', k)} className={cn('whitespace-nowrap rounded-xl px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-violet-50', section === k && 'bg-violet-100 text-violet-900')}>{t}</button>)}
          </nav>
          <Card className="min-w-0 space-y-3 p-4 md:p-5" id="devConsoleMain">
            <h2 className="text-base font-bold text-slate-900" id="devSectionTitle">{label}{code ? ` - ${code}` : ''}</h2>
            <div className="space-y-3" id="cxDevPane" key={`${section}-${code}-${nonce}`}>
              {section === 'onboarding' ? <OnboardingDev />   /* independent of the course-exam state: it only needs the signed-in Developer */
                : !course ? <p className="text-sm text-slate-700">No course is available.</p>
                : state.kind === 'loading' ? <LoadingState label="Loading…" />
                  : state.kind === 'error' ? <p className="text-sm text-red-700" role="alert">{state.message}</p>
                    : props && (
                      section === 'overview' ? <Overview {...props} /> : section === 'readiness' ? <Readiness {...props} /> : section === 'bank' ? <DevBank {...props} />
                        : section === 'queue' ? <DevBank {...props} preset={{ verification: 'UNVERIFIED' }} /> : section === 'config' ? <Config {...props} />
                          : section === 'grading' ? <Grading /> : section === 'ftreview' ? <FinalTestReview /> : section === 'practice' ? <Practice {...props} />
                            : section === 'testing' ? <DevTesting {...props} /> : <Audit />)}
            </div>
            <p className={cn('text-xs font-semibold', msg.bad ? 'text-red-700' : 'text-slate-700')} id="cxDevMsg" aria-live="polite">{msg.text}</p>
          </Card>
        </div>
      </div>
    </MsgCtx.Provider>
  );
}
