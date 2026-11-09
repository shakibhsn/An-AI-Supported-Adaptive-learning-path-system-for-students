/**
 * Unit tests (no database): questions outside the approved outline are listed, valid, and never reach a Full Topic Exam.
 * Run: npx tsx tests/outsideOutline.test.ts   (part of `npm test`)
 */
import fs from 'fs';
import path from 'path';
import { loadOutsideOutline, outsideOutlineTexts } from '../src/services/outsideOutline.service';
import { selectExamQuestions, PoolQuestion } from '../src/services/examSelection.service';
import { EXAM_DEFAULTS } from '../src/services/examConfig.service';

let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }

const dir = path.join(__dirname, '../src/data/courses');
const bank = (c: string) => JSON.parse(fs.readFileSync(path.join(dir, c, 'assessment.json'), 'utf8')) as any[];

for (const course of fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'outsideOutline.json')))) {
  const list = loadOutsideOutline(course);
  const qs = bank(course);
  check(list.length > 0, `${course}: outsideOutline.json loads (${list.length} entries)`);
  check(list.every((e) => e.reason && e.reason.trim()), `${course}: every entry states a reason`);
  check(list.every((e) => qs.some((q) => q.topic === e.topic && q.question === e.question)), `${course}: every entry matches exactly one real bank question (no typos, nothing invented)`);
  check(new Set(list.map((e) => e.topic + '|' + e.question)).size === list.length, `${course}: no duplicate entries`);
}

// DSA: the exam pool loses exactly those questions and keeps the rest of the topic
const dsa = bank('dsa');
for (const [topic, removed, left] of [['Graphs', 6, { MCQ: 14, SHORT_ANSWER: 6, PROBLEM_SOLVING: 4 }], ['Trees', 3, { MCQ: 16, SHORT_ANSWER: 5, PROBLEM_SOLVING: 6 }]] as const) {
  const out = outsideOutlineTexts('dsa', topic);
  check(out.size === removed, `DSA ${topic}: ${removed} out-of-outline questions listed`, String(out.size));
  const pool: PoolQuestion[] = dsa.filter((q) => q.topic === topic && q.subtopic).map((q, i) => ({ id: topic + i, question: q.question, questionType: q.questionType, subtopic: q.subtopic, options: q.options, correctAnswer: q.correctAnswer, expectedConcepts: q.expectedConcepts ?? q.acceptableKeyPoints ?? q.expectedAnswer, maxScore: q.maxScore }));
  const kept = pool.filter((q) => !out.has(q.question));
  const sel = selectExamQuestions(kept, EXAM_DEFAULTS.distribution);
  check(sel.selected.every((q) => !out.has(q.question)), `DSA ${topic}: no selected exam question is outside the outline`);
  for (const t of ['MCQ', 'SHORT_ANSWER', 'PROBLEM_SOLVING'] as const) check(sel.eligibleCount[t] === (left as any)[t], `DSA ${topic}: ${t} pool = ${(left as any)[t]}`, String(sel.eligibleCount[t]));
  console.log(`  ${topic}: exam would hold ${sel.selected.length} questions; shortage = ${JSON.stringify(sel.shortage)}`);
}
check(outsideOutlineTexts('nope', 'Graphs').size === 0 && outsideOutlineTexts('../x', 'Graphs').size === 0, 'unknown or unsafe course code is ignored safely');
check(outsideOutlineTexts('dsa', 'Arrays').size === 0, 'other topics are untouched');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
