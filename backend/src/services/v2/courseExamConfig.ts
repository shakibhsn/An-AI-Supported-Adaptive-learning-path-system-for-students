/**
 * Course exam configuration (pure). Defaults are DATA seeded into CourseExamConfig, adjustable per course after real-student testing:
 * 120 min, 40 questions = 24 Problem-Solving x 5 marks + 16 Short-Theory x 2 marks (152 marks), pass 80%, 3 attempts, 24 h cooldown.
 */
export type SectionType = 'PROBLEM_SOLVING' | 'SHORT_ANSWER';
export interface ExamSection { type: SectionType; count: number; marksEach: number; expectedMinutes: number; label?: string }
export interface ExamStructure { sections: ExamSection[] }
export interface CourseExamRules {
  enabled: boolean; durationSeconds: number; passPercentage: number; structure: ExamStructure; maxAttempts: number; cooldownHours: number;
  reviewMode: 'PASS_OR_EXHAUSTED' | 'ALWAYS' | 'NEVER'; minPoolDepth: number;
}

export const DEFAULT_STRUCTURE: ExamStructure = { sections: [
  { type: 'PROBLEM_SOLVING', count: 24, marksEach: 5, expectedMinutes: 3.5, label: 'Problem solving' },
  { type: 'SHORT_ANSWER', count: 16, marksEach: 2, expectedMinutes: 1.5, label: 'Short theory' },
] };
export const DEFAULT_RULES: CourseExamRules = { enabled: false, durationSeconds: 7200, passPercentage: 80, structure: DEFAULT_STRUCTURE, maxAttempts: 3, cooldownHours: 24, reviewMode: 'PASS_OR_EXHAUSTED', minPoolDepth: 2 };

export const totalQuestions = (s: ExamStructure) => s.sections.reduce((n, x) => n + x.count, 0);
export const totalMarks = (s: ExamStructure) => s.sections.reduce((n, x) => n + x.count * x.marksEach, 0);
/** Expected working time in minutes = sum(count x expectedMinutes). */
export const workMinutes = (s: ExamStructure) => s.sections.reduce((n, x) => n + x.count * x.expectedMinutes, 0);

export interface ConfigReport { errors: string[]; warnings: string[]; totalQuestions: number; totalMarks: number; workMinutes: number; durationMinutes: number; bufferPercent: number }

/**
 * Timing rule: error if the expected work exceeds the duration; warning if work x 1.10 (a 10% safety margin) exceeds it.
 * Coding sections are rejected (out of Course Exam v1). MCQ is not part of v1 either.
 */
export function validateRules(r: CourseExamRules): ConfigReport {
  const errors: string[] = [], warnings: string[] = [];
  const s = r.structure;
  if (!s || !Array.isArray(s.sections) || s.sections.length === 0) errors.push('structure needs at least one section');
  else for (const [i, x] of s.sections.entries()) {
    if ((x as any).type === 'CODING') errors.push('coding questions are not part of Course Exam v1');
    else if (x.type !== 'PROBLEM_SOLVING' && x.type !== 'SHORT_ANSWER') errors.push(`section ${i + 1}: unsupported type "${(x as any).type}"`);
    if (!Number.isInteger(x.count) || x.count < 1 || x.count > 100) errors.push(`section ${i + 1}: count must be 1-100`);
    if (!(x.marksEach > 0)) errors.push(`section ${i + 1}: marksEach must be > 0`);
    if (!(x.expectedMinutes > 0)) errors.push(`section ${i + 1}: expectedMinutes must be > 0`);
  }
  if (s && new Set((s.sections ?? []).map((x) => x.type)).size !== (s.sections ?? []).length) errors.push('each question type may appear in only one section');
  if (!(r.durationSeconds >= 600 && r.durationSeconds <= 21600)) errors.push('duration must be between 10 minutes and 6 hours');
  if (!(r.passPercentage > 0 && r.passPercentage <= 100)) errors.push('pass percentage must be in (0, 100]');
  if (!Number.isInteger(r.maxAttempts) || r.maxAttempts < 1 || r.maxAttempts > 20) errors.push('maxAttempts must be 1-20');
  if (!(r.cooldownHours >= 0)) errors.push('cooldownHours must be >= 0');
  if (!(r.minPoolDepth >= 1)) errors.push('minPoolDepth must be >= 1');
  const total = s?.sections ? totalQuestions(s) : 0, marks = s?.sections ? totalMarks(s) : 0, work = s?.sections ? workMinutes(s) : 0, dur = r.durationSeconds / 60;
  if (work > dur) errors.push(`expected working time ${work} min exceeds the duration ${dur} min`);
  else if (work * 1.1 > dur) warnings.push(`expected working time ${work} min leaves less than a 10% margin in ${dur} min`);
  return { errors, warnings, totalQuestions: total, totalMarks: marks, workMinutes: work, durationMinutes: dur, bufferPercent: dur > 0 ? Math.round(((dur - work) / dur) * 1000) / 10 : 0 };
}
