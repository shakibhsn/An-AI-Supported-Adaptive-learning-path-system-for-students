/**
 * Choosing the questions of one Full Topic Exam attempt. PURE (no database): the caller supplies the eligible pool.
 *
 * Rules:
 *  - only valid questions (a usable MCQ has >= 2 options and an answer key that matches an option; a written question has
 *    key points) - never "fill" an exam with a broken or duplicate question;
 *  - per type, take the configured count; if the pool is smaller, take what exists and REPORT the shortage (never duplicate);
 *  - spread the picks evenly across the topic's subtopics (round-robin) so the exam covers the whole stored topic;
 *  - prefer questions the student has not seen before, falling back to seen ones only to avoid a shortage;
 *  - the final order is shuffled (Fisher-Yates), so every attempt differs where the pool allows.
 */
import { shuffle } from './assessment.service';
import { ExamQuestionType, EXAM_QUESTION_TYPES } from './examConfig.service';

export interface PoolQuestion {
  id: string;
  question: string;
  questionType: string;
  subtopic: string | null;
  options?: unknown;
  correctAnswer?: string | null;
  expectedConcepts?: unknown;
  maxScore?: number;
  hasTestCases?: boolean; // CODING only: the problem has hidden test cases to grade against
  estimatedMinutes?: number | null; // Developer-set solving time (question bank); unset = the per-type default
}

export function isValidExamQuestion(q: PoolQuestion): boolean {
  if (!q || typeof q.id !== 'string' || !q.id || typeof q.question !== 'string' || !q.question.trim()) return false;
  if (!(typeof q.maxScore === 'number' ? q.maxScore > 0 : true)) return false;
  if (q.questionType === 'MCQ') {
    if (!Array.isArray(q.options) || q.options.length < 2) return false;
    const letters = (q.options as { letter?: unknown; text?: unknown }[]).map((o) => (o && typeof o.letter === 'string' && typeof o.text === 'string' && o.text.trim() ? o.letter.toUpperCase() : null));
    if (letters.some((l) => l === null) || new Set(letters).size !== letters.length) return false;
    return typeof q.correctAnswer === 'string' && letters.includes(q.correctAnswer.trim().toUpperCase());
  }
  if (q.questionType === 'SHORT_ANSWER' || q.questionType === 'PROBLEM_SOLVING') {
    return Array.isArray(q.expectedConcepts) && (q.expectedConcepts as unknown[]).some((c) => typeof c === 'string' && c.trim() !== '');
  }
  if (q.questionType === 'CODING') return q.hasTestCases === true;
  return false;
}

export interface Selection<T extends PoolQuestion> {
  selected: T[];
  shortage: Partial<Record<ExamQuestionType, { wanted: number; got: number }>>;
  coverage: Record<string, number>;
  eligibleCount: Record<ExamQuestionType, number>;
}

export function selectExamQuestions<T extends PoolQuestion>(
  pool: T[],
  distribution: Record<ExamQuestionType, number>,
  seenIds: ReadonlySet<string> = new Set(),
): Selection<T> {
  const unique = new Map<string, T>();
  for (const q of pool) if (isValidExamQuestion(q) && !unique.has(q.id)) unique.set(q.id, q);

  const selected: T[] = [];
  const shortage: Selection<T>['shortage'] = {};
  const eligibleCount = { MCQ: 0, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0, CODING: 0 } as Record<ExamQuestionType, number>;

  for (const type of EXAM_QUESTION_TYPES) {
    const candidates = Array.from(unique.values()).filter((q) => q.questionType === type);
    eligibleCount[type] = candidates.length;
    const want = distribution[type] || 0;
    if (want <= 0) continue;

    // group by subtopic; inside each group unseen questions come first (both parts shuffled)
    const groups = new Map<string, T[]>();
    for (const q of candidates) {
      const key = q.subtopic || '(general)';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(q);
    }
    const queues = shuffle(Array.from(groups.entries())).map(([, qs]) => [...shuffle(qs.filter((q) => !seenIds.has(q.id))), ...shuffle(qs.filter((q) => seenIds.has(q.id)))]);

    // round-robin across subtopics, but unseen questions of ANY subtopic beat seen ones: two passes
    const picked: T[] = [];
    for (const pass of ['unseen', 'seen'] as const) {
      let progressed = true;
      while (picked.length < want && progressed) {
        progressed = false;
        for (const queue of queues) {
          if (picked.length >= want) break;
          const idx = queue.findIndex((q) => (pass === 'unseen' ? !seenIds.has(q.id) : seenIds.has(q.id)));
          if (idx >= 0) { picked.push(queue.splice(idx, 1)[0]); progressed = true; }
        }
      }
    }
    if (picked.length < want) shortage[type] = { wanted: want, got: picked.length };
    selected.push(...picked);
  }

  const ordered = shuffle(selected);
  const coverage: Record<string, number> = {};
  for (const q of ordered) coverage[q.subtopic || '(general)'] = (coverage[q.subtopic || '(general)'] || 0) + 1;
  return { selected: ordered, shortage, coverage, eligibleCount };
}
