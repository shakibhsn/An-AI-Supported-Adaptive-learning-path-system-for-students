/**
 * Validates every src/data/courses/<course>/workedSolutions.json (no database, no network):
 * each solution belongs to a real Problem/Application question, is clearly UNVERIFIED, has real step-by-step content,
 * and the question bank itself is untouched by the solutions.
 * Run: npx tsx tests/workedSolutions.test.ts   (part of `npm test`)
 */
import fs from 'fs';
import path from 'path';
import { workedSolutionFor, loadAllWorkedSolutions, UNVERIFIED_SOLUTION_NOTE } from '../src/services/workedSolutions.service';

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }

const root = path.join(__dirname, '../src/data/courses');
let totalSolutions = 0;
const coverage: string[] = [];
for (const course of fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, 'assessment.json')))) {
  const a = JSON.parse(fs.readFileSync(path.join(root, course, 'assessment.json'), 'utf8'));
  const list: any[] = Array.isArray(a) ? a : Object.values(a).flat();
  const ps = list.filter((q) => q.questionType === 'PROBLEM_SOLVING');
  const file = path.join(root, course, 'workedSolutions.json');
  if (!fs.existsSync(file)) { coverage.push(`${course.toUpperCase()}: 0/${ps.length}`); continue; }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sols: Record<string, any> = raw.solutions || {};
  const keys = Object.keys(sols);
  totalSolutions += keys.length;
  coverage.push(`${course.toUpperCase()}: ${keys.length}/${ps.length}`);
  const psText = new Set(ps.map((q) => q.question));
  check(/UNVERIFIED/.test(String(raw._status)), `${course}: the file is declared UNVERIFIED`);
  check(keys.every((k) => psText.has(k)), `${course}: every solution belongs to a real Problem/Application question`, keys.filter((k) => !psText.has(k)).join(' | ').slice(0, 200));
  check(keys.every((k) => sols[k].status === 'UNVERIFIED'), `${course}: every solution is marked UNVERIFIED`);
  check(keys.every((k) => Array.isArray(sols[k].steps) && sols[k].steps.length >= 3 && sols[k].steps.every((s: unknown) => typeof s === 'string' && (s as string).trim().length >= 15)), `${course}: every solution has at least 3 real steps`);
  check(keys.every((k) => !/instructor[- ]approved|verified by/i.test(JSON.stringify(sols[k]).replace(/not (reviewed or )?approved by an instructor|Unverified/gi, ''))), `${course}: no solution claims to be verified or instructor-approved`);
  check(!keys.some((k) => /TODO|lorem|placeholder|\.\.\.\.|xxx/i.test(JSON.stringify(sols[k]))), `${course}: no placeholder text`);
  check(new Set(keys.map((k) => JSON.stringify(sols[k].steps))).size === keys.length, `${course}: no two questions share an identical solution (nothing copy-pasted)`);
  // the lookup used by the review
  const first = ps.find((q) => sols[q.question]);
  if (first) {
    const w = workedSolutionFor(course.toUpperCase(), first.question);
    check(!!w && w.status === 'UNVERIFIED' && w.steps.length >= 3, `${course}: lookup by course code and question text works`);
  }
  check(list.filter((q) => q.questionType === 'MCQ').every((q) => workedSolutionFor(course, q.question) === null), `${course}: no MCQ receives a worked solution`);
  check(Object.keys(loadAllWorkedSolutions(course)).length === keys.length, `${course}: loader returns every solution`);
}
check(workedSolutionFor('nope', 'x') === null && workedSolutionFor('../etc', 'x') === null && workedSolutionFor(null, 'x') === null && workedSolutionFor('dsa', 'a question that does not exist') === null, 'unknown course / unsafe code / unknown question: no solution (and no path traversal)');
check(/Unverified/.test(UNVERIFIED_SOLUTION_NOTE) && /not reviewed or approved by an instructor/.test(UNVERIFIED_SOLUTION_NOTE), 'the student-facing note says unverified and not instructor-approved');
console.log(`Coverage (solutions / Problem-Application questions): ${coverage.join('  ')}; total solutions ${totalSolutions}`);
console.log(`\n${passed} passed, ${failed} failed (worked solutions validator)`);
process.exit(failed ? 1 : 0);
