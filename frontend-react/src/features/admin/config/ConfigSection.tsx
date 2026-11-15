import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { Field, INPUT, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import { type SectionProps } from '@/features/admin/shared/sectionProps';
import type { CourseExamConfigResponse, ExamSection } from '@/features/admin/types';

/** Course exam configuration (rules, the two sections, the topics that count) with the server's validation report. */
export function Config({ code, topics }: SectionProps) {
  const say = useSay();
  const [d, setD] = useState<CourseExamConfigResponse | null>(null);
  const [f, setF] = useState<Record<string, number | boolean>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    const r = await dev(`/course-exams/${code}/config`); if (!r.ok) { say(errOf(r), true); return; }
    const c = r.data.rules; const ps = c.structure.sections.find((x: ExamSection) => x.type === 'PROBLEM_SOLVING') || { count: 24, marksEach: 5, expectedMinutes: 3.5 }; const sa = c.structure.sections.find((x: ExamSection) => x.type === 'SHORT_ANSWER') || { count: 16, marksEach: 2, expectedMinutes: 1.5 };
    setD(r.data); setSel(new Set(r.data.topics));
    setF({ enabled: !!c.enabled, dur: Math.round(c.durationSeconds / 60), pass: c.passPercentage, att: c.maxAttempts, cool: c.cooldownHours, depth: c.minPoolDepth, pc: ps.count, pm: ps.marksEach, pt: ps.expectedMinutes, sc: sa.count, sm: sa.marksEach, st: sa.expectedMinutes });
  }, [code, say]);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <LoadingState label="Loading the configuration…" />;
  const num = (k: string, label: string) => <Field label={label}><input type="number" id={`cxCfg_${k}`} className={`${INPUT} w-24`} value={String(f[k] ?? '')} onChange={(e) => setF((x) => ({ ...x, [k]: Number(e.target.value) }))} /></Field>;
  async function save() {
    const body = { enabled: !!f.enabled, durationSeconds: Math.round(Number(f.dur) * 60), passPercentage: Number(f.pass), maxAttempts: Number(f.att), cooldownHours: Number(f.cool), minPoolDepth: Number(f.depth),
      structure: { sections: [{ type: 'PROBLEM_SOLVING', label: 'Problem solving', count: Number(f.pc), marksEach: Number(f.pm), expectedMinutes: Number(f.pt) }, { type: 'SHORT_ANSWER', label: 'Short theory', count: Number(f.sc), marksEach: Number(f.sm), expectedMinutes: Number(f.st) }] } };
    const a = await dev(`/course-exams/${code}/config`, { method: 'PUT', body }); if (!a.ok) { say(errOf(a), true); return; }
    const b = await dev(`/course-exams/${code}/topics`, { method: 'PUT', body: { topicIds: [...sel] } }); if (!b.ok) { say(errOf(b), true); return; }
    say(`Configuration saved${a.data.warnings?.length ? ` (with warnings: ${a.data.warnings.join('; ')})` : ''}.`);
    const re = await dev(`/course-exams/${code}/config`); if (re.ok) setD(re.data);
  }
  const rp = d.report;
  return (
    <div className="space-y-3" id="cxCfg">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" id="cxCfgEnabled" checked={!!f.enabled} onChange={(e) => setF((x) => ({ ...x, enabled: e.target.checked }))} /> Exam enabled for students</label>
      <div className="flex flex-wrap gap-3">{num('dur', 'Duration (min)')}{num('pass', 'Pass mark (%)')}{num('att', 'Max attempts')}{num('cool', 'Cooldown (hours)')}{num('depth', 'Min pool depth (x)')}{num('pc', 'Problem-solving: questions')}{num('pm', 'marks each')}{num('pt', 'expected min')}{num('sc', 'Short theory: questions')}{num('sm', 'marks each')}{num('st', 'expected min')}</div>
      <p className="text-xs font-bold text-slate-700">Topics that count toward the exam (all must be completed to unlock it)</p>
      <div className="flex flex-wrap gap-3" id="cxCfgTopics">{topics.map((t) => <label key={t.id} className="flex items-center gap-1.5 text-xs text-slate-700"><input type="checkbox" checked={sel.has(t.id)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} /> {t.name}</label>)}</div>
      <div className="space-y-0.5 text-xs" id="cxCfgReport">
        <p className="text-slate-700">{rp.totalQuestions} questions, {rp.totalMarks} marks, expected work {rp.workMinutes} min in {rp.durationMinutes} min (buffer {rp.bufferPercent}%).</p>
        {(rp.errors as string[]).map((e, i) => <p key={`e${i}`} className="font-semibold text-red-700">Error: {e}</p>)}
        {(rp.warnings as string[]).map((e, i) => <p key={`w${i}`} className="font-semibold text-amber-800">Warning: {e}</p>)}
      </div>
      <button type="button" className={VBTN} id="cxCfgSave" onClick={() => void save()}>Save configuration</button>
    </div>
  );
}
