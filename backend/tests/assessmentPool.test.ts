/**
 * Decision "question pools": an extended topic may hold MORE than 30 questions (more than 10 per
 * difficulty) while every assessment attempt stays at 10 questions, with the 6/2/2 type mix, no
 * duplicates, recently-seen questions avoided where possible, and fair randomisation.
 * Pure logic - no database, no network. Math.random is replaced by a seeded generator so the
 * statistical checks are deterministic.
 */

import { ASSESSMENT_CONFIG, selectAssessmentQuestions, AssessType } from '../src/services/assessment.service';

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}

// mulberry32: small seeded PRNG
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const realRandom = Math.random;

function makePool(mcq: number, sa: number, ps: number, prefix = 'q') {
  const pool: { id: string; questionType: AssessType }[] = [];
  for (let i = 0; i < mcq; i++) pool.push({ id: `${prefix}-mcq-${i}`, questionType: 'MCQ' });
  for (let i = 0; i < sa; i++) pool.push({ id: `${prefix}-sa-${i}`, questionType: 'SHORT_ANSWER' });
  for (let i = 0; i < ps; i++) pool.push({ id: `${prefix}-ps-${i}`, questionType: 'PROBLEM_SOLVING' });
  return pool;
}
const mix = (qs: { questionType: AssessType }[]) => ({
  MCQ: qs.filter((q) => q.questionType === 'MCQ').length,
  SHORT_ANSWER: qs.filter((q) => q.questionType === 'SHORT_ANSWER').length,
  PROBLEM_SOLVING: qs.filter((q) => q.questionType === 'PROBLEM_SOLVING').length,
});

try {
  Math.random = seeded(12345);
  check(ASSESSMENT_CONFIG.QUESTIONS_PER_ASSESSMENT === 10 && ASSESSMENT_CONFIG.TYPE_MIX.MCQ === 6 && ASSESSMENT_CONFIG.TYPE_MIX.SHORT_ANSWER === 2 && ASSESSMENT_CONFIG.TYPE_MIX.PROBLEM_SOLVING === 2, 'an attempt is configured as 10 questions: 6 MCQ + 2 short + 2 problem-solving');

  // Pool sizes per difficulty: today's 10, a modestly extended 14, and a heavily extended 40.
  for (const [label, pool] of [['10 (today)', makePool(6, 2, 2)], ['14 (extended)', makePool(9, 3, 2)], ['25', makePool(15, 5, 5)], ['40', makePool(24, 8, 8)]] as const) {
    let ok = true; let reason = '';
    for (let i = 0; i < 300; i++) {
      const sel = selectAssessmentQuestions(pool, new Set());
      const ids = new Set(sel.map((q) => q.id));
      const m = mix(sel);
      if (sel.length !== 10) { ok = false; reason = `length ${sel.length}`; break; }
      if (ids.size !== 10) { ok = false; reason = 'duplicate within an attempt'; break; }
      if (m.MCQ !== 6 || m.SHORT_ANSWER !== 2 || m.PROBLEM_SOLVING !== 2) { ok = false; reason = JSON.stringify(m); break; }
    }
    check(ok, `pool of ${label}: every attempt is exactly 10 unique questions with the 6/2/2 mix (300 draws)`, reason);
  }

  // Randomisation quality on a pool that is larger than one attempt.
  const pool14 = makePool(9, 3, 2);
  const seen = new Map<string, number>();
  const N = 2000;
  for (let i = 0; i < N; i++) for (const q of selectAssessmentQuestions(pool14, new Set())) seen.set(q.id, (seen.get(q.id) ?? 0) + 1);
  check(pool14.every((q) => seen.has(q.id)), 'every question in an extended pool is eventually served (nothing is starved)');
  const expectedFor = (type: string) => { const n = pool14.filter((q) => q.id.includes(type)).length; const take = type === 'mcq' ? 6 : 2; return (take / n) * N; };
  const skew = pool14.every((q) => { const type = q.id.split('-')[1]; const e = expectedFor(type); const got = seen.get(q.id) ?? 0; return got > e * 0.85 && got < e * 1.15; });
  check(skew, 'selection frequency is uniform within each type (within +/-15% of expected over 2,000 attempts)');

  // Recently-seen questions are avoided when enough fresh ones remain, and never cause a short attempt otherwise.
  const pool25 = makePool(15, 5, 5);
  const recent = new Set(pool25.slice(0, 6).map((q) => q.id).concat(pool25.filter((q) => q.id.includes('sa')).slice(0, 2).map((q) => q.id)));
  let avoided = true;
  for (let i = 0; i < 200; i++) { const sel = selectAssessmentQuestions(pool25, recent); if (sel.length !== 10 || sel.some((q) => recent.has(q.id))) { avoided = false; break; } }
  check(avoided, 'with a larger pool, recently seen questions are not repeated while fresh ones can fill the attempt');
  const allRecent = new Set(pool25.map((q) => q.id));
  const forced = selectAssessmentQuestions(pool25, allRecent);
  check(forced.length === 10 && new Set(forced.map((q) => q.id)).size === 10, 'if everything was recently seen, the attempt still has 10 unique questions (falls back to the full pool)');

  // Thin banks never crash; a topic missing a type is filled from the others without duplicates.
  const thin = selectAssessmentQuestions(makePool(5, 0, 0), new Set());
  check(thin.length === 5 && new Set(thin.map((q) => q.id)).size === 5, 'a pool smaller than 10 returns what exists, without duplicates or errors');
  const noSa = selectAssessmentQuestions(makePool(12, 0, 3), new Set());
  check(noSa.length === 10 && new Set(noSa.map((q) => q.id)).size === 10, 'a pool with no short-answer questions still fills 10 unique slots');
} finally {
  Math.random = realRandom;
}

console.log(`\n${passed} passed, ${failed} failed (assessment pools)`);
if (failed > 0) process.exit(1);
