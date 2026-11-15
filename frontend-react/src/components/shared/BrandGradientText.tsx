import type { ReactNode } from 'react';
import GradientText from '@/components/reactbits/GradientText';

/**
 * Brand gradient lettering (React Bits GradientText) for LARGE headings only. It uses the deep end of the LearnSight palette (#FF4D00 -> #FF0000),
 * which passes the 3:1 contrast needed for large text on both the light and the dark background; the lighter brand colours (#FFC100, #FF9A00)
 * would not, so they are not used for text. The colour drifts slowly and stops for reduced motion.
 */
export default function BrandGradientText({ children, className }: { children: ReactNode; className?: string }) {
  return <GradientText colors={['#FF4D00', '#FF0000', '#E8460A', '#FF4D00']} animationSpeed={10} className={className}>{children}</GradientText>;
}
