import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import type { OnboardingPath } from '@/types/api';
import PathList from './PathList';

/** Step 4: saved. A clear "Start Learning" action opens the recommended first topic; nothing here is a test. */
export default function DoneStep({ path, courseCode, courseName, onStart, onChange }: { path: OnboardingPath; courseCode: string; courseName: string; onStart: () => void; onChange: () => void }) {
  const first = path.items.find((i) => i.topicId === path.recommendedStartTopicId) ?? path.items[0];
  return (
    <div data-testid="onb-step-done" className="text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><CheckCircle2 className="h-7 w-7" aria-hidden="true" /></div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl" id="onbHeading" tabIndex={-1}>Your learning path is ready</h1>
      <p className="mx-auto mb-5 mt-2 max-w-md text-sm text-slate-600" id="onbDoneText">{courseName} is now in your courses{first ? <>, and your path starts with <strong>{first.name}</strong>.</> : '.'} You can start studying right away; no test is needed first.</p>
      {path.items.length > 0 && <div className="mb-5 text-left"><PathList path={path} /></div>}
      <Button size="lg" className="w-full" id="onbStart" onClick={onStart}>{first ? `Start Learning: ${first.name}` : 'Start Learning'} →</Button>
      <div className="mt-3 flex flex-col items-center gap-2 text-xs sm:flex-row sm:justify-center">
        <Link to="/" className={buttonVariants({ variant: 'outline', size: 'sm' })} id="onbToDashboard">Go to my dashboard</Link>
        <button type="button" className="font-semibold text-brand-700 underline-offset-2 hover:underline" id="onbChange" onClick={onChange}>Change my selections</button>
      </div>
      <p className="mt-4 text-[11px] text-slate-600">Want a more precise plan? You can take an optional diagnostic for {courseCode.toUpperCase()} any time from the Learning Gaps page. It is never required.</p>
    </div>
  );
}
