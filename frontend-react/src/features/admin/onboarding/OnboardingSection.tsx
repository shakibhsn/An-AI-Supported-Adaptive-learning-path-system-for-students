import { useState } from 'react';
import { DBTN, Field, INPUT, Table, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';

interface Inspect {
  student: { email: string };
  state: { completed: boolean; completedAt: string | null; needsOnboarding: boolean; enrolledCourseIds: string[] };
  courses: { courseId: string; courseCode: string; mode: string; selectedTopics: string[]; initialPath: { sequenceOrder: number; topic: string; status: string }[] | null }[];
}

/**
 * Student onboarding test support. Works ONLY on synthetic test accounts (test mail domains; the server refuses real students): inspect the saved courses,
 * self-reported topics and initial path, and reset the onboarding of that account so the workflow can be tested again. A reset removes onboarding rows only;
 * the student's mastery, attempts, results and activity are never touched.
 */
export function OnboardingDev() {
  const say = useSay();
  const [email, setEmail] = useState('');
  const [data, setData] = useState<Inspect | null>(null);
  const [busy, setBusy] = useState(false);
  async function inspect() {
    setBusy(true); const r = await dev(`/onboarding?email=${encodeURIComponent(email.trim())}`); setBusy(false);
    if (!r.ok) { setData(null); say(errOf(r), true); return; }
    setData(r.data as Inspect); say('Loaded.');
  }
  async function reset() {
    if (!window.confirm(`Reset the onboarding of ${email.trim()}? Only onboarding rows are removed; results and progress are not touched.`)) return;
    setBusy(true); const r = await dev('/onboarding/reset', { method: 'POST', body: { email: email.trim() } }); setBusy(false);
    if (!r.ok) { say(errOf(r), true); return; }
    say('Onboarding reset for this synthetic account.'); void inspect();
  }
  return (
    <>
      <p className="text-xs text-slate-700">Synthetic test accounts only (test mail domains). A real student account is refused by the server. A reset does not change any academic result.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Synthetic student email"><input id="onbDevEmail" type="email" className={INPUT} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.test" /></Field>
        <button type="button" className={DBTN} id="onbDevInspect" disabled={busy || !email.includes('@')} onClick={() => void inspect()}>Inspect</button>
        <button type="button" className={VBTN} id="onbDevReset" disabled={busy || !email.includes('@')} onClick={() => void reset()}>Reset onboarding</button>
      </div>
      {data && (
        <div className="space-y-3" id="onbDevOut">
          <Table cols={['Onboarding completed', 'Completed at', 'Would be sent to onboarding', 'Enrolled courses']} rows={[[data.state.completed ? 'yes' : 'no', data.state.completedAt ?? '-', data.state.needsOnboarding ? 'yes' : 'no', String(data.state.enrolledCourseIds.length)]]} />
          {data.courses.length === 0 ? <p className="text-sm text-slate-700">No saved course selection.</p> : data.courses.map((c) => (
            <div key={c.courseId} className="rounded-lg border border-slate-200 p-3">
              <div className="text-sm font-bold text-slate-900">{c.courseCode} <span className="font-normal text-slate-600">({c.mode})</span></div>
              <p className="text-xs text-slate-700">Self-reported weak topics: {c.selectedTopics.length ? c.selectedTopics.join(', ') : 'none'}</p>
              {c.initialPath ? <Table cols={['#', 'Topic', 'Item status']} rows={c.initialPath.map((i) => [String(i.sequenceOrder), i.topic, i.status])} /> : <p className="text-xs text-slate-700">No initial path stored.</p>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
