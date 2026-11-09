/**
 * Deriving a topic's Full Topic Exam settings from the course's syllabus manifest (src/data/courses/<course>/syllabus.json).
 * PURE: no database, no topic names.
 *
 * The manifest states the decision LITERALLY for every topic that exists today:
 *     "exam": { "eligible": true | false, "reason": "..." }
 * and also states the facts the decision follows from (tier, isActive, pathRules, visibleExtension). The seed:
 *   1. reads the literal field;
 *   2. independently derives the decision from the facts with the documented rule below;
 *   3. STOPS if the two disagree (a conflict is never resolved silently);
 *   4. refuses to seed an eligible topic whose manifest lacks the literal field (unless explicitly told it may fall back to the rule).
 *
 *   rule:  examEligible   = active AND tier CORE AND included in adaptive paths
 *          isActive       = manifest isActive (default true)
 *          studentVisible = active AND (tier is not EXTENSION OR the extension is marked visible)
 *
 * So an extension that stays visible but outside the paths (e.g. Hashing) has NO exam but remains visible, and an inactive /
 * optional UGC-only topic is hidden and has no exam. None of them can block another topic's unlock, because unlock is evaluated per
 * topic from that topic's own assessments only.
 */
export interface ManifestTopic {
  name: string;
  tier?: string;
  isActive?: boolean;
  visibleExtension?: boolean;
  pathRules?: { includeInAdaptivePaths?: boolean; includeInCourseAverage?: boolean };
  exam?: { eligible?: unknown; reason?: unknown };
}

export interface DerivedSettings { examEligible: boolean; isActive: boolean; studentVisible: boolean; reason: string }

/** The documented rule, from the manifest's facts only (ignores any literal `exam` field). */
export function deriveExamSettings(m: ManifestTopic | undefined | null): DerivedSettings {
  if (!m) return { examEligible: true, isActive: true, studentVisible: true, reason: 'no manifest entry: defaults (eligible)' };
  const isActive = m.isActive !== false;
  const tier = (m.tier || 'CORE').toUpperCase();
  const inPaths = !(m.pathRules && m.pathRules.includeInAdaptivePaths === false);
  const studentVisible = isActive && (tier !== 'EXTENSION' || m.visibleExtension === true);
  const examEligible = isActive && tier === 'CORE' && inPaths;
  let reason: string;
  if (examEligible) reason = 'active CORE topic in adaptive paths: eligible';
  else if (!isActive) reason = `inactive in the manifest (${tier}): hidden, no exam`;
  else if (tier !== 'CORE') reason = `${tier} topic: ${studentVisible ? 'visible' : 'hidden'}, no exam`;
  else reason = 'excluded from adaptive paths: no exam';
  return { examEligible, isActive, studentVisible, reason };
}

export type DecisionSource = 'explicit' | 'derived';
export interface ResolvedSettings extends DerivedSettings {
  source: DecisionSource;      // where the eligibility decision came from
  conflict: string | null;     // set when the literal field and the rule disagree (the seed must stop)
  literal: boolean | null;     // the literal manifest value, if present
}

/** Literal manifest field + independent cross-check with the rule. */
export function resolveExamSettings(m: ManifestTopic | undefined | null): ResolvedSettings {
  const derived = deriveExamSettings(m);
  const flag = m?.exam && typeof m.exam.eligible === 'boolean' ? m.exam.eligible : null;
  if (flag === null) return { ...derived, source: 'derived', conflict: m?.exam ? 'the "exam.eligible" field is present but is not true/false' : null, literal: null };
  const explicitReason = typeof m!.exam!.reason === 'string' && m!.exam!.reason.trim() ? (m!.exam!.reason as string).trim() : derived.reason;
  if (flag !== derived.examEligible) {
    return { ...derived, examEligible: flag, reason: explicitReason, source: 'explicit', literal: flag, conflict: `manifest says exam.eligible=${flag} but its own facts (tier ${m!.tier}, isActive ${m!.isActive}, in adaptive paths ${m!.pathRules?.includeInAdaptivePaths}) give ${derived.examEligible}` };
  }
  return { ...derived, reason: explicitReason, source: 'explicit', literal: flag, conflict: null };
}
