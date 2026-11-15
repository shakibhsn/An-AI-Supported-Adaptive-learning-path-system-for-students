# LearnSight: UI update, setup and rollback

**LearnSight: An AI Adaptive Learning Path System for Students.** United International University, Department of Computer Science & Engineering.

Date: 2026-11-11. Owner decision for this iteration: **restyle the existing app**. The React + Vite + shadcn/ui conversion was deliberately deferred: the frontend is one 11,996-line page (17 screens, 316 functions), and 22 browser suites verify it. A full rewrite could not have been completed and verified with feature parity in one iteration.

## 1. What changed (frontend only; no backend, API, database or AI-provider change)

| Area | Change |
|---|---|
| Branding | Browser title and description; header ("LearnSight" + "AI ADAPTIVE LEARNING", university line kept); login page (LearnSight, its AI description, the existing "Student Portal Login", and the university identity); onboarding "Welcome to LearnSight"; assistant names ("LearnSight AI Assistant", "LearnSight AI:"). Technical identifiers, database names, routes and environment variables are unchanged. |
| Palette | `frontend/tailwind.config.js` is the single theme. `brand-300` = Golden Yellow `#FFC100`, `brand-400` = Amber `#FF9A00`, `brand-500` = Primary Orange `#FF7400`, plus `ls-gold`, `ls-amber`, `ls-orange`, `ls-deep` `#FF4D00` and `ls-red` `#FF0000`. **Accessibility rule:** white text on `#FF7400` is only 2.7:1, so primary orange buttons carry dark text (`text-ink`). Brand-coloured text and white-on-orange use the deeper shades `brand-600` to `brand-900` (white on `brand-600` is 4.9:1). The page's own purple hex values were mapped to the same scale. Status colours (emerald, amber, red) and the Developer-console violet are unchanged. |
| Dashboard | The greeting and the student profile are one introduction card (`#dashIntro`). It keeps the dynamic greeting, semester, journey text, View Full Progress, View Full Profile, name, Student ID and email (all still filled from the API), and adds the LearnSight line and a UIU / CSE identity strip. |
| Floating AI Assistant | The **existing** assistant panel (same element ids, chat code and backend endpoint; not a second assistant) moved out of the materials grid into a floating panel `#aiAssistantPanel`. It is opened by the bottom-right button `#aiAssistantFab` or the "Ask AI" chip, and closed by its close button, Escape or the button. It is closed by default and never resizes the page. It is shown only on learning screens (dashboard, course, results, gaps, study plan, materials, progress, profile, My Courses), and never on login, the diagnostic, practice, assessments, the Final Test, onboarding or the Developer console. The learning materials now use the full width. |
| Current Topic selector | Above the materials (`#currentTopicBar`): current course, current topic, a search box and a list of **that course's real topics** (from the materials data). Choosing a topic highlights and scrolls to its materials, sets the assistant's topic context, and records `?course=&topic=` in the address, so refresh and direct links keep it. It only moves within the materials page; it never opens an assessment or bypasses a lock. |

Content: no description, instruction or label was deleted. The university line "Student · United International University · CSE Department" became "Student" next to the name, plus the UIU / CSE strip in the same card (same information, reorganised).

## 2. Tests (run 2026-11-11, mocks and `minova_test` only, no real AI call)

- New `backend/tests/v2/learnsightUiBrowser.minovaTest.ts` (real Chromium, desktop 1280, tablet 820, mobile 390): branding, merged dashboard with real data and working buttons, assistant open / close / Escape / focus / fits the screen / does not move content / hidden on login and assessments, topic selector (real topics only, search, selection, address, refresh). Optional screenshots: set `LS_SHOTS=<folder>`.
- `tests/v2/tailwindOfflineBrowser.minovaTest.ts`: the expected `bg-brand-600` value was updated to the new token `rgb(196, 74, 0)`. The test checks that the theme token resolves; it was not weakened.
- Full regression: see the final report of this iteration.

## 3. Install and run

Prerequisites: Node.js 20+ (tested on 24), npm, PostgreSQL 14+.

```bash
# backend
cd backend
cp .env.example .env        # fill in DATABASE_URL, JWT_SECRET and the AI keys yourself; never commit .env
npm install                 # also runs prisma generate
npx prisma migrate deploy   # applies the committed migrations to YOUR database
npm run prisma:seed         # optional: seed courses / topics / materials for a fresh database
npm run dev                 # http://localhost:4000 (API under /api, health at /health and /health/db)

# frontend (single page, Tailwind compiled into index.html)
cd ../frontend
npm install
npm run build:css           # only after changing classes or tailwind.config.js (npm run check:css verifies)
```

To open the app, either set `SERVE_FRONTEND=true` in `backend/.env` (the backend then serves the page at http://localhost:4000/), or serve `frontend/` with any static server (for example `npx serve frontend -l 3000`). On localhost the page calls `http://localhost:4000/api`.

Production build of the backend: `npm run build`, then `npm start`.

External services: Groq (tutor, adaptive features, Easy / Medium / Hard grading). Gemini (Final Test written-answer grading only) is off by default (`FINAL_TEST_GRADING_PROVIDER` unset), is Free Tier only, and needs an approved `verifyGemini` run before use. Keys stay on the server and are never in the page.

Tests: `cd backend && npm run typecheck && npm test`. The browser and database suites need `backend/.env.test` pointing at a separate `minova_test` database (`npx tsx scripts/setupTestDb.ts`).

## 4. Rollback (frontend)

A verified byte-for-byte backup of the previous frontend is at `backups/frontend-legacy-2026-11-11/`. It contains `SHA256SUMS.txt`, `GIT_BASELINE.txt` (baseline commit `99c0341`, branch `feature/uiu-syllabus-alignment`) and `RESTORE.md`. To restore:

```bash
mv frontend frontend.learnsight
cp -r backups/frontend-legacy-2026-11-11/frontend frontend
(cd frontend && sha256sum -c ../backups/frontend-legacy-2026-11-11/SHA256SUMS.txt)   # every file must say OK
cd frontend && npm install
```

No database, backend or environment change is part of a frontend rollback. The one backend test edited for the new colour (`tailwindOfflineBrowser`) would need its expected value set back to `rgb(95, 49, 232)`. Keep the backup until the owner retires the old frontend.

## 5. Not done in this iteration (and why)

- React, Vite, TypeScript, shadcn/ui, React Bits: deferred by owner decision (section 1). The existing Tailwind build is kept.
- Flaticon: not added. The app uses inline SVG icons with no licence attribution needed, and no Flaticon asset or licence was provided.
- The second UI reference image is the colour palette; only one interface screenshot (dashboard header and profile) was provided, and it is the one redesigned here.
