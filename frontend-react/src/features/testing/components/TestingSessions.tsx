import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { testingApi } from '@/features/testing/services/testingApi';

/** GET /testing-sessions: Developer-granted testing sessions of the signed-in student (separate tables; never counted). */
export interface TestingSession {
  overrideId: string; courseCode: string; scopeType: 'TOPIC_ASSESSMENT' | 'TOPIC_FINAL' | 'COURSE_EXAM' | string; topicId: string | null; topicName: string | null;
  difficulty: string | null; maxSessions: number; sessionsUsed: number; status: string; expiresAt: string; canStart: boolean; openAttemptId: string | null;
}

/**
 * The student's testing sessions. The route exists only when the course-exam feature is on; otherwise (404) there are simply none, as in the classic
 * app. `null` while loading.
 */
export function useTestingSessions(): TestingSession[] | null {
  const [s, setS] = useState<TestingSession[] | null>(null);
  useEffect(() => {
    let live = true;
    void testingApi.sessionsRaw<{ sessions?: TestingSession[] }>().then((r) => { if (live) setS(r.ok && Array.isArray(r.data.sessions) ? r.data.sessions : []); }).catch(() => { if (live) setS([]); });
    return () => { live = false; };
  }, []);
  return s;
}

const levelName = (d: string | null) => (d === 'FINAL' ? 'Final Test' : d ? d.charAt(0) + d.slice(1).toLowerCase() : '');
const NOT_COUNTED = 'rounded border border-violet-200 bg-violet-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-violet-800';
const VIOLET_BTN = 'inline-flex min-h-9 items-center rounded-xl bg-violet-700 px-4 py-2 text-xs font-bold text-white hover:bg-violet-800 disabled:opacity-60';

/** Assessments hub: one card per testing session of this course (course-wide exam sessions are retired, exactly as in the classic app). */
export function HubTestingCards({ sessions, courseCode }: { sessions: TestingSession[] | null; courseCode: string }) {
  const mine = (sessions ?? []).filter((x) => x.courseCode.toLowerCase() === courseCode.toLowerCase() && x.scopeType !== 'COURSE_EXAM');
  if (mine.length === 0) return null;
  return (
    <>
      {mine.map((x) => {
        const final = x.scopeType === 'TOPIC_FINAL';
        const what = final ? `Final Test - ${x.topicName || 'topic'}` : `${levelName(x.difficulty)} assessment - ${x.topicName || 'topic'}`;
        const href = final ? `/assessments/${encodeURIComponent(x.topicId || '')}?course=${courseCode}` : `/testing/assessment/${encodeURIComponent(x.overrideId)}?course=${courseCode}`;
        return (
          <Card key={x.overrideId} className="space-y-2 border-dashed border-violet-300 p-5" data-testing-card={x.scopeType}>
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-bold text-violet-800">Testing session: {what}</span><span className={NOT_COUNTED}>Not counted</span></div>
            <p className="text-xs text-slate-700">{x.openAttemptId ? 'You have an attempt in progress and can finish it. ' : 'An instructor opened a test attempt for you '}({x.sessionsUsed} of {x.maxSessions} used, until {new Date(x.expiresAt).toLocaleDateString()}). It does not unlock any level or affect your progress, mastery, achievements or results.</p>
            <Link to={href} className={VIOLET_BTN}>{final ? `Open ${x.topicName || 'the topic'}` : x.openAttemptId ? 'Resume testing session' : 'Start testing session'}</Link>
          </Card>
        );
      })}
    </>
  );
}

/** On a topic's level: a Developer's testing grant for exactly this topic + level ("unlocked for testing", never official). */
export function TestingLevelBadge({ sessions, topicId, difficulty, courseCode }: { sessions: TestingSession[] | null; topicId: string; difficulty: string; courseCode: string }) {
  const x = (sessions ?? []).find((s) => s.scopeType === 'TOPIC_ASSESSMENT' && s.topicId === topicId && s.difficulty === difficulty);
  if (!x) return null;
  return (
    <div className="mt-2 space-y-1" data-testing-level={difficulty}>
      <span className={NOT_COUNTED}>Unlocked for testing - not counted</span>
      <div><Link to={`/testing/assessment/${encodeURIComponent(x.overrideId)}?course=${courseCode}`} className={cn(VIOLET_BTN, 'px-3')} data-testing-start={difficulty}>{x.openAttemptId ? 'Resume testing session' : 'Start testing session'}</Link></div>
    </div>
  );
}

/** Below the Final Test card: a testing session of this topic's Final Test (an isolated, not-counted attempt of the same exam engine). */
export function FinalTestTestingBox({ sessions, topicId, topicName, courseCode }: { sessions: TestingSession[] | null; topicId: string; topicName: string; courseCode: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const x = (sessions ?? []).find((s) => s.scopeType === 'TOPIC_FINAL' && s.topicId === topicId);
  if (!x) return null;
  async function start() {
    setBusy(true); setErr('');
    try {
      const r = await testingApi.startFinalTestRaw<{ attemptId?: string; error?: string }>(x!.overrideId);
      if (!r.ok || !r.data.attemptId) { setErr(r.data?.error || `Request failed (${r.status})`); setBusy(false); return; }
      navigate(`/final-test/${encodeURIComponent(r.data.attemptId)}?course=${courseCode}`, { state: { topicName } });
    } catch (e) { setErr(e instanceof Error ? e.message : 'The connection failed.'); setBusy(false); }
  }
  return (
    <Card className="space-y-2 border-dashed border-violet-300 p-4" id="ftTestingBox">
      <span className={NOT_COUNTED}>Final Test unlocked for testing - not counted</span>
      <p className="text-xs text-slate-700">An instructor opened this topic&apos;s Final Test for you to test ({x.sessionsUsed} of {x.maxSessions} used, until {new Date(x.expiresAt).toLocaleString()}). It never counts: your progress, attempts, mastery and results are unchanged.</p>
      <button type="button" className={cn(VIOLET_BTN, 'px-3')} onClick={() => void start()} disabled={busy} id="ftTestingStart">{x.openAttemptId ? 'Resume Final Test testing session' : 'Start Final Test testing session'}</button>
      {err && <p className="text-xs font-semibold text-red-700" role="alert">{err}</p>}
    </Card>
  );
}
