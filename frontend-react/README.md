# LearnSight React frontend (Phase 2)

**LearnSight — An AI Adaptive Learning Path System for Students.** United International University, Department of Computer Science & Engineering.

This is the migration of the approved Phase 1 frontend (`../frontend/index.html`) to **React + Vite + TypeScript + Tailwind CSS + shadcn/ui**. Phase 1 stays the default application and the fallback; nothing here replaces it. The backend, API, database, authentication and AI providers are unchanged (the React app calls the existing endpoints, and keys never reach the browser).

## Status: checkpoint 5 (Batches 1 to 5 done; see `MIGRATION_STATUS.md` for the exact continuation list)

| Migrated and browser-tested | Still in the classic app (linked from the new one) |
|---|---|
| Login / sign up / logout / session restore / role gate, dark mode | Developer console, question bank, Teacher Review, testing access, Developer exam tools (Batch 6) |
| Shell: header, navigation, Back, Ask AI chip, responsive menu | Coding questions in the Final Test (development / test builds only) |
| Dashboard (introduction, courses, summary, Current Learning Target, Recent Activity) | |
| Learning Materials: Current Topic selector, embedded player + StudyGuard, books, `?material=` links | |
| Floating AI Assistant (same `/ai/chat` contract) | |
| My Courses, Course (with Adaptive Learning), Progress, Profile | |
| First-time setup, diagnostic, results, learning gaps, AI study plan (Batch 3) | |
| Adaptive practice, follow-up verification quiz, before / after (Batch 4) | |
| Assessments hub, Easy / Medium / Hard with review, Topic Final Test (timer, autosave, tab rule, results, review), testing sessions (Batch 5) | |

## Install and run

Prerequisites: Node.js 20+, the existing backend running (see `../docs/LEARNSIGHT_UI_AND_SETUP.md`).

```bash
cd frontend-react
npm install
npm run dev          # http://localhost:5173 ; /api is proxied to the backend on http://localhost:4000
npm run typecheck
npm test             # unit tests (vitest)
npm run build        # production build into dist/
npm run preview      # serve dist/ on http://localhost:5173 (also proxies /api)
```

Settings (all optional, see `.env.example`): `VITE_BACKEND_URL` (proxy target), `VITE_API_BASE` (default `/api`), `VITE_LEGACY_URL` (where the classic app runs; the backend serves it at `/` when `SERVE_FRONTEND=true`).

The browser verification suites live in the backend test folder because they use the real backend and the isolated `minova_test` database: build first, then `cd ../backend` and run `npx tsx tests/v2/reactPhase2Browser.minovaTest.ts`, then `reactBatch1Browser`, `reactBatch2Browser`, `reactBatch3Browser`, `reactBatch4Browser`, `reactBatch5aBrowser`, `reactBatch5bBrowser` and `reactBatch5cBrowser` (each `.minovaTest.ts`).

## Structure

```
src/
  app/            router and route guards
  components/     ui/ (shadcn-style Button, Card, Input, Badge, Dialog, states) and layout/ (AppShell)
  contexts/       AuthContext, CoursesContext
  components/shared/ CourseCard, CourseTabs, MasteryMapGrid, InsightsAndImprovement, StatusBadge, Quiz (question chips + answer list)
  features/       auth, dashboard, courses (My Courses, Course, Adaptive card), materials (+ player, books, Current Topic), progress, profile, assistant,
                  onboarding, diagnostic, learning-gaps, study-plan, learning (session state), practice (practice, follow-up, before / after),
                  assessments (hub, levels, quiz, review), final-test (card, exam runner, result, review), testing (testing sessions)
  hooks/          useApiData
  lib/            api client, StudyGuard ActivityTracker, display helpers
  styles/         Tailwind entry
  types/          backend response types
```

## Decisions

- **Tailwind 3.4.17**, the same version and the same theme tokens as Phase 1 (`tailwind.config.cjs`), so both frontends look identical. Palette: #FFC100, #FF9A00, #FF7400, #FF4D00, #FF0000. Primary orange fills carry dark text (white on #FF7400 is 2.7:1); text in brand colour uses the deeper shades 600–900.
- **shadcn/ui**: components are copied into `src/components/ui` (the shadcn model) on top of Radix Slot, class-variance-authority, clsx and tailwind-merge. More components (dialog, select, tabs) will be added when a migrated screen needs them.
- **React Bits**: not used. No migrated screen needed an animated effect, and adding one only for decoration would not improve usability. It can be added screen by screen.
- **Icons**: `lucide-react` (MIT) and no Flaticon asset yet; no Flaticon files or licence were supplied. If Flaticon icons are added later, keep their attribution.
- **Routing**: react-router v6. **Data**: a small `useApiData` hook; no extra state library.
- Every classic screen is migrated; no screen links back to the classic app (the classic page stays reachable at `/classic` when the React build is served).
