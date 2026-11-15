import { useState } from 'react';
import { Field, INPUT, VBTN, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { TopicRow } from '@/types/api';
import { type Crit } from '@/features/admin/question-bank/constants';
import { Criteria, toRubric } from '@/features/admin/question-bank/Criteria';

export function NewQuestion({ code, topics, done }: { code: string; topics: TopicRow[]; done: () => void }) {
  const say = useSay();
  const [f, setF] = useState({ topicId: topics[0]?.id || '', subtopic: '', type: 'PROBLEM_SOLVING', difficulty: 'MEDIUM', marks: 5, minutes: 3.5, stem: '' });
  const [rows, setRows] = useState<Crit[]>([{ text: '', marks: 2 }, { text: '', marks: 2 }, { text: '', marks: 1 }]);
  async function create() {
    const r = await dev('/question-bank/questions', { method: 'POST', body: { courseCode: code, topicId: f.topicId, subtopic: f.subtopic.trim() || null, questionType: f.type, difficulty: f.difficulty, marks: Number(f.marks), expectedMinutes: Number(f.minutes), stem: f.stem, rubric: toRubric(rows) } });
    if (!r.ok) { say(errOf(r), true); return; } say('Created as an UNVERIFIED draft. Another reviewer must verify it.'); done();
  }
  return (
    <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3" id="cxNewForm">
      <div className="flex flex-wrap gap-2">
        <Field label="Topic"><select id="cxNTopic" className={INPUT} value={f.topicId} onChange={(e) => setF({ ...f, topicId: e.target.value })}>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Subtopic"><input id="cxNSub" className={`${INPUT} w-44`} placeholder="e.g. Insertion" value={f.subtopic} onChange={(e) => setF({ ...f, subtopic: e.target.value })} /></Field>
        <Field label="Type"><select id="cxNType" className={INPUT} value={f.type} onChange={(e) => { const t = e.target.value; setF({ ...f, type: t, marks: t === 'SHORT_ANSWER' ? 2 : 5, minutes: t === 'SHORT_ANSWER' ? 1.5 : 3.5 }); }}><option value="PROBLEM_SOLVING">Problem solving</option><option value="SHORT_ANSWER">Short theory</option></select></Field>
        <Field label="Difficulty"><select id="cxNDiff" className={INPUT} value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></select></Field>
        <Field label="Marks"><input id="cxNMarks" type="number" className={`${INPUT} w-20`} value={f.marks} onChange={(e) => setF({ ...f, marks: Number(e.target.value) })} /></Field>
        <Field label="Estimated minutes"><input id="cxNMin" type="number" className={`${INPUT} w-20`} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} /></Field>
      </div>
      <textarea id="cxNStem" rows={5} aria-label="Question text" className={`${INPUT} w-full font-mono`} placeholder="Question text. For code-tracing, output-analysis, algorithm or pseudocode questions put the code between lines of three backticks (```). Code is shown, never run." value={f.stem} onChange={(e) => setF({ ...f, stem: e.target.value })} />
      <Criteria rows={rows} setRows={setRows} marks={Number(f.marks)} id="cxNRubric" />
      <button type="button" className={VBTN} id="cxNCreate" onClick={() => void create()}>Create question (unverified draft)</button>
    </div>
  );
}
