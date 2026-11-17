/**
 * PM2 process definition for the LearnSight backend (the pilot server, port 4000 by default).
 *
 *   pm2 start ecosystem.config.cjs      start      (from the project root)
 *   pm2 restart learnsight-backend      graceful restart (finishes running requests first)
 *   pm2 stop learnsight-backend         graceful stop
 *   pm2 logs learnsight-backend         live logs        pm2 status / pm2 monit   state
 *
 * Full runbook (cut-over from `npm run dev`, boot persistence, logs, troubleshooting): docs/PM2_RUNBOOK.md
 *
 * What this file does NOT contain: any secret. The server reads backend/.env itself (database, JWT secret, AI keys, FRONTEND_MODE, ports), exactly as it does under `npm run dev`.
 * The port is whatever .env / PORT says (4000), so nothing about the ports changes. Staging (4300) is NOT managed here: it has its own safety-checked launcher
 * (backend/staging/startStaging.ts forces the test database, blanks every secret and blocks outbound network) and the test suites need to stop it.
 * The LearnSight Vite dev server (5173) is in ecosystem.dev-web.config.cjs, because that port is often used by another project.
 */
const path = require('path');
const BACKEND = path.join(__dirname, 'backend');
const LOGS = path.join(BACKEND, '.runtime');   // git-ignored

module.exports = {
  apps: [
    {
      name: 'learnsight-backend',
      cwd: BACKEND,
      // the same entry point `npm run dev` / `npm start` use, run through tsx (no build step needed); `watch` is OFF on purpose (a file change must not restart a live pilot)
      script: path.join(BACKEND, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      args: 'src/server.ts',
      interpreter: 'node',
      exec_mode: 'fork',
      instances: 1,                      // ONE process: the AI queue / budgets live in memory (see docs/OPERATIONS_RUNBOOK.md)
      watch: false,
      autorestart: true,
      max_restarts: 10,                  // a crash loop stops after 10 restarts instead of hammering the database
      min_uptime: '20s',                 // a run shorter than this counts as a failed start
      restart_delay: 3000,
      max_memory_restart: '900M',        // typical use is ~200 MB; this only catches a leak
      // graceful stop: PM2 sends the string 'shutdown' over IPC (Windows has no POSIX signals); src/lifecycle.ts finishes running requests, stops the workers, closes the database.
      // kill_timeout must be longer than SHUTDOWN_TIMEOUT_MS (15 s by default).
      shutdown_with_message: true,
      kill_timeout: 20000,
      time: true,                        // timestamp every log line
      merge_logs: true,
      out_file: path.join(LOGS, 'pm2-backend.out.log'),
      error_file: path.join(LOGS, 'pm2-backend.err.log'),
      env: {},                           // intentionally empty: configuration comes from backend/.env
    },
  ],
};
