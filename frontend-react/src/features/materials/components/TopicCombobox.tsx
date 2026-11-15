import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TopicOption { id: string; name: string }

/**
 * Searchable topic selector (a combobox): type to filter the course's REAL topics, arrow keys + Enter or a click to choose, Escape to close.
 * It only reports the chosen topic; it never opens assessments or changes any lock.
 */
export default function TopicCombobox({ topics, value, onSelect, disabled }: { topics: TopicOption[]; value: string | null; onSelect: (id: string) => void; disabled?: boolean }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const filtered = useMemo(() => topics.filter((t) => t.name.toLowerCase().includes(query.trim().toLowerCase())), [topics, query]);
  const current = topics.find((t) => t.id === value) || null;

  useEffect(() => { setActive(0); }, [query, open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function choose(id: string) { onSelect(id); setOpen(false); setQuery(''); }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, Math.max(0, filtered.length - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && filtered[active]) { e.preventDefault(); choose(filtered[active].id); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <input
          id="currentTopicSearch" type="text" role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
          aria-activedescendant={open && filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
          disabled={disabled} value={open ? query : ''} placeholder={disabled ? 'No topics in this course yet' : (current ? current.name : 'Search topics in this course…')}
          onFocus={() => setOpen(true)} onChange={(e) => { setQuery(e.target.value); setOpen(true); }} onKeyDown={onKey}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 text-sm text-slate-800 placeholder:text-slate-600 focus:bg-white disabled:opacity-60"
        />
        <ChevronsUpDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600" aria-hidden="true" />
      </div>
      {open && (
        <ul id={listId} role="listbox" aria-label="Topics in this course" className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          {filtered.length === 0 && <li role="presentation" className="px-3 py-2 text-xs text-slate-600" id="currentTopicEmpty">No topic matches your search.</li>}
          {filtered.map((t, i) => (
            <li key={t.id} id={`${listId}-${t.id}`} role="option" aria-selected={t.id === value}
              onMouseDown={(e) => { e.preventDefault(); choose(t.id); }} onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-sm', i === active ? 'bg-brand-50 text-brand-800' : 'text-slate-800')}>
              <span className="truncate">{t.name}</span>{t.id === value && <Check className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
