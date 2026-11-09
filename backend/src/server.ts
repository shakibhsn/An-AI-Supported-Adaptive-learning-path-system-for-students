import 'dotenv/config';
import { app } from './app';
import { startAssessmentSweeper, timerInfrastructureReady, logTimerInfrastructureMissing } from './services/assessmentSession.service';
import { startExamSweeper } from './services/exam.service';
import { timedAssessmentEnabled } from './services/assessmentTiming.service';
import { startV2Worker } from './services/v2/runtime';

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

// Full Topic Exam: finalise overdue attempts even if the student's browser is gone (also survives a restart). Harmless before the exam tables exist.
startExamSweeper();

// Course exam (Option B): grading worker + overdue-attempt sweeper. Does nothing unless COURSE_EXAM_V2_ENABLED=true and the 17 tables exist.
startV2Worker();
