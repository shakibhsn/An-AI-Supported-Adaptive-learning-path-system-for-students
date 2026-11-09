import { Router } from 'express';
import * as dev from '../controllers/devExam.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { requireDeveloper } from '../middleware/requireDeveloper';
import { asyncHandler } from '../utils/asyncHandler';

// DEVELOPER-ONLY. Mounted by routes/index.ts only when NODE_ENV is not production; requireDeveloper checks again on every call
// (switch, explicit development/test environment, login, database role). Anything else answers 404.
const router = Router();
router.use(requireAuth, asyncHandler(requireDeveloper));
router.get('/me', asyncHandler(dev.me));
router.get('/topics/:topicId/preview', asyncHandler(dev.preview));
router.put('/topics/:topicId/override', asyncHandler(dev.override));
router.post('/topics/:topicId/attempts', asyncHandler(dev.startTest));
router.delete('/topics/:topicId/attempts', asyncHandler(dev.reset));
router.post('/attempts/:attemptId/autofill', asyncHandler(dev.autofill));
router.post('/attempts/:attemptId/expire-now', asyncHandler(dev.expireNow));
export default router;
