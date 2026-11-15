
export const CHECKS: [string, string][] = [['stemCorrect', 'Question text is correct'], ['inOutline', 'Within the course outline'], ['solutionCorrect', 'Solution / marking guide is correct'], ['rubricSumsToMarks', 'Criteria add up to the marks'], ['difficultyAppropriate', 'Difficulty is appropriate'], ['noDuplicate', 'Not a duplicate'], ['timeReasonable', 'Expected time is reasonable'], ['noAnswerLeak', 'The question does not leak the answer']];
export type Crit = { text: string; marks: number };
export const COMPLEXITY: Record<string, string> = { STANDARD: 'Standard', MODERATE: 'Moderate', COMPLEX: 'Complex' };
