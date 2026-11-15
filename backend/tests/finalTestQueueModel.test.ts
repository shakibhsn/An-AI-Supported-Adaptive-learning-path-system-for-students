/**
 * Final Test grading queue MODEL: a fake-clock simulation of N students x 10 answers submitted at once, using the app's REAL request limiter
 * (RequestRateLimiter, the class behind GEMINI_RPM_LIMIT) and the REAL max-wait rule (waitedTooLong). No network, no database, no provider.
 * It shows how many answers would go to a teacher only because of waiting, under the strict 30-minute rule and under the stall-aware rule.
 * MODELLED, NOT MEASURED: a real Gemini's latency, errors and quota are not represented. Run: npx tsx tests/finalTestQueueModel.test.ts
 */
process.env.DATABASE_URL = 'postgresql://eval:eval@127.0.0.1:1/eval_none';
import { RequestRateLimiter } from '../src/services/aiReliability';
import { waitedTooLong } from '../src/services/finalTestGrading.service';
import { finalTestGradingConfig } from '../src/services/finalTestGradingCore';

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };

export interface ModelResult { students: number; answers: number; aiGraded: number; toReview: number; lastDoneMin: number }
/** outage: [fromMin, toMin) during which the provider answers nothing (every call fails, so no progress). */
export function model(students: number, rpm: number, w: { maxWaitMs: number; stallMs: number; hardMaxWaitMs: number }, outage: [number, number] | null = null, perCallMs = 3000): ModelResult {
  let now = 0; const lim = new RequestRateLimiter(rpm, () => now);
  const queue = Array.from({ length: students * 10 }, () => 0);      // queuedAt = 0 for every answer
  let lastProgress = 0, ai = 0, review = 0, lastDone = 0;
  while (queue.length) {
    // the sweep claimNext does: overdue answers go to review
    for (let i = queue.length - 1; i >= 0; i--) if (waitedTooLong(queue[i], now, w, lastProgress)) { queue.splice(i, 1); review++; }
    if (!queue.length) break;
    const down = outage && now >= outage[0] * 60000 && now < outage[1] * 60000;
    if (!down && lim.tryTake()) { now += perCallMs; queue.shift(); ai++; lastProgress = now; lastDone = now; continue; }
    now += 1000;                                                    // wait for a free request slot (or the outage to end)
    if (now > 48 * 3600000) throw new Error('model did not terminate');
  }
  return { students, answers: students * 10, aiGraded: ai, toReview: review, lastDoneMin: Math.round(lastDone / 6000) / 10 };
}

const cfg = finalTestGradingConfig({} as NodeJS.ProcessEnv);
const strict = { ...cfg, stallMs: 0 }, aware = cfg;
const rows: string[] = [];
for (const n of [5, 10, 20, 34]) {
  const s = model(n, 10, strict), a = model(n, 10, aware);
  rows.push(`| ${n} | ${n * 10} | ${s.toReview} | ${a.toReview} | ${a.lastDoneMin} min |`);
  check(a.toReview === 0 && a.aiGraded === n * 10, `MODEL ${n} students at 10 RPM: the stall-aware rule AI-grades every answer (last after about ${a.lastDoneMin} min)`);
  if (n * 10 <= 300) check(s.toReview === 0, `MODEL ${n} students at 10 RPM: the strict 30-minute rule is also fine (${n * 10} answers fit in 30 minutes)`);
}
const s34 = model(34, 10, strict);
check(s34.toReview > 0 && s34.toReview <= 40, `MODEL 34 students at 10 RPM: the OLD strict rule sends ${s34.toReview} answers to a teacher only because of waiting`, JSON.stringify(s34));
const out = model(34, 10, aware, [20, 40]);
check(out.toReview > 0 && out.aiGraded + out.toReview === 340, `MODEL 34 students, provider down from minute 20 to 40: once the queue has stalled for 5 minutes, overdue answers go to a teacher (${out.toReview}), the rest are AI-graded`, JSON.stringify(out));
const slow2 = model(34, 2, aware);
check(slow2.toReview === 0 && slow2.lastDoneMin < 180, `MODEL 34 students at 2 RPM: a slow but moving queue is still fully AI-graded (last after about ${slow2.lastDoneMin} min, inside the 3-hour limit)`, JSON.stringify(slow2));
const slow = model(34, 1, aware);
check(slow.toReview > 0 && slow.lastDoneMin <= 181 && slow.aiGraded + slow.toReview === 340, `MODEL 34 students at 1 RPM: the 3-hour hard limit still bounds the wait (${slow.toReview} answers to a teacher)`, JSON.stringify(slow));
check(model(34, 20, strict).toReview === 0, 'MODEL 34 students at 20 RPM: even the strict rule is fine (17 minutes)');
console.info('\n| Students | Answers | To a teacher, strict 30 min | To a teacher, stall-aware | Last answer graded (stall-aware) |\n|---|---|---|---|---|\n' + rows.join('\n'));
console.info(`\n${passed} passed, ${failed} failed (Final Test grading queue model, fake clock, no network)`);
process.exitCode = failed ? 1 : 0;
