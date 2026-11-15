import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';

/** Small, non-blocking, self-dismissing messages (the Phase 1 toast), announced to screen readers. */
interface Toast { id: number; message: string }
interface Value { toast: (message: string) => void }
const Ctx = createContext<Value | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const toast = useCallback((message: string) => {
    const id = ++seq.current;
    setItems((all) => [...all, { id, message }]);
    setTimeout(() => setItems((all) => all.filter((t) => t.id !== id)), 4500);
  }, []);
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-24 right-5 z-[100] flex max-w-sm flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-lg">
            <Check className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" /><span>{t.message}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast must be used inside <ToastProvider>');
  return v;
}
