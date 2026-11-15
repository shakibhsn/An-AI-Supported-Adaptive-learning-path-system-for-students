# Local cutover: React as the main frontend on port 4000

Scope: the local app on http://localhost:4000 only. No deployment. Classic (`frontend/index.html`) is never edited or deleted.

## How it works (existing, verified)
`backend/src/app.ts` serves `frontend-react/dist` at `/` only when ALL of: `SERVE_FRONTEND=true`, `FRONTEND_MODE=react`, and `frontend-react/dist/index.html` exists. Client-side routes fall back to the React `index.html`; `/api`, `/health` and `/assets` are never shadowed (a missing asset is a 404). Classic stays at `/classic` (same origin, same login token). The production React build calls the relative `/api`, so no Vite setting is needed.

## Switch ON (React on 4000)
1. `cd frontend-react && npm run build`
2. In `backend/.env` add the line `FRONTEND_MODE=react` (keep `SERVE_FRONTEND=true`).
3. Restart the backend (`cd backend && npm run dev`; or save any file under `backend/src` if `tsx watch` is running).
4. Open http://localhost:4000 (React) and http://localhost:4000/classic (Classic). After every frontend change: `npm run build` in `frontend-react`, then refresh; no restart is needed for new builds.

## Rollback to Classic
Remove (or comment out) the `FRONTEND_MODE=react` line in `backend/.env` and restart the backend: http://localhost:4000 serves Classic again. Nothing else changes.

## Development
`cd frontend-react && npm run dev` serves http://localhost:5173 with hot reload; its `/api` calls are proxied to 4000.

## Evidence
`backend/tests/v2/reactCutoverReal.minovaTest.ts` (39 checks) starts real servers: switch on (React at `/` and every route, assets, `/api` and `/health` not shadowed, `/classic`), switch off (Classic at `/`), missing build (Classic).
Checkpoints before the cutover: `deliverables/phase2/LearnSight_phase2_checkpoint12_*.tar`, `checkpoint13_*.tar`, `checkpoint14_pre-cutover_*.tar` (checksums in `SHA256_checkpoint12/13/14.txt`).
