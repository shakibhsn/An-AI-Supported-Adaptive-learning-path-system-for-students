import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { LoadingState } from '@/components/ui/state';

/** Display routing only: the server authorises every API call on its own. */
export const isStaff = (role?: string) => role === 'DEVELOPER' || role === 'ADMIN';

/** Only a signed-in user reaches the app; the session is restored from the token, and an expired one returns to the login page. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <div className="flex min-h-screen items-center justify-center"><LoadingState label="Restoring your session…" /></div>;
  if (status === 'anon') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** Developer / Admin accounts have their own screen, the Developer console (as in the classic app); the student screens send them there. */
export function RoleGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (isStaff(user?.role)) return <Navigate to="/dev" replace />;
  return <>{children}</>;
}

/** The Developer console is for Developer / Admin accounts; a student is sent to the dashboard (the server refuses its calls anyway). */
export function StaffGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!isStaff(user?.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
