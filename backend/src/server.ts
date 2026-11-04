import 'dotenv/config';
import { app } from './app';
import { startAssessmentSweeper, timerInfrastructureReady, logTimerInfrastructureMissing } from './services/assessmentSession.service';
import { timedAssessmentEnabled } from './services/assessmentTiming.service';

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
  console.log(`Adaptive Learning Path backend listening on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
});

// Timed assessments: finalise overdue / over-hidden attempts even if the student's browser is gone (also survives a restart).
if (timedAssessmentEnabled()) {
  startAssessmentSweeper();
  // Fail loudly at startup, not at the first student: flag on but the timer table is missing => new exams are refused.
  timerInfrastructureReady().then((ok) => { if (!ok) logTimerInfrastructureMissing(); }).catch(() => logTimerInfrastructureMissing());
}
