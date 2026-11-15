import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** "Let's understand your current level": the diagnostic entry card (the classic onboarding step), shared by onboarding and the Diagnostic screen. */
export default function DiagnosticIntroCard({ code, onStart, busy, children }: { code: string; onStart: () => void; busy?: boolean; children?: React.ReactNode }) {
  const facts: [string, string][] = [['Course', code.toUpperCase()], ['Questions', '10'], ['Type', 'Diagnostic Assessment'], ['Estimated Time', '~5-8 min']];
  return (
    <Card className="p-8 text-center md:p-10" data-testid="diag-intro">
      <h1 className="text-xl font-bold text-slate-900 md:text-2xl">Let's understand your current level</h1>
      <p className="mb-6 mt-2 text-sm text-slate-600">Before creating your learning path, complete a short diagnostic assessment.</p>
      <dl className="mb-8 grid grid-cols-2 gap-3 text-left">
        {facts.map(([k, v]) => <div key={k} className="rounded-xl border border-slate-100 bg-slate-50 p-3"><dt className="text-[11px] font-bold uppercase text-slate-600">{k}</dt><dd className="text-sm font-bold text-slate-800">{v}</dd></div>)}
      </dl>
      {children}
      <Button size="lg" className="w-full" onClick={onStart} disabled={busy}>{busy ? 'Loading questions…' : 'Start Diagnostic →'}</Button>
    </Card>
  );
}
