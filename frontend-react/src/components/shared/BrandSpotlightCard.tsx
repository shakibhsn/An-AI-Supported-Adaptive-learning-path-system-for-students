import type { CSSProperties, HTMLAttributes } from 'react';
import SpotlightCard from '@/components/reactbits/SpotlightCard';
import { useTheme } from '@/app/theme/ThemeContext';
import { cn } from '@/lib/utils';

/**
 * A LearnSight card with the React Bits spotlight: a soft brand-orange (#FF9A00) light follows the pointer or keyboard focus. It looks exactly like
 * `.hub-card` (same surface, border and shadow in light and dark mode), so it can replace a Card without a visual jump. The light sits BEHIND the
 * content at low intensity (text contrast is unchanged), it is decorative only (aria-hidden), and React Bits turns the motion off when the user asks
 * for reduced motion.
 */
const SURFACE = {
  light: { '--spotlight-card-surface': '#ffffff', '--spotlight-card-border': 'rgba(219, 234, 254, 0.85)', '--spotlight-card-shadow': '0 4px 20px -4px rgba(15, 23, 42, 0.04), 0 2px 6px -1px rgba(15, 23, 42, 0.02)' },
  dark: { '--spotlight-card-surface': '#1e293b', '--spotlight-card-border': '#334155', '--spotlight-card-shadow': '0 8px 24px -8px rgba(2, 6, 23, 0.45)' },
} as const;

export default function BrandSpotlightCard({ className, style, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const { mode } = useTheme();
  return (
    <SpotlightCard
      {...rest}
      theme={mode === 'dark' ? 'dark' : 'light'}
      spotlightColor="#FF9A00"
      intensity={mode === 'dark' ? 0.12 : 0.35}
      spotlightSize={260}
      borderGlow={0.5}
      flare={false}
      className={cn('rounded-2xl p-0', className)}
      style={{ ...SURFACE[mode === 'dark' ? 'dark' : 'light'], ...style } as CSSProperties}
    />
  );
}
