/** Weighted rubric from the evaluation spec. Scores are HUMAN-entered, 0-10 per criterion. */

export const CRITERIA = [
  { key: 'factual', label: 'Factual correctness', weight: 0.30 },
  { key: 'clarity', label: 'Explanation clarity', weight: 0.20 },
  { key: 'usefulness', label: 'Educational usefulness', weight: 0.15 },
  { key: 'bangla', label: 'Bangla language quality', weight: 0.10 },
  { key: 'personalization', label: 'Personalization', weight: 0.10 },
  { key: 'instructions', label: 'Instruction following', weight: 0.10 },
  { key: 'uncertainty', label: 'Appropriate uncertainty', weight: 0.05 },
] as const;

export type CriterionKey = (typeof CRITERIA)[number]['key'];
export type CriterionScores = Record<CriterionKey, number | null>;

/**
 * Weighted score out of 100. A criterion set to null means "not applicable /
 * not assessed" for that case (e.g. Bangla quality on an English-only case)
 * and its weight is redistributed proportionally over the assessed criteria.
 * Returns null if nothing is assessed or a score is out of range - never a guess.
 */
export function weightedScore(scores: CriterionScores): number | null {
  let weightSum = 0;
  let total = 0;
  for (const c of CRITERIA) {
    const v = scores[c.key];
    if (v == null) continue;
    if (typeof v !== 'number' || v < 0 || v > 10 || Number.isNaN(v)) return null;
    weightSum += c.weight;
    total += c.weight * v;
  }
  if (weightSum === 0) return null;
  return Math.round((total / weightSum) * 10 * 10) / 10; // 0-10 scale -> 0-100, one decimal
}

export function emptyScores(): CriterionScores {
  return { factual: null, clarity: null, usefulness: null, bangla: null, personalization: null, instructions: null, uncertainty: null };
}
