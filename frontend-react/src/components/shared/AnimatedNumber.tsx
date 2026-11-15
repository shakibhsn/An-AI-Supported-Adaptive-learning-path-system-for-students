import { lazy, Suspense } from 'react';

// React Bits CountUp (and the `motion` library it uses) is a separate chunk, so the first screen does not wait for an animation library.
const CountUp = lazy(() => import('@/components/reactbits/CountUp'));
/** Starts downloading the count-up chunk in idle time (called once after the app has rendered). */
export function preloadAnimatedNumber(): void { void import('@/components/reactbits/CountUp'); }

/**
 * A whole number that counts up once (React Bits CountUp). It starts on load, not on scroll, so a number below the fold is never left at 0, and until
 * the animation code has arrived the final value is shown. Anyone who asked for reduced motion gets the final value immediately. Decorative only.
 */
export default function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  if (!Number.isFinite(value)) return <span className={className}>{String(value)}</span>;
  return (
    <Suspense fallback={<span className={className}>{value}</span>}>
      <CountUp to={value} duration={0.9} easing="easeOut" trigger="load" className={className} />
    </Suspense>
  );
}
