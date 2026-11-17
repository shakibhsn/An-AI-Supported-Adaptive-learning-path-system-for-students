import { cn } from '@/lib/utils';

export const ONBOARDING_STEPS = ['Choose Course', 'Select Topics', 'Your Learning Path', 'Start Learning'] as const;

/** The four setup steps as a progress strip, so a new student always sees where they are. */
export default function OnboardingSteps({ current }: { current: number }) {
  return (
    <ol className="mb-6 flex items-center justify-center gap-2" aria-label={`Setup step ${current + 1} of ${ONBOARDING_STEPS.length}`}>
      {ONBOARDING_STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === current ? 'step' : undefined}>
          <span className={cn('flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-bold', i < current ? 'bg-brand-600 text-white' : i === current ? 'bg-brand-500 text-ink' : 'bg-slate-200 text-slate-700')}>{i < current ? '✓' : i + 1}</span>
          <span className={cn('hidden text-xs font-medium md:inline', i === current ? 'text-slate-900' : 'text-slate-600')}>{s}</span>
          {i < ONBOARDING_STEPS.length - 1 && <span className="h-px w-4 bg-slate-300 sm:w-8" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}
