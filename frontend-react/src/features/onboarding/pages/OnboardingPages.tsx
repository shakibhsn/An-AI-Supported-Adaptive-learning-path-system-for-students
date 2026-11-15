import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { BarChart3, Check, CheckCircle2, CircleCheck, PencilLine, TrendingUp } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { useCourses } from '@/features/courses';
import { useLearningSession } from '@/features/learning-session';
import { addCoursesFor } from '@/features/courses';
import { DiagnosticIntroCard } from '@/features/diagnostic';
import { LogoMark } from '@/components/shared/Logo';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state';
import { cn } from '@/lib/utils';
import BrandGradientText from '@/components/shared/BrandGradientText';

const STEPS = ['Welcome', 'Courses', 'Diagnostic', 'Ready'];
/** The four setup steps as a progress strip, so a new student always sees where they are. */
function Steps({ current }: { current: number }) {
  return (
    <ol className="mb-6 flex items-center justify-center gap-2" aria-label={`Setup step ${current + 1} of ${STEPS.length}`}>
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === current ? 'step' : undefined}>
          <span className={cn('flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-bold', i < current ? 'bg-brand-600 text-white' : i === current ? 'bg-brand-500 text-ink' : 'bg-slate-200 text-slate-700')}>{i < current ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}</span>
          <span className={cn('hidden text-xs font-medium sm:inline', i === current ? 'text-slate-900' : 'text-slate-600')}>{s}</span>
          {i < STEPS.length - 1 && <span className="h-px w-5 bg-slate-300 sm:w-8" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}
const Narrow = ({ children, step }: { children: React.ReactNode; step: number }) => <div className="mx-auto mt-2 max-w-xl md:mt-8"><Steps current={step} />{children}</div>;

/** First-time setup, step 1 (classic "Welcome to LearnSight"). */
export function WelcomePage() {
  const basis: [string, React.ReactNode][] = [
    ['Assessment', <CircleCheck key="a" className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />],
    ['Topic Mastery', <BarChart3 key="b" className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />],
    ['Practice Performance', <PencilLine key="c" className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />],
    ['Learning Progress', <TrendingUp key="d" className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />],
  ];
  return (
    <Narrow step={0}>
      <Card className="p-8 text-center md:p-10" data-testid="welcome">
        <LogoMark className="mx-auto mb-5 h-16 w-16 rounded-xl p-1.5" />
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">Welcome to <BrandGradientText>LearnSight</BrandGradientText></h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">Let&apos;s understand your current learning level and build a learning path that adapts to your progress.</p>
        <p className="mb-3 mt-8 text-xs font-semibold uppercase tracking-wide text-slate-600">Your learning path will be based on</p>
        <ul className="grid grid-cols-2 gap-3 text-left">
          {basis.map(([label, icon]) => <li key={label} className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5">{icon}<span className="text-xs font-semibold text-slate-800">{label}</span></li>)}
        </ul>
        <Link to="/onboarding/courses" className={buttonVariants({ size: 'lg' }) + ' mt-8 w-full'}>Get Started →</Link>
      </Card>
    </Narrow>
  );
}

/** Step 2: choose the courses. Nothing is chosen for the student: a new account studies only what it picks (and can add more later). */
export function ChooseCoursesPage() {
  const { user } = useAuth();
  const { courses, loading, error, reload } = useCourses();
  const { startOnboarding } = useLearningSession();
  const navigate = useNavigate();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  function go() {
    const chosen = courses.filter((c) => picked.has(c.code.toLowerCase()));
    if (chosen.length === 0) return;
    addCoursesFor(user?.id, chosen.map((c) => c.id));
    startOnboarding(chosen.map((c) => c.code.toLowerCase()));
    navigate('/onboarding/diagnostic');
  }
  return (
    <Narrow step={1}>
      <Card className="p-8 md:p-10" data-testid="choose-courses">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">Choose Your Courses</h1>
        <p className="mb-6 mt-1 text-sm text-slate-600">Select the courses you&apos;re currently studying. You can add more later from My Courses.</p>
        {loading && <CardSkeleton rows={3} label="Loading courses…" className="border-0 p-0 shadow-none" />}
        {error && <ErrorState message={`Could not load courses: ${error}`} onRetry={reload} />}
        {!loading && !error && courses.length === 0 && <EmptyState>No courses are available for your account yet.</EmptyState>}
        <fieldset className="space-y-3" aria-label="Courses">
          {courses.map((c) => {
            const key = c.code.toLowerCase(); const on = picked.has(key);
            return (
              <label key={c.id} className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4 transition-colors', on ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white hover:bg-slate-50')}>
                <span className="flex min-w-0 items-center gap-3"><span className="flex h-9 min-w-9 items-center justify-center rounded-lg bg-white px-2 text-xs font-bold text-brand-700 ring-1 ring-brand-100">{c.code}</span><span className="min-w-0 text-sm font-medium text-slate-900">{c.name}</span></span>
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-brand-500" checked={on} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(key); else n.delete(key); return n; })} aria-label={`${c.code} ${c.name}`} />
              </label>
            );
          })}
        </fieldset>
        <Button size="lg" className="mt-6 w-full" onClick={go} disabled={picked.size === 0}>Continue →</Button>
        {picked.size === 0 && courses.length > 0 && <p className="mt-2 text-center text-xs text-slate-600">Choose at least one course to continue.</p>}
      </Card>
    </Narrow>
  );
}

/** Step 3: one diagnostic per chosen course, in order (a course stays queued until its diagnostic is actually completed). */
export function OnboardingDiagnosticPage() {
  const { onboardingQueue } = useLearningSession();
  const navigate = useNavigate();
  if (onboardingQueue.length === 0) return <Navigate to="/onboarding/ready" replace />;
  const code = onboardingQueue[0];
  return (
    <Narrow step={2}>
      <DiagnosticIntroCard code={code} onStart={() => navigate(`/diagnostic/${code}?start=1`)}>
        <p className="-mt-4 mb-6 text-xs text-slate-600">Course {code.toUpperCase()} · {onboardingQueue.length} diagnostic{onboardingQueue.length === 1 ? '' : 's'} left in your setup</p>
      </DiagnosticIntroCard>
    </Narrow>
  );
}

/** Step 4: the path is ready. */
export function OnboardingReadyPage() {
  const { endOnboarding } = useLearningSession();
  const navigate = useNavigate();
  return (
    <Narrow step={3}>
      <Card className="p-8 text-center md:p-10" data-testid="path-ready">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><CheckCircle2 className="h-7 w-7" aria-hidden="true" /></div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">Your personalized learning path is ready</h1>
        <p className="mx-auto mb-8 mt-2 max-w-sm text-sm text-slate-600">Based on your real diagnostic results, we&apos;ve built an adaptive learning path for each course you assessed.</p>
        <Button size="lg" className="w-full" onClick={() => { endOnboarding(); navigate('/'); }}>View Learning Path →</Button>
      </Card>
    </Narrow>
  );
}
