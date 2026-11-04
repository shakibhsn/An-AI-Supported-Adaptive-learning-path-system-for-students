/**
 * Worked solutions for Problem/Application questions, kept OUTSIDE the question records
 * (src/data/courses/<course>/workedSolutions.json, keyed by the exact question text) so the existing question structure and
 * the database are untouched. Every solution is UNVERIFIED: drafted by the AI assistant, not approved by an instructor,
 * and always shown with that label. A question with no entry simply has no solution (the review says so).
 */
import fs from 'fs';
import path from 'path';

export interface WorkedSolution { status: 'UNVERIFIED'; steps: string[]; example?: string }

export const UNVERIFIED_SOLUTION_NOTE = 'Unverified worked solution: drafted by an AI assistant and not reviewed or approved by an instructor. Check it against your course material.';

const cache = new Map<string, Record<string, WorkedSolution>>();

function load(courseCode: string): Record<string, WorkedSolution> {
  const key = courseCode.toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(key)) return {};
  const hit = cache.get(key);
  if (hit) return hit;
  let data: Record<string, WorkedSolution> = {};
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/courses', key, 'workedSolutions.json'), 'utf8'));
    data = raw && typeof raw.solutions === 'object' && raw.solutions ? raw.solutions : {};
  } catch { data = {}; }
  cache.set(key, data);
  return data;
}

export function workedSolutionFor(courseCode: string | null | undefined, questionText: string): WorkedSolution | null {
  if (!courseCode) return null;
  const s = load(courseCode)[questionText];
  if (!s || !Array.isArray(s.steps) || s.steps.length === 0 || s.steps.some((x) => typeof x !== 'string' || !x.trim())) return null;
  return { status: 'UNVERIFIED', steps: s.steps, ...(s.example ? { example: s.example } : {}) };
}

/** For validation tests. */
export function loadAllWorkedSolutions(courseCode: string) { return load(courseCode); }
