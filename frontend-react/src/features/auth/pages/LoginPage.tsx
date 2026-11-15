import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AlertCircle, AtSign, Lock, LogOut, Moon, Sun } from 'lucide-react';
import Logo from '@/components/shared/Logo';
import { useAuth } from '@/features/auth/AuthContext';
import { useTheme } from '@/app/theme/ThemeContext';
import { consumeSessionExpired, markJustSignedIn } from '@/services/auth/signInFlag';
import { cn } from '@/lib/utils';
import { appConfig } from '@/config/app';
import markUrl from '@/assets/learnsight-mark-160.png';

type Mode = 'login' | 'signup';

/** The Classic input: soft grey fill that turns white on focus, an optional leading icon, and (for passwords) a "Show" toggle. */
const FIELD = 'w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm text-slate-800 placeholder:text-slate-500 transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500';
const LABEL = 'mb-1.5 block text-xs font-bold text-slate-700';

function PasswordField({ id, label, value, onChange, autoComplete, required, icon }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string; required?: boolean; icon?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative">
        {icon && <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-500" aria-hidden="true"><Lock className="h-4 w-4" /></span>}
        <input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder="••••••••" autoComplete={autoComplete} required={required} className={cn(FIELD, 'pr-14', icon ? 'pl-10' : 'px-4')} />
        <button type="button" onClick={() => setShown((s) => !s)} aria-pressed={shown} className="absolute right-3 top-1/2 -translate-y-1/2 rounded text-[11px] font-bold text-brand-700 hover:underline ls-focus-ring">
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

/** Sign in / sign up (the Classic centered card). Signed-out visitors see only the brand bar, never the student navigation. */
export default function LoginPage() {
  const { user, status, login, register } = useAuth();
  const { mode: theme, toggle } = useTheme();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(() => consumeSessionExpired());   // the session ended by itself (not a Logout): say so once

  if (status === 'authed' && user) return <Navigate to={(location.state as { from?: string } | null)?.from || '/'} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (mode === 'signup') await register({ name, studentId, universityEmail: email, password, confirmPassword: confirm });
      else await login(email, password);
      const from = (location.state as { from?: string } | null)?.from;
      if (!from || from === '/') { markJustSignedIn(); }   // set at a successful sign-in so the dashboard can send a brand-new student to the first-time setup once
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-50">
        <div className="h-[3px] w-full bg-gradient-to-r from-ls-gold via-brand-500 to-ls-deep" aria-hidden="true" />
        <div className="border-b border-slate-200/90 bg-white/95 px-4 py-2.5 shadow-[0_4px_24px_-4px_rgba(15,23,42,0.06)] backdrop-blur-xl sm:px-8">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
            <Logo />
            <div className="flex shrink-0 items-center gap-2.5">
              <button type="button" onClick={toggle} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-brand-700 ls-focus-ring">
                {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
              </button>
              {/* the Classic login header keeps its (empty) profile chip and the logout button */}
              <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
                <span className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-1.5" aria-hidden="true">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-ls-gold via-brand-500 to-ls-deep text-[11px] font-extrabold text-ink ring-1 ring-brand-200">—</span>
                </span>
                <button type="button" aria-label="Logout" title="Log out" onClick={() => { setEmail(''); setPassword(''); setError(''); setExpired(false); }}
                  className="flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-500 transition hover:bg-red-50 hover:text-red-600 ls-focus-ring">
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1440px] flex-1 items-center p-3 sm:p-4 md:p-6">
        <div className="relative flex w-full flex-1 items-center justify-center overflow-hidden py-2">
          <div className="pointer-events-none absolute -left-10 -top-10 h-72 w-72 rounded-full bg-brand-400/10 blur-3xl" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-10 -right-10 h-72 w-72 rounded-full bg-brand-600/10 blur-3xl" aria-hidden="true" />

          <div className="hub-card relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-brand-100 bg-white/95 p-5 text-center shadow-lg shadow-brand-900/5 backdrop-blur sm:p-6">
            <img src={markUrl} width={160} height={120} alt="LearnSight logo" className="mx-auto mb-2 h-16 w-16 rounded-full bg-white object-cover p-1 shadow-sm ring-2 ring-brand-50" />
            <h1 className="ls-wordmark text-2xl font-extrabold tracking-tight"><span>Learn</span><span className="brand-sight">Sight</span></h1>
            <p className="mb-3 text-xs font-bold text-brand-700">{appConfig.brand.tagline}</p>
            <h2 className="mb-1 text-base font-bold tracking-tight text-slate-900">Student Portal Login</h2>
            <p className="mb-4 text-xs leading-relaxed text-slate-500">Enter your university credentials to access the academic diagnostic system.</p>

            <div role="tablist" aria-label="Log in or sign up" className="mb-4 flex justify-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold">
              {(['login', 'signup'] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(''); }}
                  className={cn('flex-1 rounded-lg py-2 transition ls-focus-ring', mode === m ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-brand-700')}>
                  {m === 'login' ? 'Log In' : 'Sign Up'}
                </button>
              ))}
            </div>

            {expired && !error && (
              <div role="status" id="sessionExpiredNotice" className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs font-semibold text-amber-900">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> <span>Your session has expired. Please sign in again.</span>
              </div>
            )}
            {error && (
              <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-left text-xs font-semibold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" /> <span>{error}</span>
              </div>
            )}

            <form onSubmit={onSubmit} className="mb-1 space-y-3 text-left">
              {mode === 'signup' && (
                <>
                  <div><label htmlFor="signupName" className={LABEL}>Full Name</label><input id="signupName" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" autoComplete="name" required className={cn(FIELD, 'px-4')} /></div>
                  <div>
                    <label htmlFor="signupStudentId" className={LABEL}>Student ID</label>
                    <input id="signupStudentId" value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="e.g. 223210" aria-describedby="signupStudentIdHint" className={cn(FIELD, 'px-4')} />
                    <p id="signupStudentIdHint" className="mt-1 text-[11px] text-slate-500">Public sign-up creates student accounts only. Developer/Admin access is managed separately; an account is already configured.</p>
                  </div>
                </>
              )}
              <div>
                <label htmlFor="loginEmail" className={LABEL}>University Student Email</label>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-500" aria-hidden="true"><AtSign className="h-4 w-4" /></span>
                  <input id="loginEmail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`e.g. ${appConfig.institution.emailExample}`} autoComplete="username" required className={cn(FIELD, 'pl-10 pr-4')} />
                </div>
              </div>
              <PasswordField id="loginPassword" label="Password" value={password} onChange={setPassword} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required icon />
              {mode === 'signup' && <PasswordField id="signupConfirmPassword" label="Confirm Password" value={confirm} onChange={setConfirm} autoComplete="new-password" required />}
              <div className="pt-1">
                <button type="submit" disabled={busy} className="w-full rounded-xl bg-brand-500 py-2.5 text-sm font-bold text-ink shadow-sm shadow-brand-500/20 transition hover:bg-brand-400 hover:shadow-md hover:shadow-brand-500/30 disabled:opacity-60 ls-focus-ring">
                  {busy ? (mode === 'signup' ? 'Creating account...' : 'Logging in...') : (mode === 'signup' ? 'Create Account' : 'Login')}
                </button>
              </div>
            </form>

            <div className="mt-2 border-t border-slate-100 pt-3 text-center text-xs text-slate-500">
              <div className="font-bold tracking-[0.14em] text-slate-600">{appConfig.institution.name.toUpperCase()}</div>
              <div className="mt-0.5">{appConfig.institution.department}</div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
