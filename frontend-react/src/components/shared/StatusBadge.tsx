import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Mastery status bands (the classic app's badge-mastered / developing / weak / critical). One mapping for every screen. */
const VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  Mastered: 'success', Developing: 'warning', 'Needs Improvement': 'warning', 'Weak/Critical': 'danger', 'Not Started': 'neutral',
};
export function statusVariant(status: string): 'success' | 'warning' | 'danger' | 'neutral' { return VARIANT[status] ?? 'danger'; }

export default function StatusBadge({ status, children, className }: { status: string; children?: React.ReactNode; className?: string }) {
  return <Badge variant={statusVariant(status)} className={cn(className)}>{children ?? status}</Badge>;
}
