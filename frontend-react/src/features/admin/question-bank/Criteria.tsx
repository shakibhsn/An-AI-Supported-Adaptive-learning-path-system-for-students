import { DBTN, INPUT } from '@/features/admin/shared/devUi';
import { type Crit } from '@/features/admin/question-bank/constants';

/** Editable marking criteria whose total must equal the marks (partial credit is awarded per criterion). */
export function Criteria({ rows, setRows, marks, id }: { rows: Crit[]; setRows: (r: Crit[]) => void; marks: number; id: string }) {
  const total = rows.reduce((n, c) => n + (Number(c.marks) || 0), 0);
  return (
    <div className="space-y-1">
      <p className="text-xs font-bold text-slate-700">Marking criteria (partial credit is awarded per criterion)</p>
      <div className="space-y-1" id={id}>
        {rows.map((c, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className={`${INPUT} flex-1`} aria-label={`Criterion ${i + 1}`} placeholder="Marking criterion (what earns these marks)" value={c.text} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
            <input type="number" step={0.5} className={`${INPUT} w-20`} aria-label={`Marks for criterion ${i + 1}`} value={c.marks} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, marks: Number(e.target.value) } : x)))} />
            <button type="button" className={DBTN} aria-label={`Remove criterion ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>x</button>
          </div>
        ))}
      </div>
      <button type="button" className={DBTN} onClick={() => setRows([...rows, { text: '', marks: 1 }])}>Add criterion</button>
      <p className={`text-xs font-semibold ${total === marks ? 'text-emerald-800' : 'text-red-700'}`} id={`${id}Sum`}>Criteria total {total} of {marks} marks{total === marks ? '' : ' - must match'}</p>
    </div>
  );
}
export const toRubric = (rows: Crit[]) => rows.map((c, i) => ({ id: `c${i + 1}`, text: c.text, marks: Number(c.marks) }));
