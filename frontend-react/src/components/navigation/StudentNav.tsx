import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, BookText, ClipboardCheck, FlaskConical, LayoutGrid, Lightbulb, LineChart, Zap, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { initialsOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { appConfig } from '@/config/app';

/**
 * The student navigation, in the Classic order and with the Classic colours: ten entries in a capsule in the header (desktop) and the same ten as a
 * list in the mobile panel. Every destination is a real route of this app; none of them names a course (the course comes from the page itself).
 * `match` lists the paths that keep an entry highlighted (a practice quiz belongs to Materials, a follow-up quiz to the Diagnostic, ...).
 */
export interface NavItem { id: string; label: string; to: string; icon: LucideIcon; tone: string; hover?: string; match: string[]; end?: boolean }
export const NAV: NavItem[] = [
  { id: 'navDashboard', label: 'Dashboard', to: '/', icon: LayoutGrid, tone: 'text-brand-700', match: ['/'], end: true },
  { id: 'navCourseOverview', label: 'Course Overview', to: '/course', icon: BookOpen, tone: 'text-brand-700', match: ['/course', '/courses/'] },
  { id: 'navMyCourses', label: 'My Courses', to: '/courses', icon: BookText, tone: 'text-brand-600', match: ['/courses'], end: true },
  { id: 'navWeakTopics', label: 'Weak Topics', to: '/gaps', icon: Zap, tone: 'text-amber-500', match: ['/gaps'] },
  { id: 'navDiagQuiz', label: 'Diagnostic Quiz', to: '/diagnostic', icon: ClipboardCheck, tone: 'text-brand-600', match: ['/diagnostic', '/follow-up'] },
  { id: 'navPracticeHub', label: 'Practice Hub', to: '/materials', icon: Lightbulb, tone: 'text-emerald-500', match: ['/practice'] },
  { id: 'navAiPlan', label: 'AI Study Plan', to: '/study-plan', icon: FlaskConical, tone: 'text-brand-600', match: ['/study-plan'] },
  { id: 'navMaterials', label: 'Materials', to: '/materials', icon: BookOpen, tone: 'text-emerald-600', hover: 'hover:text-emerald-700', match: ['/materials'] },
  { id: 'navAssessments', label: 'Assessments', to: '/assessments', icon: ClipboardCheck, tone: 'text-red-500', hover: 'hover:text-red-700', match: ['/assessments', '/final-test', '/testing'] },
  { id: 'navProgress', label: 'Progress', to: '/progress', icon: LineChart, tone: 'text-brand-700', match: ['/progress'] },
];

const inside = (path: string, base: string) => (base.endsWith('/') ? path.startsWith(base) : path === base || path.startsWith(base + '/'));
/** The entry a path belongs to (the most specific match wins), or undefined for a screen that has no entry (for example the profile). */
export function activeNavId(pathname: string): string | undefined {
  let best: { id: string; len: number } | undefined;
  for (const n of NAV) for (const m of n.match) {
    const hit = n.end ? pathname === m : inside(pathname, m);
    if (hit && (!best || m.length > best.len)) best = { id: n.id, len: m.length };
  }
  return best?.id;
}

/** The desktop capsule (the Classic "main interactive navigation capsule"). */
export function NavCapsule() {
  const active = activeNavId(useLocation().pathname);
  const ref = useRef<HTMLElement>(null);
  // the capsule scrolls sideways when the window is narrow (as in Classic): keep the current page's entry in view
  useEffect(() => { const el = active ? ref.current?.querySelector<HTMLElement>('[aria-current="page"]') : null; el?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }); }, [active]);
  return (
    <nav ref={ref} id="studentNav" aria-label="Main" className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-slate-100/90 p-1.5 text-xs font-bold text-slate-600 lg:flex">
      {NAV.map((n) => (
        <Link key={n.id} id={n.id} to={n.to} aria-current={active === n.id ? 'page' : undefined}
          className={cn('flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-center transition-all duration-150 ls-focus-ring hover:bg-white hover:shadow-sm', n.hover ?? 'hover:text-brand-700', active === n.id && 'bg-white text-brand-700 shadow-sm')}>
          <n.icon className={cn('h-3.5 w-3.5 shrink-0', n.tone)} strokeWidth={2} aria-hidden="true" />
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

/** The mobile panel list: the same entries, one per row (the Classic mobile navigation panel). */
export function NavPanelList({ onPick }: { onPick?: () => void }) {
  const active = activeNavId(useLocation().pathname);
  return (
    <nav aria-label="Mobile navigation" className="mx-auto flex max-w-[1440px] flex-col divide-y divide-slate-100 px-4 py-2">
      {NAV.map((n) => (
        <Link key={n.id} to={n.to} onClick={onPick} aria-current={active === n.id ? 'page' : undefined}
          className={cn('flex items-center gap-2.5 py-3 text-sm font-semibold ls-focus-ring', active === n.id ? 'text-brand-700' : 'text-slate-700')}>
          <n.icon className={cn('h-4 w-4 shrink-0', n.tone)} strokeWidth={2} aria-hidden="true" />
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

/** The signed-in student in the header: gradient initials, name with the green dot, and "student id • UIU" (Classic profile widget). */
export function ProfileWidget() {
  const { user } = useAuth();
  return (
    <Link to="/profile" title="View Student Profile" className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-1.5 pr-2.5 transition hover:bg-slate-100 ls-focus-ring">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-ls-gold via-brand-500 to-ls-deep text-[11px] font-extrabold text-ink ring-1 ring-brand-200" aria-hidden="true">{initialsOf(user?.name)}</span>
      <span className="hidden text-left leading-tight sm:block">
        <span className="flex items-center gap-1 text-xs font-bold text-slate-800"><span className="max-w-[9rem] truncate">{user?.name || user?.email || 'Student'}</span><span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" /></span>
        <span className="block text-[10px] font-semibold text-slate-600">{user?.studentId || '—'} • {appConfig.institution.shortName}</span>
      </span>
    </Link>
  );
}
