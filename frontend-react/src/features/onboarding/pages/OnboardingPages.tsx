import { Navigate, useNavigate } from 'react-router-dom';
import { useLearningSession } from '@/features/learning-session';
import { DiagnosticIntroCard } from '@/features/diagnostic';
import OnboardingSteps from '@/features/onboarding/components/OnboardingSteps';

/**
 * The OPTIONAL diagnostic. It is no longer part of first-time setup (the wizard, /onboarding, never asks for a test); this screen only remains so that an
 * older bookmark or an explicitly started diagnostic queue still works. With nothing queued it simply returns to the dashboard.
 */
export function OnboardingDiagnosticPage() {
  const { onboardingQueue } = useLearningSession();
  const navigate = useNavigate();
  if (onboardingQueue.length === 0) return <Navigate to="/" replace />;
  const code = onboardingQueue[0];
  return (
    <div className="mx-auto mt-2 max-w-xl md:mt-8">
      <OnboardingSteps current={1} />
      <DiagnosticIntroCard code={code} onStart={() => navigate(`/diagnostic/${code}?start=1`)}>
        <p className="-mt-4 mb-6 text-xs text-slate-600">Course {code.toUpperCase()} · optional diagnostic · {onboardingQueue.length} left</p>
      </DiagnosticIntroCard>
    </div>
  );
}
