import { Response } from 'express';
import { V2Request } from '../middleware/v2.middleware';
import { listPendingReviews, resolveReviews } from '../services/finalTestGrading.service';

/**
 * Reviewer endpoints for Final Test answers that could not be graded reliably (Developer / Admin only; the route chain checks the role in the database).
 * The reviewer sees the answer, the rubric, the reference and the AI's suggestion; the student never does.
 */
// GET /api/dev/final-test/reviews
export async function list(_req: V2Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ reviews: await listPendingReviews() });
}

// POST /api/dev/final-test/reviews/:attemptId   { decisions: [{ questionId, awarded, note?, feedback? }] }
export async function resolve(req: V2Request, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const decisions = (req.body || {}).decisions;
  const out = await resolveReviews({ id: req.user.userId, role: req.role || 'DEVELOPER' }, req.params.attemptId, decisions, (req as { id?: string }).id);
  if (!out.ok) return res.status(out.status).json({ code: out.code, error: out.error });
  return res.json(out);
}
