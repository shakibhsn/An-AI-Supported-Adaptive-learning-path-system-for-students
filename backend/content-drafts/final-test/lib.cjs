/**
 * Compact authoring helpers for the Topic Final Test DRAFT question files (content-drafts/final-test/drafts/<COURSE>.cjs).
 * Every question produced here is an UNVERIFIED DRAFT. Nothing in this folder touches a database.
 *
 *   T(topic, [questions])                                          one topic
 *   P(subtopic, marks 5|10, minutes, stem, modelAnswer, workedSolution, [[criterion, marks], ...], checks?)   problem solving
 *   S(subtopic, stem, modelAnswer, [[criterion, marks], ...])                                                   short theory (2 marks, 3 min)
 * checks: { name: [statedValue, independentlyComputedValue] } - the validator requires them to be equal (numbers to 1e-6, arrays/strings exactly).
 * Difficulty: 10-mark problem solving = HARD (complex), 5-mark = MEDIUM (moderate), theory = MEDIUM.
 */
const P = (subtopic, marks, expectedMinutes, stem, modelAnswer, workedSolution, rubric, checks) => ({ questionType: 'PROBLEM_SOLVING', subtopic, marks, expectedMinutes, difficulty: marks >= 10 ? 'HARD' : 'MEDIUM', stem, modelAnswer, workedSolution, rubric, checks: checks || null });
const S = (subtopic, stem, modelAnswer, rubric) => ({ questionType: 'SHORT_ANSWER', subtopic, marks: 2, expectedMinutes: 3, difficulty: 'MEDIUM', stem, modelAnswer, workedSolution: null, rubric, checks: null });
const T = (topic, questions) => ({ topic, questions });
module.exports = { P, S, T };
