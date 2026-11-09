// Validates the DSA > Arrays pilot draft: structure, quotas, rubric sums, and RECOMPUTES every numerical answer independently. No database access.
//   node content-drafts/final-test/validateArraysDraft.cjs
const d = require('./DSA_Arrays.draft.json');
let ok = 0, bad = 0; const t = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL: ' + m); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const Q = Object.fromEntries(d.questions.map((q) => [q.id, q]));
const ps = d.questions.filter((q) => q.questionType === 'PROBLEM_SOLVING'), sa = d.questions.filter((q) => q.questionType === 'SHORT_ANSWER');
t(ps.length >= 15, '>= 15 problem-solving'); t(sa.length >= 5, '>= 5 short theory');
t(ps.filter((q) => q.marks === 10).length === 6 && ps.filter((q) => q.marks === 5).length === 9, '9 x 5-mark + 6 x 10-mark problem-solving');
for (const q of d.questions) {
  const sum = q.rubric.reduce((n, c) => n + c.marks, 0);
  t(sum === q.marks, q.id + ': rubric sums to marks (' + sum + ' vs ' + q.marks + ')');
  t(q.stem && q.modelAnswer && q.subtopic && q.expectedMinutes > 0 && ['EASY', 'MEDIUM', 'HARD'].includes(q.difficulty), q.id + ': complete metadata');
  t(new Set(q.rubric.map((c) => c.id)).size === q.rubric.length, q.id + ': unique criterion ids');
}
t(new Set(d.questions.map((q) => q.stem)).size === d.questions.length, 'no duplicate stems');
const subs = new Set(d.questions.map((q) => q.subtopic));
for (const s of ['Traversal', 'Searching', 'Insertion', 'Deletion', 'Memory mapping', '1-D arrays', '2-D arrays (row-major, column-major)']) t(subs.has(s), 'covers subtopic ' + s);
// independent recomputation
const addr1 = (b, i, lb, sz) => b + (i - lb) * sz;
t(Q['ARR-PS-01'].check.a === addr1(2000, 23, 0, 4) && Q['ARR-PS-01'].check.b === addr1(2000, 23, 1, 4), 'PS-01 addresses');
const rm = (b, i, j, lr, lc, R, C, sz) => b + ((i - lr) * C + (j - lc)) * sz, cm = (b, i, j, lr, lc, R, C, sz) => b + ((j - lc) * R + (i - lr)) * sz;
t(Q['ARR-PS-02'].check.rowMajor === rm(5000, 6, 11, 0, 0, 10, 15, 4) && Q['ARR-PS-02'].check.colMajor === cm(5000, 6, 11, 0, 0, 10, 15, 4), 'PS-02 addresses');
{ const R = 5 - -2 + 1, C = 9 - 3 + 1; const c = Q['ARR-PS-03'].check; t(c.rows === R && c.cols === C && c.bytes === R * C * 2 && c.colMajor === cm(1200, 1, 6, -2, 3, R, C, 2) && c.rowMajor === rm(1200, 1, 6, -2, 3, R, C, 2), 'PS-03 dimensions and addresses'); }
{ const A = [3, -1, 4, 1, -5, 9, 2]; const P = A.map((_, i) => A.slice(0, i + 1).reduce((a, b) => a + b, 0)); const c = Q['ARR-PS-05'].check; t(eq(c.P, P) && c.sum2to5 === A.slice(2, 6).reduce((a, b) => a + b) && c.sum0to3 === A.slice(0, 4).reduce((a, b) => a + b), 'PS-05 prefix sums'); }
{ const A = [4, 8, 15, 16, 23, 42, 57, 61, 70, 88]; let lo = 0, hi = 9; const mids = []; let idx = -1; while (lo <= hi) { const m = Math.floor((lo + hi) / 2); mids.push(m); if (A[m] === 57) { idx = m; break; } if (A[m] < 57) lo = m + 1; else hi = m - 1; } const c = Q['ARR-PS-06'].check; t(eq(c.mids, mids) && c.index === idx && c.comparisons === mids.length, 'PS-06 binary search trace'); }
{ const c = Q['ARR-PS-07'].check; t(c.binary1000 === Math.floor(Math.log2(1000)) + 1 && c.binary1e6 === Math.floor(Math.log2(1e6)) + 1 && c.expectedLinear === (1000 + 1) / 2 && c.linear === 1000, 'PS-07 counts'); }
{ const A = [5, 9, 12, 20, 31]; const r = [...A, 15].sort((a, b) => a - b); const c = Q['ARR-PS-08'].check; t(eq(c.result, r) && c.shifts === A.filter((x) => x > 15).length, 'PS-08 insertion'); }
{ let cap = 1, size = 0, resizes = 0, copies = 0; for (let k = 0; k < 17; k++) { if (size === cap) { copies += size; cap *= 2; resizes++; } size++; } const c = Q['ARR-PS-09'].check; t(c.resizes === resizes && c.capacity === cap && c.copies === copies, 'PS-09 dynamic array'); }
{ const A = [7, 3, 9, 4, 8, 1]; const o = A.filter((_, i) => i !== 2); const u = [...A]; u[2] = u[u.length - 1]; u.pop(); const c = Q['ARR-PS-10'].check; t(eq(c.ordered, o) && c.shifts === A.length - 3 && eq(c.unordered, u), 'PS-10 deletion'); }
{ const r = [2, 7, 2, 2, 5, 7, 2].filter((x) => x !== 2); const c = Q['ARR-PS-11'].check; t(eq(c.result, r) && c.length === r.length, 'PS-11 remove all'); }
{ const A = [1, 2, 3, 4, 5, 6, 7], k = 3; const r = [...A.slice(-k), ...A.slice(0, -k)]; const c = Q['ARR-PS-12'].check; t(eq(c.result, r) && c.kmod === 10 % 7, 'PS-12 rotation'); }
{ const a = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]]; let s = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) if ((i + j) % 2 === 0) s += a[i][j]; t(Q['ARR-PS-13'].check.output === s, 'PS-13 output'); }
{ const M = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]; let sw = 0; for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { [M[i][j], M[j][i]] = [M[j][i], M[i][j]]; sw++; } const c = Q['ARR-PS-14'].check; t(eq(c.result, M) && c.swaps === sw, 'PS-14 transpose'); }
{ const dense = 6 * 7 * 4, trip = (8 + 1) * 3 * 4; let be = 0; while (12 * (be + 2) < dense) be++; const c = Q['ARR-PS-15'].check; t(c.dense === dense && c.triplet === trip && c.breakEven === be && 12 * (be + 1) < dense && !(12 * (be + 2) < dense), 'PS-15 sparse sizes (largest t = ' + be + ')'); }
console.log(`${ok} checks passed, ${bad} failed (DSA > Arrays pilot draft)`); process.exit(bad ? 1 : 0);
