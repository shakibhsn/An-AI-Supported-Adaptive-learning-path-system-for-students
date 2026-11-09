/**
 * Rubric validation and marks-based partial-credit scoring (pure; no database, no network).
 * A rubric is a list of criteria whose marks sum to the question's marks. Marks are awarded per criterion, never beyond the criterion's marks.
 */
export interface RubricCriterion { id: string; text: string; marks: number; keywords?: string[]; minKeywords?: number }
export type Rubric = RubricCriterion[];

const EPS = 1e-9;
export const roundHalf = (n: number): number => Math.round(n * 2) / 2;

export function validateRubric(rubric: unknown, marks: number): string[] {
  const errs: string[] = [];
  if (!Array.isArray(rubric) || rubric.length === 0) return ['rubric must be a non-empty list of criteria'];
  const ids = new Set<string>(); let sum = 0;
  for (const [i, c] of (rubric as any[]).entries()) {
    if (!c || typeof c !== 'object') { errs.push(`criterion ${i + 1} is not an object`); continue; }
    if (typeof c.id !== 'string' || !c.id.trim()) errs.push(`criterion ${i + 1} needs an id`);
    else if (ids.has(c.id)) errs.push(`duplicate criterion id "${c.id}"`); else ids.add(c.id);
    if (typeof c.text !== 'string' || c.text.trim().length < 5) errs.push(`criterion ${i + 1} needs descriptive text`);
    if (typeof c.marks !== 'number' || !(c.marks > 0)) errs.push(`criterion ${i + 1} needs marks > 0`); else sum += c.marks;
    if (c.keywords !== undefined && (!Array.isArray(c.keywords) || c.keywords.some((k: unknown) => typeof k !== 'string' || !k.trim()))) errs.push(`criterion ${i + 1} keywords must be non-empty strings`);
    if (c.minKeywords !== undefined && (!Number.isInteger(c.minKeywords) || c.minKeywords < 1 || c.minKeywords > (c.keywords?.length ?? 0))) errs.push(`criterion ${i + 1} minKeywords must be between 1 and the number of keywords`);
  }
  if (!(marks > 0)) errs.push('marks must be > 0');
  else if (Math.abs(sum - marks) > EPS) errs.push(`criteria marks sum to ${sum}, not the question's ${marks}`);
  return errs;
}

export const normalizeText = (s: string): string => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();

export interface DeterministicResult { perCriterion: { id: string; marks: number; awarded: number | null; matched: number }[]; knownAwarded: number; knownMarks: number; allKnown: boolean }

/** Keyword evidence per criterion. Criteria without keywords cannot be judged deterministically (awarded = null). Partial credit is proportional to matched/needed keywords. */
export function gradeDeterministic(rubric: Rubric, answer: string): DeterministicResult {
  const text = ' ' + normalizeText(answer) + ' ';
  const per = rubric.map((c) => {
    if (!c.keywords || c.keywords.length === 0) return { id: c.id, marks: c.marks, awarded: null as number | null, matched: 0 };
    const matched = c.keywords.filter((k) => text.includes(' ' + normalizeText(k) + ' ') || text.includes(normalizeText(k))).length;
    const needed = c.minKeywords ?? Math.max(1, Math.ceil(c.keywords.length / 2));
    return { id: c.id, marks: c.marks, awarded: roundHalf(c.marks * Math.min(1, matched / needed)), matched };
  });
  const known = per.filter((p) => p.awarded !== null);
  return { perCriterion: per, knownAwarded: known.reduce((s, p) => s + (p.awarded as number), 0), knownMarks: known.reduce((s, p) => s + p.marks, 0), allKnown: known.length === per.length };
}

export interface LlmCriterionJudgement { id: string; awarded: number; evidence?: string }
export interface LlmJudgement { criteria: LlmCriterionJudgement[]; confidence: number }
export type ReviewReason = 'LLM_UNAVAILABLE' | 'LOW_CONFIDENCE' | 'DISAGREEMENT' | 'EVIDENCE_CAP' | 'MAX_RETRIES' | 'MANUAL';
export interface CombinedGrade { awardedMarks: number; maxMarks: number; criterionMarks: { id: string; awarded: number; max: number; source: 'LLM' | 'DETERMINISTIC' | 'NONE'; evidenceOk?: boolean }[]; source: 'LLM' | 'HYBRID' | 'DETERMINISTIC'; confidence: number | null; needsReview: boolean; reason: ReviewReason | null }

export interface CombineOptions { minConfidence: number; disagreementRatio: number }
export const DEFAULT_COMBINE: CombineOptions = { minConfidence: 0.6, disagreementRatio: 0.4 };

/**
 * Combines the model's per-criterion judgement with the deterministic keyword evidence.
 *  - The model can never award more than a criterion's marks, and any unknown criterion id is ignored.
 *  - Marks above zero need EVIDENCE: a non-empty quote that really occurs in the student's answer; otherwise that criterion is capped at 0 (reason EVIDENCE_CAP).
 *  - Low confidence, or a large gap against the keyword evidence, sends the answer to human review; the marks stay as PROVISIONAL.
 *  - No model result at all: provisional keyword marks, always sent to review.
 */
export function combineGrades(rubric: Rubric, answer: string, llm: LlmJudgement | null, opts: CombineOptions = DEFAULT_COMBINE): CombinedGrade {
  const det = gradeDeterministic(rubric, answer);
  const max = rubric.reduce((s, c) => s + c.marks, 0);
  if (!llm) {
    const cm = det.perCriterion.map((p) => ({ id: p.id, awarded: p.awarded ?? 0, max: p.marks, source: (p.awarded === null ? 'NONE' : 'DETERMINISTIC') as 'NONE' | 'DETERMINISTIC' }));
    return { awardedMarks: Math.min(max, cm.reduce((s, c) => s + c.awarded, 0)), maxMarks: max, criterionMarks: cm, source: 'DETERMINISTIC', confidence: null, needsReview: true, reason: 'LLM_UNAVAILABLE' };
  }
  const textNorm = normalizeText(answer);
  const byId = new Map(llm.criteria.map((c) => [c.id, c]));
  let evidenceCapped = false;
  const cm = rubric.map((c) => {
    const j = byId.get(c.id);
    if (!j || typeof j.awarded !== 'number' || !Number.isFinite(j.awarded)) return { id: c.id, awarded: 0, max: c.marks, source: 'NONE' as const };
    let awarded = Math.min(c.marks, Math.max(0, roundHalf(j.awarded)));
    let evidenceOk = true;
    if (awarded > 0) {
      const ev = normalizeText(j.evidence ?? '');
      evidenceOk = ev.length >= 3 && textNorm.includes(ev);
      if (!evidenceOk) { awarded = 0; evidenceCapped = true; }
    }
    return { id: c.id, awarded, max: c.marks, source: 'LLM' as const, evidenceOk };
  });
  const total = Math.min(max, cm.reduce((s, c) => s + c.awarded, 0));
  const conf = Math.min(1, Math.max(0, llm.confidence));
  // disagreement only on criteria the keyword evidence can judge
  const comparable = det.perCriterion.filter((p) => p.awarded !== null);
  const compMarks = comparable.reduce((s, p) => s + p.marks, 0);
  const gap = comparable.reduce((s, p) => s + Math.abs((p.awarded as number) - (cm.find((c) => c.id === p.id)?.awarded ?? 0)), 0);
  const disagree = compMarks > 0 && gap / compMarks > opts.disagreementRatio;
  let reason: ReviewReason | null = null;
  if (conf < opts.minConfidence) reason = 'LOW_CONFIDENCE'; else if (evidenceCapped) reason = 'EVIDENCE_CAP'; else if (disagree) reason = 'DISAGREEMENT';
  return { awardedMarks: total, maxMarks: max, criterionMarks: cm, source: comparable.length ? 'HYBRID' : 'LLM', confidence: conf, needsReview: reason !== null, reason };
}
