/**
 * The REAL backend (same app, same sweepers and v2 worker as src/server.ts) for load tests, bound to the isolated minova_test database and a LOCAL mock
 * Groq. It refuses to start if the provider URL is not local. Every second it appends process metrics (CPU %, RSS, heap, event-loop delay) to a file.
 *   npx tsx tests/load/loadServer.ts <port> <mockPort> <metrics.jsonl>
 */
import '../integration/testEnv';
import fs from 'fs';
import { monitorEventLoopDelay } from 'perf_hooks';
const [port, mockPort, metricsFile] = process.argv.slice(2);
process.env.XAI_BASE_URL = `http://127.0.0.1:${mockPort}/v1`; process.env.XAI_API_KEY = 'load-mock-key'; process.env.XAI_MODEL = 'mock-groq';
if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(process.env.XAI_BASE_URL)) throw new Error('REFUSING: provider URL is not the local mock');
process.env.GEMINI_ADVISOR_ENABLED = 'false'; process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9/never';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.FINAL_TEST_SOURCE = 'bank'; process.env.FINAL_TEST_DURATION_MODE = 'complexity';
process.env.TRUST_PROXY = '1'; process.env.LOG_IN_TESTS = 'true';
delete process.env.AI_RATE_PER_USER_PER_MIN; delete process.env.GROQ_BREAKER_FAILURES; delete process.env.GROQ_BREAKER_COOLDOWN_MS;   // production defaults
process.env.GRADING_RPM_BUDGET = process.env.GRADING_RPM_BUDGET || '15'; process.env.GRADING_TPM_BUDGET = process.env.GRADING_TPM_BUDGET || '4000'; process.env.GRADING_WORKER_CONCURRENCY = '2';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { startExamSweeper } = require('../../src/services/exam.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { startV2Worker } = require('../../src/services/v2/runtime');
app.listen(Number(port), '127.0.0.1', () => console.info('load server on ' + port));
startExamSweeper(); startV2Worker();
const h = monitorEventLoopDelay({ resolution: 20 }); h.enable();
let last = process.cpuUsage(), lastT = Date.now();
setInterval(() => {
  const c = process.cpuUsage(last), t = Date.now(); const m = process.memoryUsage();
  fs.appendFileSync(metricsFile, JSON.stringify({ t, cpuPct: Math.round(((c.user + c.system) / 1000 / (t - lastT)) * 1000) / 10, rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576), loopP99ms: Math.round(h.percentile(99) / 1e6), loopMaxMs: Math.round(h.max / 1e6) }) + '\n');
  last = process.cpuUsage(); lastT = t; h.reset();
}, 1000).unref();
