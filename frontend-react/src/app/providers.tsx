import type { ReactNode } from 'react';
import { AuthProvider } from '@/features/auth';
import { ThemeProvider } from '@/app/theme/ThemeContext';
import { ToastProvider } from '@/components/feedback/ToastContext';
import { TooltipProvider } from '@/components/ui/tooltip';

/** App-wide providers, outermost first: theme (applies before anything renders), toasts, then the signed-in session. Course data, the learning
 *  session and the AI assistant are provided by the signed-in layout (AppShell), because they only exist for a signed-in user. */
export default function AppProviders({ children }: { children: ReactNode }) {
  return <ThemeProvider><TooltipProvider delayDuration={300}><ToastProvider><AuthProvider>{children}</AuthProvider></ToastProvider></TooltipProvider></ThemeProvider>;
}
