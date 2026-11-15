import 'dotenv/config';
import { app } from './app';
import { startAssessmentSweeper, stopAssessmentSweeper, timerInfrastructureReady, logTimerInfrastructureMissing } from './services/assessmentSession.service';
import { startExamSweeper, stopExamSweeper } from './services/exam.service';
import { startFinalTestGradingWorker, stopFinalTestGradingWorker } from './services/finalTestGrading.service';
import { timedAssessmentEnabled } from './services/assessmentTiming.service';
import { startV2Worker, stopV2Worker } from './services/v2/runtime';
import { installProcessSafety } from './lifecycle';
import { prisma } from './prisma';
import { logEvent } from './utils/logger';

const PORT = process.env.PORT || 4000;

const server = app.listen(PORT, () => {
  console.log(`Adaptive Learning Path backend listening on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
});

// A port that is already taken (or any listen failure) must fail loudly and exit non-zero, not leave a half-started process.
server.on('error', (e: NodeJS.ErrnoException) => {
  logEvent('error', 'server.listen_failed', { code: e.code, errorMessage: e.message, port: String(PORT) });
  console.error(`Could not start the server on port ${PORT}: ${e.code === 'EADDRINUSE' ? 'the port is already in use' : e.message}`);
  process.exit(1);
});

// SIGTERM / SIGINT: finish in-flight requests, stop the sweepers and workers, close the database, exit 0.
// uncaughtException / unhandledRejection: log, then the same orderly stop with exit code 1 so a supervisor restarts a clean process.
installProcessSafety({
  server,
  stoppers: [stopAssessmentSweeper, stopExamSweeper, stopFinalTestGradingWorker, stopV2Worker],
  closers: [() => prisma.$disconnect()],
});

// Timed assessments: finalise overdue / over-hidden attempts even if the student's browser is gone (also survives a restart).
if (timedAssessmentEnabled()) {
  startAssessmentSweeper();
  // Fail loudly at startup, not at the first student: flag on but the timer table is missing => new exams are refused.
  timerInfrastructureReady().then((ok) => { if (!ok) logTimerInfrastructureMissing(); }).catch(() => logTimerInfrastructureMissing());
}

// Full Topic Exam: finalise overdue attempts even if the student's browser is gone (also survives a restart). Harmless before the exam tables exist.
startExamSweeper();
startFinalTestGradingWorker();   // grades nothing unless FINAL_TEST_GRADING_PROVIDER=gemini; one cheap indexed query per tick, so answers queued before a switch-off are still resolved

// Course exam (Option B): grading worker + overdue-attempt sweeper. Does nothing unless COURSE_EXAM_V2_ENABLED=true and the 17 tables exist.
startV2Worker();
