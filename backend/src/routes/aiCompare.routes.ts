import { Router, Request, Response, NextFunction } from 'express';
import * as aiCompareController from '../controllers/aiCompare.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

// Development/testing only. Off unless COMPARE_ENABLED=true, and hard-off in
// production regardless of the flag. Answers 404 (not 403) so the route's
// existence is not advertised when disabled.
function devOnly(_req: Request, res: Response, next: NextFunction) {
  if (process.env.NODE_ENV === 'production' || process.env.COMPARE_ENABLED !== 'true') {
    return res.status(404).json({ error: 'Not found' });
  }
  next();
}

router.use(devOnly, requireAuth);
router.get('/status', asyncHandler(aiCompareController.status));
router.post('/run', asyncHandler(aiCompareController.run));

export default router;
