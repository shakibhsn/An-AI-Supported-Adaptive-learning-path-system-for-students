/**
 * Course-wide question selection (pure). Mixed questions across all eligible topics, balanced per topic, no duplicates (same question or same
 * normalised text), prefers questions the student has not seen in earlier attempts, and reports shortages instead of silently lowering standards.
 */
import { CourseExamRules, ExamSection } from './courseExamConfig';

export interface PoolItem { versionId: string; questionId: string; topicId: string; questionType: string; marks: number; stemHash: string; expectedMinutes: number }
export interface Shortage { type: string; needed: number; available: number; reason: 'NOT_ENOUGH_QUESTIONS' | 'POOL_TOO_SHALLOW' }
export interface Selection { picked: PoolItem[]; shortages: Shortage[]; perTopic: Record<string, number> }

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function seedFrom(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function shuffle<T>(a: T[], rand: () => number): T[] { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

/** Pool = published, verified versions only (the caller filters). `seen` = version ids from the student's earlier official attempts. */
export function selectQuestions(pool: PoolItem[], rules: Pick<CourseExamRules, 'structure' | 'minPoolDepth'>, topicIds: string[], seen: Set<string>, rand: () => number): Selection {
  const picked: PoolItem[] = [], shortages: Shortage[] = [], usedQ = new Set<string>(), usedHash = new Set<string>();
  const allowed = new Set(topicIds);
  for (const sec of rules.structure.sections) {
    const cands = pool.filter((p) => p.questionType === sec.type && p.marks === sec.marksEach && allowed.has(p.topicId));
    // de-duplicate candidates by question and by normalised text
    const uniq: PoolItem[] = [], qs = new Set<string>(), hs = new Set<string>();
    for (const c of shuffle(cands, rand)) { if (qs.has(c.questionId) || hs.has(c.stemHash)) continue; qs.add(c.questionId); hs.add(c.stemHash); uniq.push(c); }
    if (uniq.length < sec.count) { shortages.push({ type: sec.type, needed: sec.count, available: uniq.length, reason: 'NOT_ENOUGH_QUESTIONS' }); }
    else if (uniq.length < Math.ceil(sec.count * rules.minPoolDepth)) { shortages.push({ type: sec.type, needed: Math.ceil(sec.count * rules.minPoolDepth), available: uniq.length, reason: 'POOL_TOO_SHALLOW' }); }
    const byTopic = new Map<string, PoolItem[]>();
    for (const t of topicIds) byTopic.set(t, []);
    for (const c of uniq) byTopic.get(c.topicId)!.push(c);
    for (const [t, list] of byTopic) byTopic.set(t, [...list.filter((x) => !seen.has(x.versionId)), ...list.filter((x) => seen.has(x.versionId))]);   // unseen first (stable after shuffle)
    // round-robin over topics (in a random starting order) so the section is balanced: topic counts differ by at most 1 where supply allows
    const order = shuffle(topicIds.filter((t) => (byTopic.get(t) ?? []).length > 0), rand);
    const chosen: PoolItem[] = [];
    while (chosen.length < sec.count && order.some((t) => byTopic.get(t)!.length > 0)) {
      for (const t of order) { if (chosen.length >= sec.count) break; const next = byTopic.get(t)!.shift(); if (next && !usedQ.has(next.questionId) && !usedHash.has(next.stemHash)) { chosen.push(next); usedQ.add(next.questionId); usedHash.add(next.stemHash); } }
    }
    picked.push(...shuffle(chosen, rand));
  }
  const perTopic: Record<string, number> = {}; for (const p of picked) perTopic[p.topicId] = (perTopic[p.topicId] ?? 0) + 1;
  return { picked, shortages, perTopic };
}

export function sectionOf(rules: Pick<CourseExamRules, 'structure'>, type: string): ExamSection | undefined { return rules.structure.sections.find((s) => s.type === type); }
