import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/state';

/** A titled card section (Progress hub, Profile). `spacerWhenNoSub` keeps the Profile layout: a small gap under a title that has no subtitle. */
export function SectionCard({ title, sub, action, children, id, spacerWhenNoSub = false }: { title: string; sub?: string; action?: ReactNode; children: ReactNode; id?: string; spacerWhenNoSub?: boolean }) {
  return (
    <Card className="p-6" id={id}>
      <div className="mb-1 flex items-center justify-between gap-3"><h2 className="text-base font-bold text-slate-900">{title}</h2>{action}</div>
      {sub && <p className="mb-4 text-xs text-slate-600">{sub}</p>}
      {!sub && spacerWhenNoSub && <div className="mb-3" />}
      {children}
    </Card>
  );
}

/** Loading / error wrapper for ONE section, so a failure in one section never blanks the others (retry is offered in place). */
export function AsyncSection<T>({ state, what, children }: { state: { data: T | null; error: string | null; loading: boolean; reload: () => void }; what: string; children: (d: T) => ReactNode }) {
  if (state.loading) return <LoadingState />;
  if (state.error) return <ErrorState message={`Could not load ${what}: ${state.error}`} onRetry={state.reload} />;
  return <>{state.data !== null && children(state.data)}</>;
}
