/** Question text with optional fenced code blocks, as text only (nothing in a question is ever interpreted as HTML or run). Same as the classic renderStem.
 *  Shared by the student Final Test, the Developer question bank, Teacher Review and the course-exam runner. */
export function Stem({ text, id }: { text: string; id?: string }) {
  const parts = String(text || '').split(/```[A-Za-z0-9+#-]*\n?/);
  return (
    <div id={id} className="space-y-2 whitespace-pre-wrap text-base font-semibold text-slate-900">
      {parts.map((p, i) => !p ? null : i % 2
        ? <pre key={i} className="overflow-x-auto whitespace-pre rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-sm font-normal">{p.replace(/\n$/, '')}</pre>
        : <span key={i}>{p}</span>)}
    </div>
  );
}
