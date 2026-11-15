/**
 * Stops the staging backend started by startStaging.ts (only the pid recorded in staging/run/server.pid, never anything else).
 * Run: cd backend && npx tsx staging/stopStaging.ts
 */
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { RUN } from './common';

const pidFile = path.join(RUN, 'server.pid');
if (!fs.existsSync(pidFile)) { console.log('Staging is not running (no pid file).'); process.exit(0); }
const pid = Number(fs.readFileSync(pidFile, 'utf8'));
try {
  if (process.platform === 'win32') execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); else process.kill(pid, 'SIGTERM');
  console.log(`Staging stopped (pid ${pid}).`);
} catch { console.log(`Process ${pid} was not running.`); }
fs.rmSync(pidFile, { force: true });
