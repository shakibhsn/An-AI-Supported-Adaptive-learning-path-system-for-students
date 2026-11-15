import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** The Classic breadcrumb row: "Dashboard › Current page" in small grey text, the current page bold. Pass the trail's earlier links; the last item is the page. */
export function Breadcrumb({ trail, current, className }: { trail?: { label: string; to: string }[]; current: ReactNode; className?: string }) {
  const items = trail ?? [{ label: 'Dashboard', to: '/' }];
  return (
    <nav aria-label="Breadcrumb" className={cn('flex items-center gap-2 text-xs text-slate-600', className)}>
      {items.map((i) => (<span key={i.to} className="contents"><Link to={i.to} className="hover:underline">{i.label}</Link><span aria-hidden="true">›</span></span>))}
      <span className="font-semibold text-slate-800" aria-current="page">{current}</span>
    </nav>
  );
}

/**
 * The Classic page heading. `card` (Assessments, My Courses): a white card with a 20-24 px title. `plain` (Progress, Profile): the title (24-30 px)
 * straight on the page background. Both: a grey description and the page's main actions on the right.
 */
export default function PageHeader({ title, description, actions, className, id, variant = 'card' }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string; id?: string; variant?: 'card' | 'plain';
}) {
  const card = variant === 'card';
  return (
    <div className={cn('flex flex-col justify-between gap-4 sm:flex-row', card ? 'hub-card rounded-2xl p-6 sm:items-center' : 'sm:items-start', className)}>
      <div className="min-w-0">
        <h1 id={id} className={cn('font-bold text-slate-900', card ? 'text-xl md:text-2xl' : 'text-2xl md:text-3xl')}>{title}</h1>
        {description && <p className={cn('mt-1 text-sm', card ? 'text-slate-500' : 'text-slate-600')}>{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
