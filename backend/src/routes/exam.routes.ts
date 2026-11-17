import { Router } from 'express';
import * as exam from '../controllers/exam.controller';
import * as code from '../controllers/code.controller';
import * as ftReview from '../controllers/finalTestReview.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { requireContentRole } from '../middleware/v2.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

// Full Topic Exam (the only timed, integrity-checked assessment). Every route is authenticated; ownership and the unlock
// rule are enforced in the service layer, so a direct URL or API call cannot bypass them.
router.get('/topics/:topicId/exam/state', requireAuth, asyncHandler(exam.state));
router.post('/topics/:topicId/exam/start', requireAuth, asyncHandler(exam.start));
router.get('/exam-attempts/:attemptId', requireAuth, asyncHandler(exam.getAttempt));
router.put('/exam-attempts/:attemptId/answer', requireAuth, asyncHandler(exam.saveAnswer));
router.post('/exam-attempts/:attemptId/visibility', requireAuth, asyncHandler(exam.visibility));
router.post('/exam-attempts/:attemptId/tab-warning', requireAuth, asyncHandler(exam.tabWarning));
router.post('/exam-attempts/:attemptId/submit', requireAuth, asyncHandler(exam.submit));
router.get('/exam-attempts/:attemptId/result', requireAuth, asyncHandler(exam.result));
router.post('/exam-attempts/:attemptId/regrade', requireAuth, asyncHandler(exam.regrade));
router.get('/exam-attempts/:attemptId/review', requireAuth, asyncHandler(exam.review));
// Final Test answers that need a human (Developer / Admin only; role read from the database on every call, 404 for everyone else)
router.get('/dev/final-test/reviews', requireAuth, requireContentRole, asyncHandler(ftReview.list));
router.post('/dev/final-test/reviews/:attemptId', requireAuth, requireContentRole, asyncHandler(ftReview.resolve));
// coding questions: student code is only ever handed to the configured provider (none | fake); 503 when none is configured
router.post('/exam-attempts/:attemptId/code/run', requireAuth, asyncHandler(code.run));
router.post('/exam-attempts/:attemptId/code/submit', requireAuth, asyncHandler(code.submit));
router.get('/exam-attempts/:attemptId/code/:questionId', requireAuth, asyncHandler(code.saved));

export default router;
