import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, UNAUTHORIZED_EVENT, clearToken, getToken, setToken } from '@/services/api/client';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { clearLearningSession } from '@/features/learning-session';
import { markSessionExpired } from '@/services/auth/signInFlag';
import type { AuthResult, User } from '@/types/api';
import { authApi } from '@/features/auth/services/authApi';

type Status = 'loading' | 'authed' | 'anon';
export interface RegisterInput { name: string; studentId: string; universityEmail: string; password: string; confirmPassword: string }
interface AuthContextValue {
  user: User | null;
  status: Status;
  login: (email: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  /** merge changed account fields (for example the name after an edit) into the signed-in user */
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>(() => (getToken() ? 'loading' : 'anon'));

  // session restore (a refresh keeps the login): GET /auth/me is the source of truth for who is logged in
  useEffect(() => {
    if (!getToken()) { setStatus('anon'); return; }
    let cancelled = false;
    authApi.me<User>()
      .then((me) => { if (!cancelled) { setUser(me); setStatus('authed'); } })
      .catch((e) => { if (cancelled) return; if (e instanceof ApiError && e.status === 401) { clearToken(); markSessionExpired(); } setUser(null); setStatus('anon'); });
    return () => { cancelled = true; };
  }, []);

  // an expired session anywhere returns to the login page
  useEffect(() => {
    const onExpired = () => { if (getToken()) markSessionExpired(); clearToken(); clearLearningSession(); void studyGuard.end(); setUser(null); setStatus('anon'); };   // learner data is cleared too: nothing protected stays in memory
    window.addEventListener(UNAUTHORIZED_EVENT, onExpired);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onExpired);
  }, []);

  const finish = useCallback((r: AuthResult) => { setToken(r.token); setUser(r.user); setStatus('authed'); }, []);
  const login = useCallback(async (email: string, password: string) => {
    finish(await authApi.login<AuthResult>({ auth: false, body: { email: email.trim(), password: password.trim() } }));
  }, [finish]);
  const register = useCallback(async (input: RegisterInput) => {
    finish(await authApi.register<AuthResult>({ auth: false, body: { name: input.name.trim(), studentId: input.studentId.trim(), universityEmail: input.universityEmail.trim(), password: input.password.trim(), confirmPassword: input.confirmPassword.trim() } }));
  }, [finish]);
  const logout = useCallback(async () => {
    await studyGuard.end();
    try { await authApi.logout(); } catch { /* a real logout must always succeed client-side */ }
    clearToken(); clearLearningSession(); setUser(null); setStatus('anon');
  }, []);

  const updateUser = useCallback((patch: Partial<User>) => setUser((u) => (u ? { ...u, ...patch } : u)), []);
  const value = useMemo(() => ({ user, status, login, register, logout, updateUser }), [user, status, login, register, logout, updateUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
