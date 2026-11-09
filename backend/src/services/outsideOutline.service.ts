/**
 * Questions that are correct but outside the approved course outline are listed in
 * src/data/courses/<course>/outsideOutline.json (keyed by topic + exact question text). They are kept in the bank and stay
 * available for practice, but are never used for a Full Topic Exam, so an exam only asks about the approved outline.
 * No database change, no question row modified.
 */
import fs from 'fs';
import path from 'path';

export interface OutsideOutlineEntry { topic: string; question: string; reason: string }
const cache = new Map<string, OutsideOutlineEntry[]>();

export function loadOutsideOutline(courseCode: string | null | undefined): OutsideOutlineEntry[] {
  const key = (courseCode || '').toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(key)) return [];
  const hit = cache.get(key);
  if (hit) return hit;
  let list: OutsideOutlineEntry[] = [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/courses', key, 'outsideOutline.json'), 'utf8'));
    list = Array.isArray(raw?.questions) ? raw.questions.filter((e: any) => e && typeof e.topic === 'string' && typeof e.question === 'string') : [];
  } catch { list = []; }
  cache.set(key, list);
  return list;
}

/** The set of exact question texts to keep out of the exam for this course/topic. */
export function outsideOutlineTexts(courseCode: string | null | undefined, topicName: string): Set<string> {
  return new Set(loadOutsideOutline(courseCode).filter((e) => e.topic === topicName).map((e) => e.question));
}
