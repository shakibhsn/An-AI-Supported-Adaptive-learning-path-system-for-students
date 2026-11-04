import 'dotenv/config';
import { app } from './app';
import { startAssessmentSweeper } from './services/assessmentSession.service';
import { timedAssessmentEnabled } from './services/assessmentTiming.service';

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
  console.log(`Adaptive Learning Path backend listening on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
});

// Timed assessments: finalise overdue / over-hidden attempts even if the student's browser is gone (also survives a restart).
if (timedAssessmentEnabled()) startAssessmentSweeper();
