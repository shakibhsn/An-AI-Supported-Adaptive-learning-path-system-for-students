import { cn } from '@/lib/utils';

/** Question navigator chips shared by the diagnostic, practice and follow-up quizzes (current / answered / flagged). */
export function QuestionChips({ count, current, isDone, isFlagged, onSelect, doneTone = 'brand', id }: {
  count: number; current: number; isDone: (i: number) => boolean; isFlagged?: (i: number) => boolean; onSelect: (i: number) => void; doneTone?: 'brand' | 'emerald'; id?: string;
}) {
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5" id={id}>
      {Array.from({ length: count }, (_, i) => {
        const done = isDone(i); const flagged = !!isFlagged?.(i);
        return (
          <button key={i} type="button" onClick={() => onSelect(i)} aria-current={i === current ? 'step' : undefined}
            aria-label={`Question ${i + 1}${done ? ', answered' : ''}${flagged ? ', marked for review' : ''}`}
            className={cn('relative h-8 w-8 rounded-md text-xs font-semibold transition-colors',
              i === current ? 'bg-brand-500 text-ink shadow-sm'
                : done ? (doneTone === 'emerald' ? 'border border-emerald-300 bg-emerald-100 text-emerald-800' : 'border border-brand-300 bg-brand-100 text-brand-700')
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
            {i + 1}{flagged && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-ls-deep ring-2 ring-white" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

export interface OptionItem { key: string; label: string; text: string }

/**
 * Answer options as an accessible radio group. Without `reveal` a choice is just selected (diagnostic, follow-up). With `reveal` (practice) the
 * choice locks and the right and wrong options are coloured, exactly as the classic app showed instant feedback.
 */
export function OptionList({ options, selected, onSelect, labelledBy, reveal }: {
  options: OptionItem[]; selected: string | undefined; onSelect: (key: string) => void; labelledBy: string; reveal?: { correct: string };
}) {
  const locked = !!reveal && selected !== undefined;
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="space-y-3">
      {options.map((o) => {
        const isSel = selected === o.key;
        const isRight = !!reveal && o.key === reveal.correct;
        const state = locked ? (isRight ? 'right' : isSel ? 'wrong' : 'idle') : isSel ? 'selected' : 'idle';
        return (
          <button key={o.key} type="button" role="radio" aria-checked={isSel} aria-disabled={locked || undefined} onClick={() => { if (!locked) onSelect(o.key); }}
            className={cn('flex w-full items-center rounded-lg border p-3.5 text-left transition-colors ls-focus-ring sm:p-4',
              state === 'selected' && 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500',
              state === 'right' && 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500',
              state === 'wrong' && 'border-red-500 bg-red-50/60 ring-1 ring-red-500',
              state === 'idle' && cn('border-slate-200 bg-white', !locked && 'hover:bg-brand-50/40'),
              locked && 'cursor-default')}>
            <span className={cn('mr-3.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold',
              state === 'selected' ? 'bg-brand-500 text-ink' : state === 'right' ? 'bg-emerald-700 text-white' : state === 'wrong' ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-700')}>{o.label}</span>
            <span className={cn('text-sm', isSel ? 'font-semibold text-slate-900' : 'text-slate-800')}>{o.text}</span>
            {isSel && <span className={cn('ml-auto rounded px-2 py-0.5 text-xs font-bold', state === 'right' ? 'bg-emerald-100 text-emerald-800' : state === 'wrong' ? 'bg-red-100 text-red-700' : 'bg-brand-100 text-brand-700')}>{state === 'right' ? 'Correct' : 'Selected'}</span>}
          </button>
        );
      })}
    </div>
  );
}
