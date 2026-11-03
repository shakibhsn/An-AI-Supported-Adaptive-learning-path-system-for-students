import { Router } from 'express';
import * as followUpController from '../controllers/followUp.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { dedupeSubmissions } from '../middleware/idempotency.middleware';

const router = Router();

router.get('/courses/:courseId/follow-up', requireAuth, asyncHandler(followUpController.getFollowUp));
router.post('/follow-up/submit', requireAuth, dedupeSubmissions(), asyncHandler(followUpController.submitFollowUp));

export default router;
