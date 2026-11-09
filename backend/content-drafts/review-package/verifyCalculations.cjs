/**
 * Independent recomputation of every numeric/logic answer stated in the UNVERIFIED drafts. No database, no network.
 * Run from backend/:  node content-drafts/review-package/verifyCalculations.cjs   (writes CALCULATION_EVIDENCE.md)
 */
const fs = require('fs'), path = require('path');
const rows = []; let fails = 0;
const ok = (id, what, got, want) => { const pass = JSON.stringify(got) === JSON.stringify(want); if (!pass) fails++; rows.push({ id, what, got, want, pass }); };
const near = (id, what, got, want, tol = 0.01) => { const pass = Math.abs(got - want) <= tol; if (!pass) fails++; rows.push({ id, what, got: +got.toFixed(4), want, pass }); };

// ---- page replacement
const fifo = (s, n) => { const f = []; let c = 0; for (const p of s) if (!f.includes(p)) { c++; if (f.length === n) f.shift(); f.push(p); } return c; };
const lru = (s, n) => { const f = []; let c = 0; for (const p of s) { const i = f.indexOf(p); if (i >= 0) { f.splice(i, 1); f.push(p); } else { c++; if (f.length === n) f.shift(); f.push(p); } } return c; };
const opt = (s, n) => { const f = []; let c = 0; s.forEach((p, i) => { if (!f.includes(p)) { c++; if (f.length === n) { let far = -1, v = 0; f.forEach((q, j) => { let k = s.indexOf(q, i + 1); if (k < 0) k = 1e9; if (k > far) { far = k; v = j; } }); f.splice(v, 1); } f.push(p); } }); return c; };
const s43 = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5], s44 = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2], s47 = [1, 2, 3, 4, 2, 1, 5, 6, 2, 1, 2, 3, 7, 6, 3, 2, 1, 2, 3, 6];
ok('OS#43', 'FIFO, 4 frames, 12-ref string', fifo(s43, 4), 10); ok('OS#43', 'FIFO, 3 frames (Belady example in draft)', fifo(s43, 3), 9);
ok('OS#44', 'FIFO 3 frames', fifo(s44, 3), 10); ok('OS#44', 'LRU 3 frames', lru(s44, 3), 9); ok('OS#44', 'OPT 3 frames (draft says 7)', opt(s44, 3), 7);
ok('OS#47', 'OPT 3 frames', opt(s47, 3), 11); ok('OS#47', 'FIFO 3 frames (draft says 16)', fifo(s47, 3), 16); ok('OS#47', 'LRU 3 frames (draft says 15)', lru(s47, 3), 15);

// ---- CPU scheduling (time-stepped simulation)
function srtf(ps) { const rem = ps.map(p => p.b), done = ps.map(() => null); let t = 0; while (done.some(d => d === null)) { let best = -1; ps.forEach((p, i) => { if (p.a <= t && rem[i] > 0 && (best < 0 || rem[i] < rem[best])) best = i; }); if (best < 0) { t++; continue; } rem[best]--; t++; if (rem[best] === 0) done[best] = t; } return ps.map((p, i) => ({ ct: done[i], tat: done[i] - p.a, wt: done[i] - p.a - p.b })); }
const r20 = srtf([{ a: 0, b: 8 }, { a: 1, b: 4 }, { a: 2, b: 9 }, { a: 3, b: 5 }]); ok('OS#20', 'SRTF waiting time of P2', r20[1].wt, 0); ok('OS#20', 'SRTF completion P1,P2,P3,P4 (draft: 17,5,26,10)', r20.map(x => x.ct), [17, 5, 26, 10]);
const r22 = srtf([{ a: 0, b: 7 }, { a: 2, b: 4 }, { a: 4, b: 1 }, { a: 5, b: 4 }]); ok('OS#22', 'SRTF completion (draft: 16,7,5,11)', r22.map(x => x.ct), [16, 7, 5, 11]); ok('OS#22', 'SRTF waiting (draft: 9,1,0,2)', r22.map(x => x.wt), [9, 1, 0, 2]); near('OS#22', 'average waiting', r22.reduce((s, x) => s + x.wt, 0) / 4, 3.0);
function rr(bursts, q) { const rem = bursts.slice(), ct = bursts.map(() => 0), queue = bursts.map((_, i) => i); let t = 0; while (queue.length) { const i = queue.shift(), run = Math.min(q, rem[i]); t += run; rem[i] -= run; if (rem[i] > 0) queue.push(i); else ct[i] = t; } return ct.map((c, i) => c - bursts[i]); }
ok('OS#18', 'Round Robin q=2 waiting P1,P2,P3 (draft: 4,5,4)', rr([5, 3, 1], 2), [4, 5, 4]);
const fcfs = ps => { let t = 0; return ps.map(p => { t = Math.max(t, p.a) + p.b; return { ct: t, tat: t - p.a, wt: t - p.a - p.b }; }); };
const r21 = fcfs([{ a: 0, b: 5 }, { a: 1, b: 3 }, { a: 2, b: 2 }]); ok('OS#21', 'FCFS CT (5,8,10)', r21.map(x => x.ct), [5, 8, 10]); ok('OS#21', 'FCFS TAT (5,7,8)', r21.map(x => x.tat), [5, 7, 8]); ok('OS#21', 'FCFS WT (0,4,6)', r21.map(x => x.wt), [0, 4, 6]);

// ---- memory
ok('OS#36', 'offset bits for 4 KB pages / page-number bits', [Math.log2(4096), 32 - Math.log2(4096)], [12, 20]);
ok('OS#38', 'page, offset, physical address (page size 1024, address 2300, page 2 -> frame 9)', [Math.floor(2300 / 1024), 2300 % 1024, 9 * 1024 + (2300 % 1024)], [2, 252, 9468]);
function fit(blocks, reqs, kind) { const b = blocks.slice(), out = []; for (const r of reqs) { let idx = -1; b.forEach((s, i) => { if (s >= r && (idx < 0 || (kind === 'best' && s < b[idx]))) { if (kind === 'first') { if (idx < 0) idx = i; } else idx = i; } }); out.push(idx); if (idx >= 0) b[idx] -= r; } return { out, left: b }; }
const ff = fit([100, 500, 200, 300, 600], [212, 417, 112], 'first'), bf = fit([100, 500, 200, 300, 600], [212, 417, 112], 'best');
ok('OS#39', 'first-fit block indexes (500, 600, 500 => 1,4,1)', ff.out, [1, 4, 1]); ok('OS#39', 'first-fit leftovers (draft: 176 in block of 500, 183 in block of 600)', [ff.left[1], ff.left[4]], [176, 183]);
ok('OS#39', 'best-fit block indexes (300, 500, 200 => 3,1,2)', bf.out, [3, 1, 2]); ok('OS#39', 'best-fit leftovers (88, 83, 88)', [bf.left[3], bf.left[1], bf.left[2]], [88, 83, 88]);
const KB = 1024; const blocks = [12, 1024, 1024 ** 2, 1024 ** 3]; const total = blocks.reduce((s, x) => s + x, 0);
ok('OS#52', 'data blocks total (draft: 1,074,791,436)', total, 1074791436); near('OS#52', 'max file size in TB (about 4.004)', total * 4 * KB / 1024 ** 4, 4.0039, 0.001);

// ---- computer architecture arithmetic
ok('CA#6', '0111 + 0001', (0b0111 + 0b0001).toString(2).padStart(4, '0'), '1000');
ok('CA#7', 'hex 1F to binary / decimal', [parseInt('1F', 16).toString(2).padStart(8, '0'), parseInt('1F', 16)], ['00011111', 31]);
ok('CA#8', '20 - 25 in 8-bit two complement', [((20 - 25) & 0xff).toString(2).padStart(8, '0'), (((20 - 25) & 0xff) << 24) >> 24], ['11111011', -5]);
const frac = x => { let s = '', n = 0; while (x > 0 && n++ < 20) { x *= 2; s += x >= 1 ? '1' : '0'; if (x >= 1) x -= 1; } return '0.' + s; }; ok('CA#9', '0.625 to binary', frac(0.625), '0.101');
const f32 = new Float32Array([-6.25]); const bits = new Uint32Array(f32.buffer)[0]; ok('CA#11', 'IEEE 754 single of -6.25 (hex, sign|exp|fraction)', [bits.toString(16).toUpperCase(), (bits >>> 31), ((bits >>> 23) & 0xff).toString(2), (bits & 0x7fffff).toString(2).padStart(23, '0')], ['C0C80000', 1, '10000001', '10010000000000000000000']);
ok('CA#10', '8-bit signed overflow example 100 + 50 (pattern, signed value)', [((100 + 50) & 0xff).toString(2).padStart(8, '0'), (((100 + 50) & 0xff) << 24) >> 24], ['10010110', -106]);
const bools = (f, g) => { for (let m = 0; m < 8; m++) { const A = m >> 2 & 1, B = m >> 1 & 1, C = m & 1; if (f(A, B, C) !== g(A, B, C)) return false; } return true; };
ok('CA#13', 'A + AB == A (truth table)', bools((A, B) => A | (A & B), (A) => A), true);
ok('CA#14', 'AB + AB\' + A\'B == A + B (truth table)', bools((A, B) => (A & B) | (A & (B ^ 1)) | ((A ^ 1) & B), (A, B) => A | B), true);
const mins = [0, 1, 2, 5, 6, 7]; const F = (A, B, C) => +mins.includes(A * 4 + B * 2 + C);
ok('CA#17', 'F = A\'B\' + BC\' + AC equals minterms 0,1,2,5,6,7', bools(F, (A, B, C) => ((A ^ 1) & (B ^ 1)) | (B & (C ^ 1)) | (A & C)), true);
ok('CA#17', 'alternative F = A\'C\' + B\'C + AB equals the same function', bools(F, (A, B, C) => ((A ^ 1) & (C ^ 1)) | ((B ^ 1) & C) | (A & B)), true);
const nand = (a, b) => (a & b) ^ 1; let nandOk = true; for (const a of [0, 1]) for (const b of [0, 1]) { if (nand(nand(a, b), nand(a, b)) !== (a & b)) nandOk = false; if (nand(nand(a, a), nand(b, b)) !== (a | b)) nandOk = false; if (nand(a, a) !== (a ^ 1)) nandOk = false; }
ok('CA#15/#16', 'NAND-only AND (2 gates), OR (3 gates), NOT (1 gate) truth tables', nandOk, true);
ok('CA#28', '4-bit opcode distinct operations', 2 ** 4, 16);
ok('CA#54', 'CPU time: 1,000,000 x CPI 2 x 0.5 ns (ns)', 1e6 * 2 * 0.5, 1e6);
near('CA#56', 'CPU A seconds', 2e9 * 1.5 * 0.4e-9, 1.2); near('CA#56', 'CPU B seconds', 2.5e9 * 1.0 * 0.4e-9, 1.0);
const am = (f, n) => 1 / (f + (1 - f) / n); near('CA#58', 'Amdahl f=0.3 N=4', am(0.3, 4), 2.105, 0.001); near('CA#58', 'Amdahl f=0.3 N=8', am(0.3, 8), 2.58, 0.005); near('CA#58', 'limit 1/f', 1 / 0.3, 3.33, 0.005);
near('CA#55', 'Amdahl f=0.1 N=4 (draft: 3.08)', am(0.1, 4), 3.08, 0.005);
near('CA#59', 'f=0.2, 8 cores (3.33)', am(0.2, 8), 3.33, 0.005); near('CA#59', 'f=0.1, 8 cores (4.71)', am(0.1, 8), 4.71, 0.005); near('CA#59', 'f=0.2, 16 cores (4.0)', am(0.2, 16), 4.0, 0.005);
// pipeline timeline for CA#52: stalls = (cycle when SUB can read) - (cycle of SUB's natural ID)
ok('CA#52', 'stall count: ADD WB in cycle 5; SUB natural ID cycle 3; read in WB cycle (write 1st half/read 2nd half) => 2; no same-cycle read => 3', [5 - 3, 6 - 3], [2, 3]);

// ---- database theory
const closure = (attrs, fds) => { const c = new Set(attrs); let ch = true; while (ch) { ch = false; for (const [l, r] of fds) if ([...l].every(x => c.has(x)) && ![...r].every(x => c.has(x))) { [...r].forEach(x => c.add(x)); ch = true; } } return [...c].sort().join(''); };
ok('DBMS#32', 'A+ with {A->B, B->C, A->D}', closure('A', [['A', 'B'], ['B', 'C'], ['A', 'D']]), 'ABCD');
ok('DBMS#34', '(AC)+ with {A->B, BC->D}', closure('AC', [['A', 'B'], ['BC', 'D']]), 'ABCD');
ok('DBMS#40', 'A+ and C+ with {A->BC, C->D}', [closure('A', [['A', 'BC'], ['C', 'D']]), closure('C', [['A', 'BC'], ['C', 'D']])], ['ABCD', 'CD']);
const F35 = [['A', 'B'], ['A', 'C'], ['CD', 'E'], ['B', 'D'], ['E', 'A']]; const all = 'ABCDE';
ok('DBMS#35', 'no FD of F is redundant (each removed in turn, RHS no longer derivable)', F35.map((fd, i) => closure(fd[0], F35.filter((_, j) => j !== i)).includes(fd[1])), [false, false, false, false, false]);
ok('DBMS#35', 'no extraneous attribute in CD->E (D+ and C+ lack E)', [closure('D', F35).includes('E'), closure('C', F35).includes('E')], [false, false]);
const subsets = s => { const o = []; for (let m = 1; m < 1 << s.length; m++) o.push([...s].filter((_, i) => m >> i & 1).join('')); return o; };
const sk = subsets(all).filter(x => closure(x, F35) === all); const keys = sk.filter(x => !sk.some(y => y !== x && [...y].every(c => x.includes(c)) && y.length < x.length));
ok('DBMS#35', 'candidate keys (draft: A, E, CD, BC)', keys.sort(), ['A', 'BC', 'CD', 'E']);
ok('DBMS#31', 'candidate keys of R(A,B,C) with A->BC', (() => { const k = subsets('ABC').filter(x => closure(x, [['A', 'BC']]) === 'ABC'); return k.filter(x => !k.some(y => y.length < x.length && [...y].every(c => x.includes(c)))); })(), ['A']);
// conflict serializability of the two DBMS schedules
const conflictCycle = ops => { const g = {}; for (let i = 0; i < ops.length; i++) for (let j = i + 1; j < ops.length; j++) { const [t1, o1, x1] = ops[i], [t2, o2, x2] = ops[j]; if (t1 !== t2 && x1 === x2 && (o1 === 'W' || o2 === 'W')) (g[t1] = g[t1] || new Set()).add(t2); } return Object.keys(g).map(Number).some(a => [...g[a]].some(b => g[b] && g[b].has(a))); };
ok('DBMS#44', 'schedule R1(A) R2(A) W1(A) W2(A) has a precedence cycle (not serializable)', conflictCycle([[1, 'R', 'A'], [2, 'R', 'A'], [1, 'W', 'A'], [2, 'W', 'A']]), true);
ok('DBMS#44', 'serial-like schedule R1 W1 R2 W2 has no cycle', conflictCycle([[1, 'R', 'A'], [1, 'W', 'A'], [2, 'R', 'A'], [2, 'W', 'A']]), false);
ok('DBMS#46', 'schedule W1(A) R2(A) R2(B) W1(B) has a cycle (not serializable)', conflictCycle([[1, 'W', 'A'], [2, 'R', 'A'], [2, 'R', 'B'], [1, 'W', 'B']]), true);
// 2PL check for DBMS#51
const twoPL = seq => { let shrinking = false; for (const s of seq) { if (s.startsWith('unlock')) shrinking = true; else if (s.startsWith('lock') && shrinking) return false; } return true; };
ok('DBMS#51', 'sequence is NOT two-phase', twoPL(['lock-S(A)', 'lock-X(B)', 'unlock(A)', 'lock-X(C)', 'unlock(B)', 'unlock(C)']), false);
ok('DBMS#57', 'h(25) = 25 mod 10', 25 % 10, 5);

// ---- every numeric/answer claim in the drafts is covered by a row above? (informational list of draft entries carrying an answer)
const ans = {}; for (const c of ['os', 'ca', 'dbms']) { const s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', c, 'workedSolutions.draft.json'), 'utf8')).solutions; ans[c] = Object.values(s).filter(x => x.answer).length; }

let md = '# Calculation verification evidence (generated by verifyCalculations.cjs)\nRecomputed independently in code; no database or network. Result: **' + (fails ? fails + ' FAILED' : 'ALL ' + rows.length + ' CHECKS PASSED') + '**.\nDrafts that carry a stated final answer: OS ' + ans.os + ', CA ' + ans.ca + ', DBMS ' + ans.dbms + '. Qualitative answers (design, explanation, SQL and relational-algebra text) cannot be machine-verified and are listed in REVIEW_PACKAGE for human review.\n\n| Ref | Check | Computed | Draft states | Result |\n|---|---|---|---|---|\n';
for (const r of rows) md += `| ${r.id} | ${r.what.replace(/\|/g, '/')} | ${JSON.stringify(r.got)} | ${JSON.stringify(r.want)} | ${r.pass ? 'PASS' : 'FAIL'} |\n`;
md += '\nNote: refs use the zero-based index in the course Problem-Solving list (see QUESTION_SOLUTION_MAPPING.csv).\n';
fs.writeFileSync(path.join(__dirname, 'CALCULATION_EVIDENCE.md'), md);
console.log(rows.length + ' checks, ' + fails + ' failed'); rows.filter(r => !r.pass).forEach(r => console.log('FAIL', r.id, r.what, JSON.stringify(r.got), JSON.stringify(r.want)));
process.exit(fails ? 1 : 0);
