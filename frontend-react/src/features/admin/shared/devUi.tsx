import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Small shared pieces of the Developer console (the classic sDev screen). Every call goes to the existing /api/dev/* (or /api/course-exams/*)
 * endpoints, which check the DEVELOPER / ADMIN role in the database on EVERY request; nothing shown or hidden here grants anything.
 */

export const DBTN = 'inline-flex items-center rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-50';
export const VBTN = 'inline-flex items-center rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white hover:bg-violet-800 disabled:opacity-50';
export const RBTN = 'inline-flex items-center rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50';
export const INPUT = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 max-w-full';

const TONE: Record<string, string> = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-800', amber: 'border-amber-200 bg-amber-50 text-amber-800', slate: 'border-slate-200 bg-slate-100 text-slate-700',
  brand: 'border-brand-200 bg-brand-50 text-brand-700', violet: 'border-violet-200 bg-violet-50 text-violet-800', red: 'border-red-200 bg-red-50 text-red-700',
};
export function Tag({ tone = 'slate', children, className }: { tone?: string; children: ReactNode; className?: string }) {
  return <span className={cn('inline-block rounded border px-2 py-1 text-[10px] font-bold uppercase tracking-wide', TONE[tone] ?? TONE.slate, className)}>{children}</span>;
}
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cn('flex min-w-0 max-w-full flex-col gap-1 text-xs font-semibold text-slate-700', className)}><span>{label}</span>{children}</label>;
}
export function Table({ cols, rows, id }: { cols: string[]; rows: ReactNode[][]; id?: string }) {
  return (
    <div className="overflow-x-auto" id={id}>
      <table className="w-full text-left text-xs">
        <thead><tr className="text-slate-600">{cols.map((c) => <th key={c} className="py-1.5 pr-3 font-bold">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-slate-100">{r.map((c, j) => <td key={j} className="py-1.5 pr-3 align-top text-slate-800">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** The console's status line (the classic #cxDevMsg): one message at a time, polite live region. */
export const MsgCtx = createContext<(text: string, bad?: boolean) => void>(() => undefined);
export const useSay = () => useContext(MsgCtx);
export const levelName = (d?: string | null) => (d === 'FINAL' ? 'Final Test' : d ? d.charAt(0) + d.slice(1).toLowerCase() : '');
export const utc = (s?: string | null) => (s ? String(s).replace('T', ' ').slice(0, 16) + ' UTC' : '');
