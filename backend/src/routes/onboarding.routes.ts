import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { requireContentRole } from '../middleware/v2.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import * as onboarding from '../controllers/onboarding.controller';

const router = Router();

// Student onboarding: every handler uses the id from the verified session, never one from the request.
router.get('/onboarding/state', requireAuth, asyncHandler(onboarding.state));
router.post('/onboarding/path-preview', requireAuth, asyncHandler(onboarding.preview));
router.post('/onboarding/complete', requireAuth, asyncHandler(onboarding.complete));

// Developer testing support (Developer / Admin read from the database on every call; 404 for everyone else). Synthetic accounts only.
router.get('/dev/onboarding', requireAuth, requireContentRole, asyncHandler(onboarding.devInspectHandler));
router.post('/dev/onboarding/reset', requireAuth, requireContentRole, asyncHandler(onboarding.devResetHandler));

export default router;
