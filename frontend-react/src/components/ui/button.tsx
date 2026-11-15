import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// shadcn/ui Button with the LearnSight variants. Primary orange (#FF7400) carries dark text: white on it is only 2.7:1 (below WCAG AA).
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl font-bold transition-all ls-focus-ring disabled:pointer-events-none disabled:opacity-60',
  {
    variants: {
      variant: {
        primary: 'bg-brand-500 text-ink shadow-sm hover:bg-brand-400',
        secondary: 'border border-brand-100 bg-brand-50 text-brand-700 hover:bg-brand-100',
        outline: 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-brand-700',
        ghost: 'text-slate-700 hover:bg-slate-100',
        destructive: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
      },
      size: { sm: 'min-h-9 px-3 py-2 text-xs', md: 'min-h-10 px-4 py-2.5 text-sm', lg: 'min-h-12 px-6 py-3 text-sm', icon: 'h-10 w-10' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { asChild?: boolean }

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild = false, type, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...(asChild ? {} : { type: type ?? 'button' })} {...props} />;
});
Button.displayName = 'Button';
export { buttonVariants };
