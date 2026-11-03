import { Router } from 'express';
import * as diagnosticController from '../controllers/diagnostic.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { dedupeSubmissions } from '../middleware/idempotency.middleware';

const router = Router();

router.get('/courses/:courseId/diagnostic', requireAuth, asyncHandler(diagnosticController.getDiagnostic));
router.post('/diagnostic/submit', requireAuth, dedupeSubmissions(), asyncHandler(diagnosticController.submitDiagnostic));

export default router;
