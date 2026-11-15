import { cn } from '@/lib/utils';

/** A grey placeholder block: loading screens reserve the space the content will take, so nothing jumps when data arrives. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('ls-skeleton', className)} />;
}

/** A card-shaped loading placeholder with an accessible status message. */
export function CardSkeleton({ rows = 3, label = 'Loading…', className }: { rows?: number; label?: string; className?: string }) {
  return (
    <div role="status" className={cn('hub-card space-y-3 rounded-xl p-5', className)}>
      <span className="sr-only">{label}</span>
      <Skeleton className="h-4 w-1/3" />
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={cn('h-3', i % 2 ? 'w-4/5' : 'w-full')} />)}
    </div>
  );
}
