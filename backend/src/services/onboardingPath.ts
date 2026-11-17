/**
 * Initial learning path for a NEW student, built from what the student TOLD us (self-reported weak topics or a starting preference) and the course
 * structure (topics and their prerequisite links). Pure functions: no database, no network, NO AI - the same inputs always give the same path.
 *
 * It reuses the existing deterministic engine (adaptiveEngine.generateLearningPath) for the ordering, so prerequisites always come before the topics that
 * need them; nothing here invents a prerequisite. Self-reported weakness is NOT mastery: this module never creates or reports a mastery score. The engine's
 * internal "no mastery yet" default only affects the minutes estimate, and the returned items carry no status or score.
 */
import { generateLearningPath, TopicMasterySnapshot } from './adaptiveEngine.service';
import type { MasteryStatus, RankedTopic } from './mastery.service';

export const ONBOARDING_MODES = ['specific', 'not_sure', 'basics', 'whole_course'] as const;
export type OnboardingMode = (typeof ONBOARDING_MODES)[number];

/** How many topics the beginner-friendly starting sequences contain (kept small on purpose: a manageable first path). */
export const NOT_SURE_TOPIC_COUNT = 5;
export const BASICS_TOPIC_COUNT = 8;

export interface PathTopic { id: string; name: string; prerequisiteId: string | null }
export interface InitialPathInput {
  /** The course's topics in the course's own order (the caller sorts them; the order is only used to break ties). */
  topics: PathTopic[];
  mode: OnboardingMode;
  /** Topic ids the student selected (only used by mode 'specific'). */
  selectedIds: string[];
  /** Topics the student has officially completed (a passed Final Test): left out of the path. */
  completedIds?: ReadonlySet<string>;
  /** Existing assessed mastery per topic id, if any (a student who studied before re-doing onboarding). Never invented. */
  masteryByTopicId?: ReadonlyMap<string, { score: number; status: MasteryStatus }>;
}
export type ItemReason = 'self_reported' | 'prerequisite' | 'foundation' | 'course_structure';
export interface InitialPathItem { topicId: string; name: string; sequenceOrder: number; isRevision: boolean; estimatedMinutes: number; reason: ItemReason }
export interface InitialPath {
  mode: OnboardingMode;
  /** the mode actually used ('specific' with nothing selected falls back to 'not_sure') */
  effectiveMode: OnboardingMode;
  fallbackReason: 'no_selection' | null;
  items: InitialPathItem[];
  recommendedStartTopicId: string | null;
  /** plain-language limits of this path (for example: the course has no prerequisite information) */
  limitations: string[];
}

export function isOnboardingMode(v: unknown): v is OnboardingMode { return typeof v === 'string' && (ONBOARDING_MODES as readonly string[]).includes(v); }

export function buildInitialPath(input: InitialPathInput): InitialPath {
  const { topics, selectedIds } = input;
  const completed = input.completedIds ?? new Set<string>();
  const byId = new Map(topics.map((t) => [t.id, t]));
  const orderOf = new Map(topics.map((t, i) => [t.id, i]));
  const limitations: string[] = [];

  // prerequisite map by NAME, exactly the shape the engine expects; a prerequisite that is not in this course is ignored (never invented)
  const prereqMap: Record<string, string | null> = {};
  for (const t of topics) prereqMap[t.name] = t.prerequisiteId && byId.has(t.prerequisiteId) ? byId.get(t.prerequisiteId)!.name : null;
  const depthOf = (id: string, seen = new Set<string>()): number => {
    const t = byId.get(id); if (!t || !t.prerequisiteId || !byId.has(t.prerequisiteId) || seen.has(id)) return 0;
    seen.add(id); return depthOf(t.prerequisiteId, seen) + 1;
  };
  const anyPrerequisite = topics.some((t) => t.prerequisiteId && byId.has(t.prerequisiteId));
  if (!anyPrerequisite && topics.length > 1) limitations.push('This course has no prerequisite information yet, so the topics are ordered by the course structure.');

  const foundation = [...topics].sort((a, b) => depthOf(a.id) - depthOf(b.id) || (orderOf.get(a.id)! - orderOf.get(b.id)!));
  const selected = selectedIds.filter((id) => byId.has(id));

  let effectiveMode: OnboardingMode = input.mode;
  let fallbackReason: InitialPath['fallbackReason'] = null;
  if (input.mode === 'specific' && selected.length === 0) { effectiveMode = 'not_sure'; fallbackReason = 'no_selection'; }

  let targets: PathTopic[];
  if (effectiveMode === 'specific') targets = selected.map((id) => byId.get(id)!).sort((a, b) => orderOf.get(a.id)! - orderOf.get(b.id)!);
  else if (effectiveMode === 'not_sure') targets = foundation.slice(0, NOT_SURE_TOPIC_COUNT);
  else if (effectiveMode === 'basics') targets = foundation.filter((t) => depthOf(t.id) <= 1).slice(0, BASICS_TOPIC_COUNT);
  else targets = foundation;
  targets = targets.filter((t) => !completed.has(t.id));

  // engine input: the targets as "weak" (their status only affects the minutes estimate, it is not reported), and the student's real mastery where it exists
  const mastery = input.masteryByTopicId ?? new Map();
  const weak: RankedTopic[] = targets.map((t) => { const m = mastery.get(t.id); return { topic: t.name, score: m?.score ?? 0, status: m?.status ?? 'Weak/Critical' }; });
  const snapshots: TopicMasterySnapshot[] = [...mastery.entries()].filter(([id]) => byId.has(id)).map(([id, m]) => ({ topic: byId.get(id)!.name, score: m.score, status: m.status }));
  const ordered = weak.length ? generateLearningPath(prereqMap, weak, snapshots) : [];

  const targetIds = new Set(targets.map((t) => t.id));
  const nameToTopic = new Map(topics.map((t) => [t.name, t]));
  const items: InitialPathItem[] = [];
  for (const it of ordered) {
    const t = nameToTopic.get(it.topic); if (!t || completed.has(t.id)) continue;      // an officially completed topic is not repeated
    const reason: ItemReason = effectiveMode === 'whole_course' ? 'course_structure'
      : targetIds.has(t.id) ? (effectiveMode === 'specific' ? 'self_reported' : 'foundation') : 'prerequisite';
    items.push({ topicId: t.id, name: t.name, sequenceOrder: items.length + 1, isRevision: it.isRevision, estimatedMinutes: it.estimatedMinutes, reason });
  }
  return { mode: input.mode, effectiveMode, fallbackReason, items, recommendedStartTopicId: items[0]?.topicId ?? null, limitations };
}

/** The short, honest explanation shown with the path (rule-based text: no AI is used to write it). */
export function explainPath(p: InitialPath, courseName: string): string {
  const base = 'Your initial learning path is based on ';
  if (p.fallbackReason === 'no_selection') return `${base}the course structure, because you did not select any topics. It starts with beginner-friendly topics of ${courseName} and will become more personalized as you study and complete assessments.`;
  if (p.effectiveMode === 'specific') return `${base}the topics you selected and the available course structure. Prerequisite topics come first where they are needed. It will become more personalized as you study and complete assessments.`;
  if (p.effectiveMode === 'not_sure') return `${base}the course structure, starting with beginner-friendly topics of ${courseName}. It will become more personalized as you study and complete assessments.`;
  if (p.effectiveMode === 'basics') return `${base}the foundational topics of ${courseName} and the available course structure. It will become more personalized as you study and complete assessments.`;
  return `${base}the whole course structure of ${courseName}, in prerequisite order. It will become more personalized as you study and complete assessments.`;
}
