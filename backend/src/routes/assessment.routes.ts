import { Router } from 'express';
import * as assessmentController from '../controllers/assessment.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/topics/:topicId/assessment/state', requireAuth, asyncHandler(assessmentController.getAssessmentState));
router.post('/topics/:topicId/assessment/start', requireAuth, asyncHandler(assessmentController.startAssessment));
router.get('/assessment-attempts/:attemptId', requireAuth, asyncHandler(assessmentController.getAttempt));
router.get('/assessment-attempts/:attemptId/review', requireAuth, asyncHandler(assessmentController.getAttemptReview));
router.put('/assessment-attempts/:attemptId/answer', requireAuth, asyncHandler(assessmentController.saveAnswer));
router.post('/assessment-attempts/:attemptId/visibility', requireAuth, asyncHandler(assessmentController.reportVisibility));
router.post('/assessment-attempts/:attemptId/tab-warning', requireAuth, asyncHandler(assessmentController.confirmTabWarning));
router.post('/assessment-attempts/:attemptId/submit', requireAuth, asyncHandler(assessmentController.submitAssessment));
router.post('/assessment-attempts/:attemptId/regrade', requireAuth, asyncHandler(assessmentController.regradeAttemptHandler));

export default router;
