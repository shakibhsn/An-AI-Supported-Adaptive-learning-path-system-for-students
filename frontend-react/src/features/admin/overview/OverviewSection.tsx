import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { DBTN, Tag } from '@/features/admin/shared/devUi';
import { dev, errOf, type R } from '@/features/admin/services/adminApi';
import { type SectionProps } from '@/features/admin/shared/sectionProps';
import type { AuditEntry, TestingOverride } from '@/features/admin/types';

/** Overview: four cards (bank readiness, course exam config, grading and AI, testing grants) and the latest audit entries. */
export function Overview({ code, go }: SectionProps) {
  const [d, setD] = useState<{ cov: R; gs: R; ov: R; au: R; cfg: R } | null>(null);
  useEffect(() => { void Promise.all([dev(`/question-bank/coverage?course=${code}`), dev('/grading/stats'), dev('/testing-overrides'), dev('/audit?limit=6'), dev(`/course-exams/${code}/config`)]).then(([cov, gs, ov, au, cfg]) => setD({ cov, gs, ov, au, cfg })); }, [code]);
  if (!d) return <LoadingState label="Loading the overview…" />;
  const Card = ({ id, title, lines, tone, goKey, goLabel }: { id: string; title: string; lines: string[]; tone?: [string, string]; goKey?: string; goLabel?: string }) => (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-4" id={id}>
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-900">{title}</h3>{tone && <Tag tone={tone[1]}>{tone[0]}</Tag>}</div>
      {lines.map((l, i) => <p key={i} className="text-xs text-slate-700">{l}</p>)}
      {goKey && <button type="button" className={DBTN} onClick={() => go(goKey)}>{goLabel}</button>}
    </div>
  );
  const g = d.cov.ok ? d.cov.data.gate : null; const rr = d.cfg.ok ? d.cfg.data.rules : null; const rp = d.cfg.ok ? d.cfg.data.report : null; const s = d.gs.ok ? d.gs.data : null;
  const mine = d.ov.ok ? (d.ov.data.overrides as TestingOverride[]).filter((o) => o.courseCode === code) : []; const active = mine.filter((o) => o.status === 'ACTIVE').length;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" id="devOverviewCards">
        {g ? <Card id="devCardBank" title="Question bank" lines={[`Problem solving published: ${g.problemSolvingPublished} (need ${g.problemSolvingNeeded})`, `Short theory published: ${g.shortAnswerPublished} (need ${g.shortAnswerNeeded})`, g.contentReady ? 'The pool meets the exam requirement.' : 'Not enough VERIFIED and PUBLISHED questions yet.']} tone={[g.contentReady ? 'Ready' : 'Not ready', g.contentReady ? 'green' : 'amber']} goKey="readiness" goLabel="Coverage details" />
          : <Card id="devCardBank" title="Question bank" lines={[errOf(d.cov)]} tone={['Error', 'red']} />}
        {rr ? <Card id="devCardExam" title="Course final exam" lines={[rr.enabled ? 'Enabled for students' : 'Not enabled for students', `Topics selected: ${d.cfg.data.topics.length}`, `${rp.totalQuestions} questions, ${rp.totalMarks} marks, ${rp.durationMinutes} min, pass ${rr.passPercentage}%`, `Attempts ${rr.maxAttempts}, cooldown ${rr.cooldownHours} h`]} tone={[rr.enabled ? 'Enabled' : 'Disabled', rr.enabled ? 'green' : 'slate']} goKey="config" goLabel="Configure" />
          : <Card id="devCardExam" title="Course final exam" lines={[errOf(d.cfg)]} tone={['Error', 'red']} />}
        {s ? <Card id="devCardGrading" title="Grading and AI" lines={[`Queued ${s.queued}, running ${s.running}, waiting for review ${s.needsReview}`, `Calls in the last hour: ${s.callsLastHour}, retries ${s.retriesLastHour}`, `Budgets per minute: ${s.budgets.rpm} requests, ${s.budgets.tpm} tokens`, ...(s.today ? [`Today (UTC): ${s.today.calls} calls${s.budgets.dailyRequests ? ` of ${s.budgets.dailyRequests}` : ''}${s.today.tokensUsed !== null ? `, ${s.today.tokensUsed} of ${s.budgets.dailyTokens} tokens` : ''}`] : [])]} tone={s.today?.tokenBudgetUsedUp ? ['Daily limit', 'amber'] : [s.budgets.enabled ? 'Active' : 'Paused', s.budgets.enabled ? 'green' : 'slate']} goKey="grading" goLabel="Grading queue" />
          : <Card id="devCardGrading" title="Grading and AI" lines={[errOf(d.gs)]} tone={['Error', 'red']} />}
        {d.ov.ok ? <Card id="devCardTesting" title="Testing sessions" lines={[`Active grants: ${active}`, `All grants for ${code}: ${mine.length}`, 'Testing attempts never count toward marks, progress or eligibility.']} tone={[`${active} active`, active ? 'violet' : 'slate']} goKey="testing" goLabel="Manage grants" />
          : <Card id="devCardTesting" title="Testing sessions" lines={[errOf(d.ov)]} tone={['Error', 'red']} />}
      </div>
      <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-4" id="devRecent">
        <h3 className="text-sm font-bold text-slate-900">Recent audit entries</h3>
        {d.au.ok && d.au.data.entries.length ? (d.au.data.entries as AuditEntry[]).map((e, i) => <p key={i} className="text-xs text-slate-700">{String(e.at).replace('T', ' ').slice(0, 19)} UTC · {e.actorRole} · {e.action} · {e.entityType}</p>)
          : <p className="text-xs text-slate-600">{d.au.ok ? 'No entries yet.' : errOf(d.au)}</p>}
      </div>
    </>
  );
}
