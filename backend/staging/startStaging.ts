/**
 * Starts the isolated staging backend as its OWN detached process and returns. Serves the React build at "/" (the classic app at "/classic").
 *
 * Isolation, enforced here and re-checked by verifyStaging.ts:
 *  - its own port (STAGING_PORT, default 4300); it never touches the production port;
 *  - DATABASE_URL (and any DIRECT_URL / SHADOW_DATABASE_URL) is forced to minova_test;
 *  - EVERY variable of backend/.env whose name looks like a key / secret / token / password is blanked in the child, the three AI provider keys are
 *    explicitly empty and their base URLs point at a closed local port, so no real Groq / Gemini / Anthropic call is possible;
 *  - the server process is started with staging/stagingNetwork.cjs: it allows Open Library (keyless book search, not AI) and refuses every other outside
 *    host, logging each attempt as "outbound_blocked";
 *  - Gemini's quota and verification files are redirected into staging/run (the real ones are never touched);
 *  - the production .env is only READ; nothing is written to it. FRONTEND_MODE=react exists ONLY in this child's environment.
 *
 * Run: cd backend && npx tsx staging/startStaging.ts
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { BACKEND, PORT, RUN, dbNameOf, ensureRun, jwtSecret, testDb } from './common';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  ensureRun();
  const pidFile = path.join(RUN, 'server.pid');
  if (fs.existsSync(pidFile)) {
    const old = Number(fs.readFileSync(pidFile, 'utf8'));
    let alive = false; try { process.kill(old, 0); alive = true; } catch { /* not running */ }
    if (alive) { console.log(`Staging is already running (pid ${old}). Run staging/stopStaging.ts first.`); return; }
  }
  try { const r = await fetch(`http://127.0.0.1:${PORT}/health`); if (r.status) { console.error(`Port ${PORT} is already in use by something else. Set STAGING_PORT to a free port.`); process.exit(1); } } catch { /* free */ }
  if (PORT === 4000 || String(process.env.PORT || '') === '4000') { console.error('REFUSING: staging must not use the production port 4000.'); process.exit(1); }
  if (!fs.existsSync(path.join(BACKEND, '..', 'frontend-react', 'dist', 'index.html'))) { console.error('The React build is missing: run `npm run build` in frontend-react first.'); process.exit(1); }

  const { url, devEnv } = testDb();
  const env: Record<string, string | undefined> = { ...process.env };
  const blanked: string[] = [];
  for (const k of Object.keys(devEnv)) {
    if (/KEY|SECRET|TOKEN|PASSWORD|PASSPHRASE/i.test(k)) { env[k] = ''; blanked.push(k); }                        // dotenv never overrides a variable that is already defined
    if (/^(DATABASE_URL|DIRECT_URL|SHADOW_DATABASE_URL)$/.test(k)) env[k] = url;
  }
  const gemDaily = path.join(RUN, 'gemini-daily.json'), gemVerify = path.join(RUN, 'gemini-verification.json');
  Object.assign(env, {
    DATABASE_URL: url, JWT_SECRET: jwtSecret(), PORT: String(PORT), NODE_ENV: 'development',
    SERVE_FRONTEND: 'true', FRONTEND_MODE: 'react', COURSE_EXAM_V2_ENABLED: 'true',
    FINAL_TEST_SOURCE: 'legacy', FINAL_TEST_DURATION_MODE: 'fixed', FINAL_TEST_GRADING_PROVIDER: '', ADAPTIVE_PROVIDER: '',
    XAI_API_KEY: '', GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '',
    XAI_BASE_URL: 'http://127.0.0.1:9/v1', GEMINI_BASE_URL: 'http://127.0.0.1:9/v1beta',
    GEMINI_DAILY_FILE: gemDaily, GEMINI_VERIFICATION_FILE: gemVerify,
  });
  delete env.COMPARE_ENABLED;

  const out = fs.openSync(path.join(RUN, 'server.log'), 'w');
  const child = spawn(process.execPath, ['--require', path.join(__dirname, 'stagingNetwork.cjs'), '--require', 'tsx/cjs', path.join('src', 'server.ts')], { cwd: BACKEND, env: env as NodeJS.ProcessEnv, stdio: ['ignore', out, out], detached: true, windowsHide: true });
  child.unref();
  fs.writeFileSync(pidFile, String(child.pid));

  let up = false; for (let i = 0; i < 90 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${PORT}/health`)).status === 200; } catch { /* starting */ } if (!up) await sleep(1000); }
  if (!up) { console.error('Staging did not come up; see backend/staging/run/server.log'); try { process.kill(child.pid!); } catch { /* gone */ } process.exit(1); }

  const report = {
    startedAt: new Date().toISOString(), pid: child.pid, port: PORT, database: dbNameOf(url), nodeEnv: 'development',
    frontendMode: 'react (this staging process only)', classicAt: '/classic', finalTestSource: 'legacy (test questions only)',
    aiKeysEmpty: ['XAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY'], aiBaseUrls: 'closed local port 9', blockedOutboundHosts: true,
    blankedSecretVariables: blanked.length, productionEnvTouched: false,
  };
  fs.writeFileSync(path.join(RUN, 'staging-env.json'), JSON.stringify(report, null, 2));
  const lan = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a!.address);
  console.log(`Staging is UP (pid ${child.pid}) on port ${PORT}, database ${dbNameOf(url)}, React frontend.`);
  console.log(`  This computer : http://localhost:${PORT}/`);
  for (const ip of lan) console.log(`  Same Wi-Fi    : http://${ip}:${PORT}/   (a phone on the same network; Windows may ask to allow Node through the firewall: allow on PRIVATE networks only)`);
  console.log(`  Classic app   : http://localhost:${PORT}/classic`);
  console.log('Next: npx tsx staging/verifyStaging.ts');
}
main().catch((e) => { console.error(e); process.exit(1); });
