import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', {
  variants: {
    variant: {
      brand: 'border-brand-100 bg-brand-50 text-brand-700',
      solid: 'border-transparent bg-brand-700 text-white',
      neutral: 'border-slate-200 bg-slate-100 text-slate-600',
      success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      warning: 'border-amber-200 bg-amber-50 text-amber-800',
      danger: 'border-red-200 bg-red-50 text-red-700',
    },
  },
  defaultVariants: { variant: 'brand' },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}
export const Badge = ({ className, variant, ...props }: BadgeProps) => <span className={cn(badgeVariants({ variant }), className)} {...props} />;
