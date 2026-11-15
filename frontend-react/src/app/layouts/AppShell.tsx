import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut, Menu, Moon, Sparkles, Sun, X } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { CoursesProvider, useCourses } from '@/features/courses';
import { useTheme } from '@/app/theme/ThemeContext';
import { AssistantProvider, useAssistantTarget } from '@/features/ai-assistant';
import { FloatingAssistant } from '@/features/ai-assistant';
import { LearningSessionProvider } from '@/features/learning-session';
import Logo from '@/components/shared/Logo';
import RouteAnnouncer from '@/components/feedback/RouteAnnouncer';
import { Hint } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { NavCapsule, NavPanelList, ProfileWidget } from '@/components/navigation/StudentNav';

const ICON_BTN = 'flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-brand-700 ls-focus-ring';

/**
 * The app frame, rebuilt from the Classic header: a sticky glass bar under a 3 px gold-to-deep-orange hairline, the brand block on the left, the
 * navigation capsule in the middle (desktop) or the menu panel (below 1024 px), then Ask AI, the theme toggle, Back, the profile widget and Logout.
 * A Developer / Admin account sees the "Developer console" badge instead of the student navigation, exactly as in Classic.
 */
function Shell() {
  const { user, logout } = useAuth();
  const { courses } = useCourses();
  const { mode, toggle } = useTheme();
  const { setOpen, hidden } = useAssistantTarget();
  const location = useLocation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const staff = user?.role === 'DEVELOPER' || user?.role === 'ADMIN';
  const onboarding = /^\/(welcome|onboarding)(\/|$)/.test(location.pathname);
  // Classic shows no Back button on the dashboard, in first-time setup or in the Developer console
  const showBack = location.pathname !== '/' && !onboarding && !staff;
  // the assistant is a learning aid: not during first-time setup or a running quiz (as in Classic)
  const assistantAllowed = !staff && !hidden && !onboarding;

  useEffect(() => { setMenu(false); }, [location.pathname]);
  useEffect(() => {                                    // Escape closes the menu panel and returns focus to its button
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(false); menuBtn.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menu]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* keyboard users skip the header and its navigation: visible only while it has focus */}
      <a href="#main-content" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); mainRef.current?.scrollIntoView?.({ block: 'start' }); }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-brand-700 focus:shadow-lg ls-focus-ring">Skip to main content</a>
      <RouteAnnouncer />
      <header className="sticky top-0 z-50">
        <div className="h-[3px] w-full bg-gradient-to-r from-ls-gold via-brand-500 to-ls-deep" aria-hidden="true" />
        <div className="border-b border-slate-200/90 bg-white/95 px-4 py-2.5 shadow-[0_4px_24px_-4px_rgba(15,23,42,0.06)] backdrop-blur-xl sm:px-8">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 lg:flex-nowrap">
            <Link to={staff ? '/dev' : '/'} className="min-w-0 rounded-lg ls-focus-ring" title="LearnSight - An AI Adaptive Learning Path System for Students. Go to Dashboard">
              <Logo pill={staff ? { text: 'Developer console', cls: 'bg-violet-600' } : undefined} />
            </Link>

            {!staff && <NavCapsule />}

            <div className="flex shrink-0 items-center gap-2.5">
              {/* while the assistant is hidden (a running quiz, first-time setup) the chip's width stays reserved, so the header does not reflow when a quiz opens */}
              {!assistantAllowed && !staff && <span className="hidden w-[6.1rem] md:block" aria-hidden="true" />}
              {assistantAllowed && (
                <button type="button" onClick={() => setOpen(true)} id="askAiChip" title="Open LearnSight AI Assistant"
                  className="hidden items-center gap-1.5 rounded-xl border border-brand-200/80 bg-brand-50 px-3 py-2 text-xs font-bold text-brand-700 transition-all hover:bg-brand-100 md:flex ls-focus-ring">
                  <span className="relative flex h-2 w-2" aria-hidden="true"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-300 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-brand-500" /></span>
                  <Sparkles className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" /> Ask AI
                </button>
              )}
              <Hint label={mode === 'dark' ? 'Light mode' : 'Dark mode'}>
                <button type="button" onClick={toggle} id="themeToggle" className={ICON_BTN} aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
                  {mode === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
                </button>
              </Hint>
              {!staff && (
                <button ref={menuBtn} type="button" id="mobileMenuBtn" className={cn(ICON_BTN, 'lg:hidden')} aria-label={menu ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menu} aria-controls="mobileNav" onClick={() => setMenu((m) => !m)}>
                  {menu ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
                </button>
              )}
              {showBack && (
                <Hint label="Go back"><button type="button" onClick={() => navigate(-1)} aria-label="Go back" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:bg-white ls-focus-ring"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />Back</button></Hint>
              )}
              <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
                {!staff && <ProfileWidget />}
                {staff && <span className="hidden rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800 sm:block">{user?.name || user?.email} · {user?.role === 'ADMIN' ? 'Admin' : 'Developer'}</span>}
                <Hint label="Logout">
                  <button type="button" onClick={() => void logout()} aria-label="Logout" className="flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-500 transition hover:bg-red-50 hover:text-red-600 ls-focus-ring">
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden md:inline">Logout</span>
                  </button>
                </Hint>
              </div>
            </div>
          </div>
        </div>
        {!staff && menu && (
          <div id="mobileNav" className="border-b border-slate-200/90 bg-white shadow-sm lg:hidden">
            <NavPanelList onPick={() => setMenu(false)} />
          </div>
        )}
      </header>

      <main id="main-content" ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 p-4 outline-none md:p-8">
        <div key={location.pathname.split('/')[1] ?? ''} className="screen-in">   {/* one fade per SCREEN: a course-tab switch inside a screen keeps the page (and its in-memory answers) */}<Outlet /></div>
      </main>
      {assistantAllowed && <FloatingAssistant courses={courses} />}
    </div>
  );
}

export default function AppShell() {
  return <CoursesProvider><LearningSessionProvider><AssistantProvider><Shell /></AssistantProvider></LearningSessionProvider></CoursesProvider>;
}
