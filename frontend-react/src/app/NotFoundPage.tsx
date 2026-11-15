import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function NotFoundPage() {
  return (
    <div className="hub-card mx-auto mt-8 max-w-xl rounded-xl p-8 text-center">
      <h1 className="text-xl font-bold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">That page does not exist in the new LearnSight frontend.</p>
      <a href="/" className={cn(buttonVariants({ size: 'md' }), 'mt-5')}>Go to the dashboard</a>
    </div>
  );
}
