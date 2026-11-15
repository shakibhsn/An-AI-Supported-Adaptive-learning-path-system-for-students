/**
 * What happens when several students submit a Final Test at the same moment? Uses the REAL per-minute request limiter from the app with a fake clock,
 * so nothing is estimated by hand. Each answer that needs AI grading takes one slot; with no slot the app grades by keyword match (no retry).
 */
import { RequestRateLimiter } from '../../src/services/aiReliability';

export interface BurstResult { students: number; answersEach: number; total: number; aiGraded: number; keywordGraded: number; keywordShare: number }

/** `reserve` mirrors llm.service: grading may use a call only while fewer than (limit - ceil(limit * (1 - share))) were used in the last 60 s. */
export function burst(students: number, answersEach: number, rpm = 28, gradingShare = 0.75, spreadMs = 0, answerGapMs = 0): BurstResult {
  let t = 0;
  const limiter = new RequestRateLimiter(rpm, () => t);
  const reserve = Math.ceil(rpm * (1 - Math.min(1, Math.max(0, gradingShare))));
  let ai = 0;
  const events: number[] = [];
  for (let s = 0; s < students; s++) for (let a = 0; a < answersEach; a++) events.push(s * spreadMs + a * answerGapMs);
  for (const at of events.sort((x, y) => x - y)) { t = at; if (limiter.tryTake(reserve)) ai++; }
  const total = students * answersEach;
  return { students, answersEach, total, aiGraded: ai, keywordGraded: total - ai, keywordShare: total ? Math.round(((total - ai) / total) * 1000) / 1000 : 0 };
}
