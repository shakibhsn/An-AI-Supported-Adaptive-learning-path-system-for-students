import { cn } from '@/lib/utils';
import markUrl from '@/assets/learnsight-mark-160.png';
import { appConfig } from '@/config/app';

/** The LearnSight mark in a round white badge with the brand ring (the Classic header logo); `live` adds the small green "online" dot. */
export function LogoMark({ className, live = false }: { className?: string; live?: boolean }) {
  return (
    <span className="relative shrink-0">
      <span className={cn('flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-white p-0.5 shadow-md shadow-brand-500/20 ring-2 ring-brand-100 transition-all duration-200 group-hover:scale-105', className)}>
        <img src={markUrl} width={160} height={120} alt="" className="h-full w-full object-contain" />
      </span>
      {live && (
        <span className="absolute -right-1 -top-1 flex h-3 w-3" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white" />
        </span>
      )}
    </span>
  );
}
/** "Learn" in ink and "Sight" in the orange gradient. */
export function Wordmark({ className }: { className?: string }) {
  return <span className={cn('ls-wordmark whitespace-nowrap font-extrabold tracking-tight', className)}><span>Learn</span><span className="brand-sight">Sight</span></span>;
}
/** Logo + wordmark (+ the "AI ADAPTIVE LEARNING" pill and the university line in the app header, as in Classic). */
export default function Logo({ tagline = true, pill }: { tagline?: boolean; pill?: { text: string; cls: string } }) {
  return (
    <span className="group flex min-w-0 items-center gap-3">
      <LogoMark live />
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <Wordmark className="text-sm xs:text-base" />
          {tagline && <span className={cn('hidden rounded-full px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider text-white xs:inline-block', pill ? cn(pill.cls, 'uppercase') : 'bg-gradient-to-r from-brand-500 to-brand-700')}>{pill?.text ?? 'AI ADAPTIVE LEARNING'}</span>}
        </span>
        {tagline && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-600">
            <svg className="h-3 w-3 shrink-0 text-brand-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
            <span className="truncate">{appConfig.institution.name} • {appConfig.institution.departmentShort}</span>
          </span>
        )}
      </span>
    </span>
  );
}
