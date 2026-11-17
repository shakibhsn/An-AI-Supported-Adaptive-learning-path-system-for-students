# PM2 runbook (LearnSight backend)

Prepared 2026-11-17. PM2 7.1.2 is installed globally on this PC (`npm install -g pm2`). **Nothing is switched over yet**: the live server on port 4000 is still the `npm run dev` process you started (`tsx watch`). The PM2 setup below was verified on a test port with the test database; the cut-over to the live port is a deliberate step for you to make between lab sessions.

## 1. What runs where (inspected 2026-11-17)

| Port | What it is | Managed by |
|---|---|---|
| **4000** | LearnSight backend: API + the built React app at `/` + Classic at `/classic` (`SERVE_FRONTEND=true`, `FRONTEND_MODE=react` from `backend/.env`) | today: `npm run dev` in a terminal (`tsx watch`). After the cut-over: **PM2** (`learnsight-backend`) |
| **5173** | **At the time of inspection this port was held by a different project's Vite server ("ReadySet")**, not LearnSight. It was not touched. LearnSight's own dev server uses 5173 too, so only one of them can run. | `ecosystem.dev-web.config.cjs` (optional, `--strictPort`: it refuses to start if 5173 is taken) |
| **4300** | Isolated staging (synthetic data, test database, no real AI) | its own launcher `backend/staging/startStaging.ts`. **Not PM2**, on purpose: the launcher forces the test database, blanks every secret and blocks outbound network, and the test suites need to stop staging. |

All three ports are unchanged by this setup.

## 2. Files

- `ecosystem.config.cjs`: the backend app `learnsight-backend` (single process, no file watching, auto-restart with a crash-loop limit, graceful stop, logs).
- `ecosystem.dev-web.config.cjs`: optional LearnSight Vite dev server on 5173.
- `backend/src/lifecycle.ts`: the graceful shutdown PM2 triggers (PM2 on Windows sends the string `shutdown` over IPC instead of a signal; `shutdown_with_message: true` + `kill_timeout: 20000` in the config; the server's own shutdown wait is 15 s).
- Logs: `backend/.runtime/pm2-backend.out.log` and `pm2-backend.err.log` (git-ignored). Secrets are redacted by the application's logger.

No secret is stored in the PM2 files: the server reads `backend/.env` itself, exactly as under `npm run dev`.

## 3. Day-to-day commands (run from the project root)

```bash
pm2 start ecosystem.config.cjs        # start (first time)
pm2 status                            # state, restarts, memory, uptime
pm2 logs learnsight-backend           # live logs (Ctrl+C leaves them; the server keeps running)
pm2 logs learnsight-backend --lines 200 --nostream   # last 200 lines, then exit
pm2 restart learnsight-backend        # graceful restart: running requests finish first
pm2 stop learnsight-backend           # graceful stop (port 4000 is freed)
pm2 delete learnsight-backend         # remove it from PM2 (stops it first)
pm2 monit                             # live CPU / memory / log view
pm2 save                              # remember the current process list
pm2 resurrect                         # start the saved list again (after a reboot)
```

Health check at any time: `curl http://localhost:4000/health`.

## 4. Cut-over from `npm run dev` to PM2 (≈ 1 minute of downtime; do it between sessions)

1. Take a backup if you have not today (`docs/OPERATIONS_RUNBOOK.md` section 3).
2. In the terminal running `npm run dev`, press **Ctrl+C** (it shuts down gracefully).
3. `cd` to the project root and run `pm2 start ecosystem.config.cjs`, then `pm2 save`.
4. Check `curl http://localhost:4000/health`, open `http://localhost:4000`, log in, and look at `pm2 logs learnsight-backend --lines 50 --nostream`.

**Rollback:** `pm2 delete learnsight-backend`, then `cd backend && npm run dev`. Nothing in the database or `.env` changes either way.

Do **not** run `npm run dev` and PM2 on port 4000 at the same time: the second one fails with "the port is already in use" (and exits non-zero, by design).

## 5. After a PC restart (not configured)

PM2 does not start itself at Windows boot, and the extra package that does so (`pm2-windows-startup`) was **not installed**. Two options when you want it:
- Windows **Task Scheduler**: a task "At log on" that runs `pm2 resurrect` (after `pm2 save` has been run with the backend online); or
- run `pm2 start ecosystem.config.cjs` by hand after boot.

## 6. Verified behaviour (evidence, run 2026-11-17 on port 4010 with the test database and an isolated PM2 home)

| Check | Result |
|---|---|
| `pm2 start` brings the server up and `/health` answers | PASS |
| Hard-kill the node process: PM2 restarts it (new PID, restart count 1) | PASS |
| `pm2 restart`: orderly shutdown in the log (`lifecycle.shutdown_begin` / `shutdown_complete`, reason "pm2 shutdown message"), healthy again | PASS |
| `pm2 stop`: graceful, port closed | PASS |
| `pm2 start` after stop; `pm2 logs`; `pm2 delete` frees the port | PASS |
| Live port 4000, 5173 and 4300 untouched during the test | confirmed |

Automated test of the shutdown message itself: `npm run test:lifecycle` (15 checks, includes the PM2 message case).

## 7. Known limits

- One process only (`instances: 1`): the AI request queue and budgets are in memory, so clustering would split them (see the operations runbook).
- No log rotation is configured. For a long pilot install `pm2 install pm2-logrotate` (extra package, not installed) or clear the `.runtime` logs between terms.
- A crash loop stops after 10 restarts; `pm2 status` then shows `errored`. Read `pm2 logs`, fix, then `pm2 restart learnsight-backend`.
