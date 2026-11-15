import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.middleware';
import { requireAdmin, requireContentRole, requireV2Ready } from '../middleware/v2.middleware';
import * as s from '../controllers/v2/courseExam.controller';
import * as c from '../controllers/v2/content.controller';

/**
 * Course exam (Option B), testing sessions and the content/Developer APIs. Mounted ONLY when COURSE_EXAM_V2_ENABLED=true (see routes/index.ts);
 * every handler then needs the 17 tables (503 otherwise). Student routes never return rubrics, solutions or other students' data;
 * content routes need a DEVELOPER/ADMIN role read from the database on every call (404 for everyone else).
 * The per-topic exam routes (/topics/:id/exam/*) are untouched.
 */
const router = Router();
// Keyed per authenticated user (never per IP): many students share one campus address. requireAuth always runs first.
const userKey = (req: any): string => (req.user && req.user.userId ? `user:${req.user.userId}` : `ip:${req.ip}`);
const save = rateLimit({ windowMs: 60_000, keyGenerator: userKey, limit: Number(process.env.V2_RATE_SAVE) || 120, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMITED', error: 'Too many saves. Please slow down.' } });
const mutate = rateLimit({ windowMs: 60_000, keyGenerator: userKey, limit: Number(process.env.V2_RATE_MUTATE) || 60, standardHeaders: true, legacyHeaders: false, message: { code: 'RATE_LIMITED', error: 'Too many requests. Please slow down.' } });
const student = [requireAuth, requireV2Ready];
const content = [requireAuth, requireV2Ready, requireContentRole];

// ---- official course exam (student)
router.get('/course-exams/:courseCode/state', ...student, s.state);
router.post('/course-exams/:courseCode/attempts', ...student, mutate, s.start);
router.get('/final-exam-attempts/:attemptId', ...student, s.getAttempt);
router.put('/final-exam-attempts/:attemptId/answers', ...student, save, s.saveAnswers);
router.post('/final-exam-attempts/:attemptId/visibility', ...student, mutate, s.visibility);
router.post('/final-exam-attempts/:attemptId/tab-warning', ...student, mutate, s.tabWarning);
router.post('/final-exam-attempts/:attemptId/submit', ...student, mutate, s.submit);
router.get('/final-exam-attempts/:attemptId/status', ...student, s.status);
router.get('/final-exam-attempts/:attemptId/result', ...student, s.result);
router.get('/final-exam-attempts/:attemptId/review', ...student, s.review);

// ---- testing sessions (student; separate namespace and tables)
router.get('/testing-sessions', ...student, s.mySessions);
router.post('/testing-sessions/:overrideId/attempts', ...student, mutate, s.startTesting);
router.post('/testing-assessments/:overrideId/start', ...student, mutate, s.startTestingAssess);
router.post('/testing-final-tests/:overrideId/start', ...student, mutate, s.startTestingFinalTest);   // then the ordinary /exam-attempts/:id endpoints (owner-only)
router.get('/testing-assessment-attempts/:attemptId', ...student, s.getTestingAssess);
router.post('/testing-assessment-attempts/:attemptId/submit', ...student, mutate, s.submitTestingAssess);
router.get('/testing-assessment-attempts/:attemptId/result', ...student, s.resultTestingAssess);
router.get('/testing-attempts/:attemptId', ...student, s.getTesting);
router.put('/testing-attempts/:attemptId/answers', ...student, save, s.saveTesting);
router.post('/testing-attempts/:attemptId/visibility', ...student, mutate, s.visibilityTesting);
router.post('/testing-attempts/:attemptId/tab-warning', ...student, mutate, s.tabWarningTesting);
router.post('/testing-attempts/:attemptId/submit', ...student, mutate, s.submitTesting);
router.get('/testing-attempts/:attemptId/status', ...student, s.statusTesting);
router.get('/testing-attempts/:attemptId/result', ...student, s.resultTesting);

// ---- question bank (Developer/Admin)
router.get('/dev/question-bank/questions', ...content, c.listQuestions);
router.post('/dev/question-bank/questions', ...content, mutate, c.createQuestion);
router.get('/dev/question-bank/questions/:questionId/versions', ...content, c.versions);
router.post('/dev/question-bank/questions/:questionId/versions', ...content, mutate, c.createVersion);
router.post('/dev/question-bank/questions/:questionId/archive', ...content, mutate, c.archive);
router.get('/dev/question-bank/versions/:versionId', ...content, c.getVersion);
router.get('/dev/question-bank/versions/:versionId/reviews', ...content, c.reviewHistory);
router.patch('/dev/question-bank/versions/:versionId', ...content, mutate, c.updateDraft);
router.post('/dev/question-bank/versions/:versionId/verify', ...content, mutate, c.verify);
router.post('/dev/question-bank/versions/:versionId/verify-exception', ...content, requireAdmin, mutate, c.verifyException);
router.post('/dev/question-bank/versions/:versionId/verify-solution', ...content, mutate, c.verifySolution);
router.post('/dev/question-bank/versions/:versionId/outline', ...content, mutate, c.setOutline);
router.post('/dev/question-bank/versions/:versionId/publish', ...content, mutate, c.publish);
router.post('/dev/question-bank/versions/:versionId/unpublish', ...content, mutate, c.unpublish);
router.get('/dev/question-bank/coverage', ...content, c.coverage);

// ---- course exam configuration, grading queue, testing overrides (Developer/Admin)
router.get('/dev/course-exams/:courseCode/config', ...content, c.getConfig);
router.put('/dev/course-exams/:courseCode/config', ...content, mutate, c.putConfig);
router.put('/dev/course-exams/:courseCode/topics', ...content, mutate, c.putTopics);
router.post('/dev/course-exams/:courseCode/practice', ...content, mutate, c.practice);
router.get('/dev/grading/stats', ...content, c.gradingStats);
router.get('/dev/grading/queue', ...content, c.gradingQueue);
router.post('/dev/grading/jobs/:jobId/review', ...content, mutate, c.gradingReview);
router.post('/dev/grading/jobs/:jobId/requeue', ...content, mutate, c.gradingRequeue);
router.get('/dev/audit', ...content, c.audit);
router.get('/dev/testing-overrides', ...content, c.listOverrides);
router.get('/dev/testing-overrides/:overrideId/history', ...content, c.overrideHistory);
router.get('/dev/students', ...content, c.studentsSearch);
router.get('/dev/students/:userId/testing-history', ...content, c.studentTestingHistory);
router.get('/dev/testing-monitor', ...content, c.testingMonitor);
router.post('/dev/testing-overrides/batch', ...content, mutate, c.batchGrant);
router.post('/dev/testing-overrides', ...content, mutate, c.grant);
router.post('/dev/testing-overrides/:overrideId/revoke', ...content, mutate, c.revoke);
router.post('/dev/testing-overrides/:overrideId/extend', ...content, mutate, c.extend);

export default router;
