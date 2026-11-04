/**
 * Unit tests (no database, no network) for the Adaptive PRACTICE quiz rules: the rolling-window difficulty rule for
 * Easy / Medium / Hard, fair question order, and option ordering. NOT the Adaptive Assessment Hub.
 * Run: npx tsx tests/practiceQuiz.unit.test.ts   (part of `npm test`)
 */
import { ADAPTIVE_CONFIG, recommendDifficulty, pickPracticeQuestions, shufflePracticeOptions, AttemptRecord, Difficulty } from '../src/services/adaptiveQuestion.service';

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}
const hist = (tier: Difficulty, pattern: string): AttemptRecord[] => pattern.split('').map((c) => ({ difficulty: tier, isCorrect: c === 'Y' }));

// --- the existing, approved constants are unchanged -------------------------------------------------------------
check(ADAPTIVE_CONFIG.MIN_ATTEMPTS === 3 && ADAPTIVE_CONFIG.WINDOW_SIZE === 6 && ADAPTIVE_CONFIG.PROMOTE_THRESHOLD === 0.8 && ADAPTIVE_CONFIG.DEMOTE_THRESHOLD === 0.5, 'rolling-window constants are unchanged (min 3 answers, window 6, promote at 80%, step back below 50%)');

// --- each tier, independently --------------------------------------------------------------------------------------
const up: Record<Difficulty, Difficulty> = { EASY: 'MEDIUM', MEDIUM: 'HARD', HARD: 'HARD' };
const down: Record<Difficulty, Difficulty> = { EASY: 'EASY', MEDIUM: 'EASY', HARD: 'MEDIUM' };
for (const tier of ['EASY', 'MEDIUM', 'HARD'] as Difficulty[]) {
  const r80 = recommendDifficulty(hist(tier, 'YYYYN'), tier); // 80%
  check(r80.recommendedDifficulty === up[tier] && r80.accuracy === 0.8, `${tier}: exactly 80% over the window ${tier === 'HARD' ? 'stays at HARD (top tier)' : 'moves up to ' + up[tier]}`);
  const r79 = recommendDifficulty(hist(tier, 'YYYYNN'), tier); // 66.7%
  check(r79.recommendedDifficulty === tier && r79.direction === 'hold', `${tier}: below 80% (67%) holds`);
  const r60 = recommendDifficulty(hist(tier, 'YYYNN'), tier); // 60%
  check(r60.recommendedDifficulty === tier, `${tier}: 60% holds (not low enough to step back)`);
  const r50 = recommendDifficulty(hist(tier, 'YYNN'), tier); // exactly 50%
  check(r50.recommendedDifficulty === tier && r50.direction === 'hold', `${tier}: exactly 50% holds (the step-back rule is strictly below 50%)`);
  const r40 = recommendDifficulty(hist(tier, 'YYNNN'), tier); // 40%
  check(r40.recommendedDifficulty === down[tier], `${tier}: 40% ${tier === 'EASY' ? 'stays at EASY (bottom tier)' : 'steps back exactly ONE tier to ' + down[tier]}`);
  const few = recommendDifficulty(hist(tier, 'NN'), tier);
  check(few.recommendedDifficulty === tier && few.accuracy === null && /need at least 3/.test(few.reason), `${tier}: fewer than 3 answers never changes the tier`);
}
check(recommendDifficulty(hist('HARD', 'NNNNNN'), 'HARD').recommendedDifficulty === 'MEDIUM', 'a failing HARD run goes to MEDIUM, never straight to EASY');
// only the last 6 answers at the CURRENT tier count (an old slump does not pin the tier)
check(recommendDifficulty(hist('MEDIUM', 'NNNNNNYYYYYY'), 'MEDIUM').recommendedDifficulty === 'HARD', 'only the most recent 6 answers at the current tier are used');
// answers given at another tier do not count towards this tier
const mixed = [...hist('EASY', 'NNNNNN'), ...hist('MEDIUM', 'YYYYY')];
check(recommendDifficulty(mixed, 'MEDIUM').recommendedDifficulty === 'HARD', 'answers from another tier are ignored');

// --- fair question order ------------------------------------------------------------------------------------------------
const pool = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
const N = 60000;
const firstCount: Record<string, number> = {};
for (let i = 0; i < N; i++) { const first = pickPracticeQuestions(pool, new Set(), 5)[0].id; firstCount[first] = (firstCount[first] || 0) + 1; }
const shares = Object.values(firstCount).map((c) => c / N);
check(shares.length === 5 && shares.every((x) => Math.abs(x - 0.2) < 0.02), `every question is served first about 20% of the time (fair shuffle): ${Object.keys(firstCount).sort().map((k) => (firstCount[k] / N * 100).toFixed(1) + '%').join(' ')}`);
const pickA = pickPracticeQuestions(pool, new Set(), 5);
check(pickA.length === 5 && new Set(pickA.map((q) => q.id)).size === 5, 'a session never contains the same question twice');
check(pickPracticeQuestions([...pool, { id: 'a' }, { id: 'b' }], new Set(), 7).length === 5, 'even a pool with repeated ids yields each question once');
check(pickPracticeQuestions(pool, new Set(), 3).length === 3, 'returns only as many as asked');
const prefer = pickPracticeQuestions(pool, new Set(['a', 'b']), 3).map((q) => q.id).sort().join('');
check(prefer === 'cde', 'prefers questions not answered correctly lately when enough remain');
const fallback = pickPracticeQuestions(pool, new Set(['a', 'b', 'c', 'd']), 3);
check(fallback.length === 3 && new Set(fallback.map((q) => q.id)).size === 3, 'when too few unseen questions remain it uses the whole pool');
check(pickPracticeQuestions([], new Set(), 5).length === 0, 'an empty pool gives an empty session (the page then says so)');
const small = [{ id: 'only' }];
check(pickPracticeQuestions(small, new Set(['only']), 5).length === 1, 'a one-question pool still serves that question');

// --- option order ----------------------------------------------------------------------------------------------------------
const opts = [{ letter: 'A', text: 'one' }, { letter: 'B', text: 'two' }, { letter: 'C', text: 'three' }, { letter: 'D', text: 'four' }];
const sh = shufflePracticeOptions(opts);
check(sh.length === 4 && sh.every((o) => opts.some((p) => p.letter === o.letter && p.text === o.text)) && new Set(sh.map((o) => o.letter)).size === 4, 'shuffling keeps every option, its key and its text together');
check(JSON.stringify(opts.map((o) => o.letter)) === '["A","B","C","D"]', 'the original array is not modified');
const posOfB = [0, 0, 0, 0];
for (let i = 0; i < 40000; i++) posOfB[shufflePracticeOptions(opts).findIndex((o) => o.letter === 'B')]++;
check(posOfB.every((c) => Math.abs(c / 40000 - 0.25) < 0.02), `the correct option no longer sits in a fixed row (key "B" lands in rows 1-4 at ${posOfB.map((c) => (c / 400).toFixed(1) + '%').join(' / ')})`);
check(shufflePracticeOptions([] as { letter: string }[]).length === 0 && shufflePracticeOptions(undefined as any).length === 0, 'missing options never crash');

console.log(`\n${passed} passed, ${failed} failed (adaptive practice quiz rules)`);
process.exit(failed > 0 ? 1 : 0);
