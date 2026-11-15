import { cn } from '@/lib/utils';

/** A circular progress indicator (SVG) with the value in the middle. `label` names what it measures for screen readers. */
export default function ProgressRing({ value, size = 72, stroke = 7, label, center, className }: { value: number; size?: number; stroke?: number; label: string; center?: React.ReactNode; className?: string }) {
  const v = Math.max(0, Math.min(100, value)); const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-slate-200" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} className="stroke-brand-500 transition-[stroke-dashoffset] duration-500" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-sm font-bold text-slate-900">{center ?? `${Math.round(v)}%`}</div>
    </div>
  );
}
