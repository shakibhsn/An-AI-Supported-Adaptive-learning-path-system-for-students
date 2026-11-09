/**
 * Deterministic simulation of the asynchronous grading queue design (GRADING_BUDGETS_AND_GROQ_LIMITS.md). Virtual clock, no network, no API key,
 * no database. It models: token buckets (RPM/TPM), worker concurrency, retry with exponential backoff + retry-after, circuit breaker, header
 * autotune, NEEDS_REVIEW fallback with provisional marks, and idempotent completion. All numbers are CONFIG, none are Groq facts.
 * Run from backend/:  node scripts/simulateGradingQueue.cjs   (writes docs/topic-exam/GRADING_QUEUE_SIMULATION.md)
 */
const fs = require('fs'), path = require('path');
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function simulate(cfg) {
  const rand = rng(cfg.seed || 1), jobs = [], log = [];
  let now = 0;                                   // seconds
  for (let s = 0; s < cfg.submissions; s++) for (let i = 0; i < cfg.jobsPerSubmission; i++) jobs.push({ id: s + ':' + i, sub: s, status: 'QUEUED', attempts: 0, next: s * (cfg.submitSpreadSec || 0), done: false, finishedAt: null, reason: null });
  // configured budgets (what the worker believes) vs hidden real provider limits (what the provider enforces)
  let rpmBudget = cfg.rpmBudget, tpmBudget = cfg.tpmBudget;
  const real = { rpm: cfg.realRpm, tpm: cfg.realTpm, conc: cfg.realConc };
  const sent = [];                                // {t, tokens} sent within the last 60 s (what the provider counts)
  const running = [];                             // {end, job, outcome}
  let breakerUntil = 0, consecutiveFail = 0, c429 = 0, calls = 0, tokensUsed = 0, breakerTrips = 0, maxInFlight = 0;
  const pending = () => jobs.filter((j) => j.status === 'QUEUED' || j.status === 'RUNNING').length;
  const windowSum = (t, k) => sent.filter((x) => x.t > t - 60).reduce((a, x) => a + (k === 'n' ? 1 : x.tokens), 0);
  const step = 0.5, limit = cfg.maxSeconds || 100000;
  while (pending() > 0 && now < limit) {
    // finish calls
    for (let i = running.length - 1; i >= 0; i--) if (running[i].end <= now) {
      const r = running.splice(i, 1)[0], j = r.job;
      if (r.outcome === 'OK') { j.status = 'DONE'; j.done = true; j.finishedAt = now; consecutiveFail = 0; }
      else {
        consecutiveFail++; if (r.outcome === '429') c429++;
        if (consecutiveFail >= cfg.breakerFailures) { breakerUntil = now + cfg.breakerCooldownSec; breakerTrips++; consecutiveFail = 0; }
        if (j.attempts >= cfg.maxAttempts) { j.status = 'NEEDS_REVIEW'; j.reason = 'MAX_RETRIES'; j.finishedAt = now; }
        else { const back = Math.min(cfg.backoffMaxSec, cfg.backoffBaseSec * 2 ** (j.attempts - 1)) * (0.75 + rand() * 0.5); j.status = 'QUEUED'; j.next = now + Math.max(back, r.outcome === '429' ? cfg.retryAfterSec : 0); }
        if (r.outcome === '429' && cfg.autotune) { rpmBudget = Math.max(1, Math.floor(rpmBudget * 0.8)); tpmBudget = Math.max(cfg.estTokens, Math.floor(tpmBudget * 0.8)); }   // header-driven reduction
      }
    }
    // start calls
    const conc = Math.min(cfg.concurrency, real.conc ? Math.max(1, cfg.sharedGate - 2) : cfg.concurrency);
    if (now >= breakerUntil) {
      const due = jobs.filter((j) => j.status === 'QUEUED' && j.next <= now).sort((a, b) => a.next - b.next);
      for (const j of due) {
        if (running.length >= conc) break;
        // worker-side budget check (what the worker believes)
        if (windowSum(now, 'n') + 1 > rpmBudget || windowSum(now, 't') + cfg.estTokens > tpmBudget) break;
        j.status = 'RUNNING'; j.attempts++; calls++;
        sent.push({ t: now, tokens: cfg.estTokens }); tokensUsed += cfg.estTokens;
        // provider-side truth
        const over = windowSum(now, 'n') > real.rpm || windowSum(now, 't') > real.tpm || running.length + 1 > real.conc;
        const fail5xx = rand() < (cfg.errorRate || 0);
        running.push({ end: now + (cfg.callSec || 4), job: j, outcome: over ? '429' : fail5xx ? '5xx' : 'OK' });
        maxInFlight = Math.max(maxInFlight, running.length);
      }
    }
    now += step;
  }
  const bySub = {}; jobs.forEach((j) => { (bySub[j.sub] = bySub[j.sub] || []).push(j); });
  const subDone = Object.values(bySub).map((a) => Math.max(...a.map((j) => j.finishedAt == null ? Infinity : j.finishedAt)));
  const doneJobs = jobs.filter((j) => j.status === 'DONE').length, review = jobs.filter((j) => j.status === 'NEEDS_REVIEW').length;
  const lost = jobs.filter((j) => j.status === 'QUEUED' || j.status === 'RUNNING').length;
  const dup = jobs.filter((j) => j.done && j.attempts === 0).length;
  return { jobs: jobs.length, doneJobs, review, lost, calls, c429, breakerTrips, maxInFlight, elapsedMin: +(now / 60).toFixed(1), perSubmissionMin: +(Math.max(...subDone) / 60 / cfg.submissions).toFixed(2), allSubmissionsMin: +(Math.max(...subDone) / 60).toFixed(1), tokensUsed, rpmBudgetEnd: rpmBudget, tpmBudgetEnd: tpmBudget, dup };
}

const base = { seed: 7, submissions: 5, jobsPerSubmission: 40, estTokens: 1100, concurrency: 2, sharedGate: 6, maxAttempts: 5, backoffBaseSec: 2, backoffMaxSec: 120, retryAfterSec: 10, breakerFailures: 5, breakerCooldownSec: 60, callSec: 4, errorRate: 0, autotune: true, submitSpreadSec: 0 };
const scenarios = [
  ['A. conservative defaults, limits comfortably above budget', { ...base, rpmBudget: 15, tpmBudget: 6000, realRpm: 30, realTpm: 60000, realConc: 4 }],
  ['B. budgets set to real limits (30 RPM / 60k TPM)', { ...base, rpmBudget: 30, tpmBudget: 60000, realRpm: 30, realTpm: 60000, realConc: 4, concurrency: 3 }],
  ['C. WRONG budgets: believed 60 RPM / 60k TPM but provider really allows 12 RPM / 14k TPM (autotune on)', { ...base, rpmBudget: 60, tpmBudget: 60000, realRpm: 12, realTpm: 14000, realConc: 4, concurrency: 3 }],
  ['D. same wrong budgets, autotune OFF', { ...base, rpmBudget: 60, tpmBudget: 60000, realRpm: 12, realTpm: 14000, realConc: 4, concurrency: 3, autotune: false, maxSeconds: 4 * 3600 }],
  ['E. provider flaky (30% 5xx) with comfortable limits', { ...base, rpmBudget: 30, tpmBudget: 60000, realRpm: 60, realTpm: 120000, realConc: 4, concurrency: 3, errorRate: 0.3 }],
  ['F. provider down (100% 5xx): fallback to review queue, nothing lost', { ...base, submissions: 2, rpmBudget: 30, tpmBudget: 60000, realRpm: 60, realTpm: 120000, realConc: 4, concurrency: 3, errorRate: 1, maxSeconds: 4 * 3600 }],
  ['G. 20 simultaneous submissions, defaults vs limits above budget', { ...base, submissions: 20, rpmBudget: 15, tpmBudget: 6000, realRpm: 30, realTpm: 60000, realConc: 4 }],
];
let md = '# Grading queue simulation (design check; virtual clock; no network, key or database)\nGenerated by `scripts/simulateGradingQueue.cjs`. **All limits below are test inputs, not Groq facts.** Each submission = 40 written answers = 40 jobs of about ' + base.estTokens + ' tokens.\n\n| Scenario | Jobs | Graded | To review | Lost/stuck | Calls | 429s | Breaker trips | Max in flight | Budgets at end (RPM/TPM) | Minutes for all submissions |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
let fails = 0; const out = [];
for (const [name, cfg] of scenarios) {
  const r = simulate(cfg); out.push([name, r]);
  md += `| ${name} | ${r.jobs} | ${r.doneJobs} | ${r.review} | ${r.lost} | ${r.calls} | ${r.c429} | ${r.breakerTrips} | ${r.maxInFlight} | ${r.rpmBudgetEnd}/${r.tpmBudgetEnd} | ${r.allSubmissionsMin} |\n`;
}
const R = Object.fromEntries(out.map(([n, r]) => [n[0], r]));
const check = (c, msg) => { console.log((c ? 'PASS: ' : 'FAIL: ') + msg); if (!c) fails++; };
check(R.A.lost === 0 && R.A.doneJobs === R.A.jobs && R.A.c429 === 0, 'A: all 200 jobs graded, no 429 with conservative defaults');
check(R.B.lost === 0 && R.B.c429 === 0 && R.B.allSubmissionsMin < R.A.allSubmissionsMin, 'B: budgets at the real limits finish faster than the defaults without a 429');
check(R.C.lost === 0 && R.C.doneJobs + R.C.review === R.C.jobs, 'C: with wrong (too high) budgets and autotune every job still ends DONE or NEEDS_REVIEW, none lost');
check(R.C.c429 > 0 && R.C.rpmBudgetEnd < 60, 'C: 429s were observed and the autotune lowered the budget');
check(R.D.c429 >= R.C.c429, 'D: without autotune the queue suffers at least as many 429s as with it');
check(R.E.lost === 0 && R.E.doneJobs + R.E.review === R.E.jobs, 'E: with a flaky provider nothing is lost (DONE or NEEDS_REVIEW)');
check(R.F.lost === 0 && R.F.review === R.F.jobs && R.F.doneJobs === 0, 'F: provider down: every job lands in NEEDS_REVIEW (provisional marks + human queue), none lost');
check(R.F.breakerTrips > 0, 'F: the circuit breaker paused the queue');
check(R.A.maxInFlight <= 2 && R.B.maxInFlight <= 3 && Object.values(R).every((r) => r.maxInFlight <= 3), 'the worker never exceeded its configured concurrency (<= sharedGate - 2 slots)');
check(R.G.lost === 0 && R.G.doneJobs === R.G.jobs, 'G: 20 simultaneous submissions (800 jobs) eventually all graded');
const capA = Math.min(base.estTokens ? 15 / 40 : 0, 6000 / (40 * 1100)); md += '\n## Reading the table\n- Formula check (scenario A budgets 15 RPM / 6,000 TPM): submissions/minute = min(15/40, 6000/44000) = ' + capA.toFixed(3) + ' => about ' + (1 / capA).toFixed(1) + ' minutes per submission; the simulation measured ' + R.A.perSubmissionMin + ' min per submission (5 queued together).\n- B shows that raising budgets to the real limits (once known) is the only lever that speeds grading; C/D show why budgets must not exceed real limits and why header-driven autotune matters; F shows the no-loss fallback.\n- Values you will need to update when you read Groq Console: `GRADING_RPM_BUDGET`, `GRADING_TPM_BUDGET`, optional `GRADING_DAILY_*`, `GRADING_WORKER_CONCURRENCY` (never above `GROQ_MAX_CONCURRENT - 2`). Set budgets to about 50-70% of the real RPM/TPM.\n- Limits of this simulation: constant ' + base.callSec + ' s per call, a fixed token estimate, and a simplified provider that returns 429 when a rolling 60 s window is exceeded. It validates queue behaviour, not Groq accuracy.\n\n' + out.map(([n, r]) => '- ' + n + ': ' + JSON.stringify(r)).join('\n') + '\n';
fs.writeFileSync(path.join(__dirname, '..', '..', 'docs', 'topic-exam', 'GRADING_QUEUE_SIMULATION.md'), md);
console.log(fails ? fails + ' FAILED' : 'ALL SIMULATION CHECKS PASSED'); process.exit(fails ? 1 : 0);
