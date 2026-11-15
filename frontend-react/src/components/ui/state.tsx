import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** One loading / empty / error treatment for every screen, so the states look the same everywhere. */
export function LoadingState({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <p role="status" className={cn('flex items-center gap-2 text-sm text-slate-600', className)}>
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {label}
    </p>
  );
}
export function EmptyState({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('hub-card rounded-xl p-6 text-sm text-slate-600', className)}>{children}</div>;
}
export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700', className)}>
      {message}
      {onRetry && <button type="button" onClick={onRetry} className="ml-3 underline underline-offset-2">Try again</button>}
    </div>
  );
}
