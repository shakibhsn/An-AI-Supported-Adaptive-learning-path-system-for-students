/**
 * Unit tests (no database, no network): Full Topic Exam rules merging and question selection.
 * Run: npx tsx tests/examSelection.test.ts   (part of `npm test`)
 */
import { mergeExamRules, EXAM_DEFAULTS, totalRequested, sanitizeDistribution } from '../src/services/examConfig.service';
import { selectExamQuestions, isValidExamQuestion, PoolQuestion } from '../src/services/examSelection.service';

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }

// ---- rules -------------------------------------------------------------------------------------------------
const d = mergeExamRules(null);
check(d.durationSeconds === 3600 && d.passPercentage === 80 && d.maxAttempts === 3 && d.cooldownHours === 24 && d.reviewMode === 'PASS_OR_EXHAUSTED' && d.achievementTitle === 'Topic Master', 'defaults: 60 min, 80 % pass, 3 attempts, 24 h cooldown, "Topic Master"');
check(totalRequested(d.distribution) === 25 && d.distribution.CODING === 0, 'default mix asks for 25 questions with 0 coding (coding is not available yet)');
check(/Congratulations! You've successfully mastered this topic\./.test(d.passMessage), 'default pass message is the approved text');
const custom = mergeExamRules({ durationSeconds: 1800, passPercentage: 70, distribution: { MCQ: 10, SHORT_ANSWER: 2, PROBLEM_SOLVING: 3, CODING: 5 }, maxAttempts: 5, cooldownHours: 0, reviewMode: 'ALWAYS' });
check(custom.durationSeconds === 1800 && custom.passPercentage === 70 && totalRequested(custom.distribution) === 20 && custom.maxAttempts === 5 && custom.cooldownHours === 0 && custom.reviewMode === 'ALWAYS', 'a stored row overrides the defaults (the future Admin Panel changes data, not code)');
const bad = mergeExamRules({ durationSeconds: -5, passPercentage: 150, distribution: { MCQ: -3, SHORT_ANSWER: 'x', PROBLEM_SOLVING: 1e9 } as never, maxAttempts: 0, cooldownHours: -1, reviewMode: 'WHATEVER' });
check(bad.durationSeconds === 3600 && bad.passPercentage === 80 && bad.maxAttempts === 3 && bad.cooldownHours === 24 && bad.reviewMode === 'PASS_OR_EXHAUSTED' && bad.distribution.MCQ === 15 && bad.distribution.SHORT_ANSWER === 5, 'nonsense values (negative, >100 %, wrong type) are rejected, not trusted');
check(sanitizeDistribution({ CODING: 5 }).CODING === 5 && sanitizeDistribution({ CODING: 5 }).MCQ === 15, 'the 30-question target (15/5/5/5) is just a different configuration');

// ---- pool builders -----------------------------------------------------------------------------------------
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];
const mcq = (i: number): PoolQuestion => ({ id: `m${i}`, question: `MCQ ${i}`, questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `o${l}` })), correctAnswer: 'A', maxScore: 1 });
const sa = (i: number): PoolQuestion => ({ id: `s${i}`, question: `SA ${i}`, questionType: 'SHORT_ANSWER', subtopic: subs[i % 4], expectedConcepts: ['a'], maxScore: 5 });
const ps = (i: number): PoolQuestion => ({ id: `p${i}`, question: `PS ${i}`, questionType: 'PROBLEM_SOLVING', subtopic: subs[i % 4], expectedConcepts: ['a'], maxScore: 5 });
const full = [...Array.from({ length: 18 }, (_, i) => mcq(i)), ...Array.from({ length: 6 }, (_, i) => sa(i)), ...Array.from({ length: 6 }, (_, i) => ps(i))];

const r = selectExamQuestions(full, EXAM_DEFAULTS.distribution);
const count = (t: string) => r.selected.filter((q) => q.questionType === t).length;
check(r.selected.length === 25 && count('MCQ') === 15 && count('SHORT_ANSWER') === 5 && count('PROBLEM_SOLVING') === 5, 'a full topic bank gives 25 questions: 15 MCQ + 5 Short Answer + 5 Problem');
check(new Set(r.selected.map((q) => q.id)).size === 25, 'no question appears twice');
check(Object.keys(r.shortage).length === 0, 'no shortage when the bank is large enough');
check(Object.values(r.coverage).length === 4 && Math.min(...Object.values(r.coverage)) >= 5, `all 4 subtopics are covered, evenly (${JSON.stringify(r.coverage)})`);

// coding wanted but none exist: reported, not faked
const thirty = selectExamQuestions(full, { MCQ: 15, SHORT_ANSWER: 5, PROBLEM_SOLVING: 5, CODING: 5 });
check(thirty.selected.length === 25 && thirty.shortage.CODING?.wanted === 5 && thirty.shortage.CODING?.got === 0 && thirty.eligibleCount.CODING === 0, 'asking for 30 with no coding questions gives 25 and reports "CODING: wanted 5, got 0" (nothing invented, nothing duplicated)');
const thin = selectExamQuestions([...Array.from({ length: 10 }, (_, i) => mcq(i)), sa(0)], EXAM_DEFAULTS.distribution);
check(thin.selected.length === 11 && thin.shortage.MCQ?.got === 10 && thin.shortage.SHORT_ANSWER?.got === 1 && thin.shortage.PROBLEM_SOLVING?.got === 0 && new Set(thin.selected.map((q) => q.id)).size === 11, 'a thin bank is never padded with duplicates: it reports the real eligible counts');
check(thin.eligibleCount.MCQ === 10 && thin.eligibleCount.SHORT_ANSWER === 1, 'eligible counts are reported per type');
check(selectExamQuestions([], EXAM_DEFAULTS.distribution).selected.length === 0, 'an empty pool gives an empty exam (the caller refuses to start it)');

// validity
const brokenMcq1 = { ...mcq(100), correctAnswer: 'Z' };
const brokenMcq2 = { ...mcq(101), options: [{ letter: 'A', text: 'only one' }] };
const brokenMcq3 = { ...mcq(102), options: [{ letter: 'A', text: 'x' }, { letter: 'A', text: 'y' }] };
const brokenMcq4 = { ...mcq(103), options: [{ letter: 'A', text: ' ' }, { letter: 'B', text: 'y' }] };
const brokenSa = { ...sa(100), expectedConcepts: [] };
const brokenSa2 = { ...sa(101), expectedConcepts: ['', '  '] };
const emptyText = { ...ps(100), question: '   ' };
const zeroMax = { ...mcq(104), maxScore: 0 };
const unknownType = { ...mcq(105), questionType: 'TRUE_FALSE' };
check([brokenMcq1, brokenMcq2, brokenMcq3, brokenMcq4, brokenSa, brokenSa2, emptyText, zeroMax, unknownType].every((q) => !isValidExamQuestion(q)), 'invalid questions are rejected (bad answer key, 1 option, duplicate letters, blank option, no key points, blank text, zero marks, unsupported type)');
check(isValidExamQuestion(mcq(1)) && isValidExamQuestion(sa(1)) && isValidExamQuestion(ps(1)), 'valid questions are accepted');
const withBroken = selectExamQuestions([...full, brokenMcq1, brokenSa, emptyText, mcq(3)], EXAM_DEFAULTS.distribution);
check(withBroken.selected.length === 25 && withBroken.selected.every(isValidExamQuestion) && new Set(withBroken.selected.map((q) => q.id)).size === 25, 'broken and duplicate-id rows in the pool never reach the exam');

// unseen preference
const seen = new Set(Array.from({ length: 10 }, (_, i) => `m${i}`)); // 10 seen, 8 unseen MCQ
let allUnseenIncluded = true;
for (let i = 0; i < 100; i++) {
  const picks = new Set(selectExamQuestions(full, EXAM_DEFAULTS.distribution, seen).selected.map((q) => q.id));
  for (let k = 10; k < 18; k++) if (!picks.has(`m${k}`)) allUnseenIncluded = false;
}
check(allUnseenIncluded, 'unseen questions are always chosen first when enough exist (all 8 unseen MCQs are in every exam)');
const allSeen = new Set(full.map((q) => q.id));
check(selectExamQuestions(full, EXAM_DEFAULTS.distribution, allSeen).selected.length === 25, 'when the student has seen everything, seen questions are used (no shortage, still no duplicates)');

// shuffling
const firsts = new Set<string>();
const orders = new Set<string>();
for (let i = 0; i < 200; i++) { const s = selectExamQuestions(full, EXAM_DEFAULTS.distribution).selected; firsts.add(s[0].id); orders.add(s.map((q) => q.id).join(',')); }
check(orders.size > 150, `question order differs between attempts (${orders.size} different orders in 200 attempts)`);
check(firsts.size > 10, 'the first question varies');
const typeAtFront = new Set<string>();
for (let i = 0; i < 200; i++) typeAtFront.add(selectExamQuestions(full, EXAM_DEFAULTS.distribution).selected[0].questionType);
check(typeAtFront.size === 3, 'question types are mixed through the exam, not grouped');
// the pool object is not mutated
const snapshot = JSON.stringify(full);
selectExamQuestions(full, EXAM_DEFAULTS.distribution);
check(JSON.stringify(full) === snapshot, 'selection does not modify the pool');

console.log(`\n${passed} passed, ${failed} failed (full topic exam rules and selection)`);
process.exit(failed ? 1 : 0);
