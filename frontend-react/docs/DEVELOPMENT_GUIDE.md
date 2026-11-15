# LearnSight React frontend: development guide

## Run
```
cd frontend-react
npm install
npm run dev          # http://localhost:5173, /api proxied to the backend (VITE_BACKEND_URL, default http://localhost:4000)
npm run typecheck    # strict TypeScript
npm test             # vitest (unit and component tests)
npm run arch         # architecture gate: no cycles, no import reaching inside another feature
npm run build        # typecheck + production build into dist/
```
Browser suites (real Chromium / Chrome / Edge / Firefox / WebKit against the built app and the real backend on the isolated `minova_test` database) live in `backend/tests/v2/react*.minovaTest.ts`; run one with `cd backend && npx tsx tests/v2/reactPhase2Browser.minovaTest.ts` after `npm run build`. Select a browser with `LS_BROWSER=chrome|msedge|firefox|webkit`, touch emulation with `LS_TOUCH=1`. They empty `minova_test`, so run them one at a time, and never while the staging server runs (they refuse to start then). They run with REDUCED MOTION, so count-up numbers and transitions show final values at once; `LS_MOTION=1` (or `openApp(..., { motion: true })`) turns motion on, as the Phase 2 suite does for its animation check.

## Which URL shows what (checked 2026-11-13)
| URL | What it is | Shows React changes? |
|---|---|---|
| `http://localhost:5173` | **React development** (Vite, `npm run dev` in `frontend-react`): serves `src/` directly with hot reload; `/api` is proxied to the backend on 4000 | yes, instantly (no reload needed) |
| `http://localhost:4000` | the backend (`npm run dev` in `backend`). With `SERVE_FRONTEND=true` and `FRONTEND_MODE` unset it serves the **classic** frontend (`frontend/index.html`) | **no**: this is the classic app, by design (production keeps the classic default until the cutover is approved) |
| `http://localhost:4300` | **staging** (`backend/staging`): the React **production build** (`frontend-react/dist`) on the isolated `minova_test` data | after `npm run build` only |
| `http://localhost:3000` | not used any more (nothing listens there) | - |

So: develop on **5173**; review a finished build on staging **4300** (run `npm run build` first, then `npx tsx staging/startStaging.ts`); 4000 stays the classic app.

## Add a page
1. Create `src/features/<feature>/pages/<Name>Page.tsx` (default export).
2. Register it in `src/app/router.tsx`: `const NamePage = page(() => import('@/features/<feature>/pages/NamePage'));` and a `<Route>` wrapped in `student(...)` (or `<Screen><StaffGate>...` for staff). The page gets an Error Boundary and a lazy chunk automatically.
3. If it needs a navigation entry, add it to `NAV` in `components/navigation/StudentNav.tsx` (it appears in the header capsule and in the mobile panel; list the paths that keep it highlighted in `match`).
4. Add a browser check (route renders, has an `h1`, works on refresh) to the matching suite in `backend/tests/v2`, and the screen to `reactStageBVisual` if it is a new screen.

## Add a feature
Create `src/features/<name>/` with only the sub-folders you need (`pages`, `components`, `hooks`, `services`, `utils`) and an `index.ts` listing what other code may use. Never import another feature's internal file: add the name to that feature's `index.ts` instead (`npm run arch` will tell you).

## Reusable components
Put a component in `components/shared` only when two or more features use it; otherwise keep it inside the feature. Build on `components/ui` primitives and the design tokens (brand palette in `tailwind.config.cjs`, dark-mode overrides in `styles/index.css`: a new colour class used in dark mode needs an override there). Use Lucide icons, `PageHeader` for page titles, `StatTile` for numbers, `Skeleton` / `LoadingState` / `EmptyState` / `ErrorState` for states.

## Add an API call
1. Add a function to the owning service: a feature's own endpoint in `src/features/<f>/services/<f>Api.ts`, learner data used by several features in `src/services/api/learnerApi.ts`. Example:
   `getThing: <T = Thing>(id: string, options: Omit<ApiOptions, 'method'> = {}) => apiFetch<T>(\`/things/${encodeURIComponent(id)}\`, { ...options, method: 'GET' }),`
2. Call it from the component through `useApiData(() => thingApi.getThing(id), [id])` or in an event handler with try/catch.
3. Use `apiFetchRaw` (the `...Raw` functions) only when the caller needs the HTTP status and body of an error answer.
4. Never call `fetch` in a component and never put a key or secret in the frontend.

## Tests
- Unit / component tests: next to the code, `*.test.ts(x)`, vitest + jsdom (`npm test`). Use `react-dom/client` directly and mock `fetch`; see `services/studyguard/activityTracker.test.ts` and `features/admin/exam-runner/CourseExamRunner.test.tsx`. Prove a regression test is real by running it against the old code once.
- Browser tests: `backend/tests/v2/react*.minovaTest.ts` (see Run). They check behaviour, accessibility, contrast, layout shift, overflow and uncaught errors; never weaken an assertion to make it pass, document and replace an outdated one.

## Courses and topics
Never hard-code a course or topic: they come from `GET /courses` and `GET /courses/:id/topics`. Institution, department and term text come from `src/config/app.ts`.

## Visual fidelity to Classic (Option C)
The React app reproduces the Classic frontend (`../frontend/index.html`, localhost:4000), which is the visual reference: `deliverables/phase2/optionC/CLASSIC_DESIGN_REFERENCE.md`.
- Design tokens live in `src/styles/index.css` (page background, `.hub-card`, `.btn-primary`, `.btn-secondary`, `.badge-*`, `.ls-wordmark`, `.screen-in`) and `tailwind.config.cjs`. Course accent colours are configuration: `src/config/courseTheme.ts` (a new course needs no code).
- Page headings: `PageHeader` (`card` or `plain`) and `Breadcrumb` in `components/shared/PageHeader.tsx`.
- Compare against Classic with `backend/tests/v2/optionC/captureCompare.ts` (screenshots of both on identical seeded data, pixel difference, side-by-side images). Build first (`npm run build`), stop staging, then `cd backend && npx tsx tests/v2/optionC/captureCompare.ts [screenRegex] [viewportRegex]`.
- Deliberate differences from Classic are listed in the Option C report; keep AA contrast when matching a colour.

## Security and accessibility rules (Day 1)
- **Never render HTML from data.** Text from the API (course, topic, question, option, explanation, material, student and AI text) is always a React text node. `dangerouslySetInnerHTML` and `innerHTML` are not used anywhere; keep it that way. A link or image address that comes from data goes through `safeHttpUrl()` (`lib/safeUrl.ts`): http(s) only, anything else is shown as plain text.
- **Session end.** A 401 clears the session, learner data and StudyGuard, and the login page says "Your session has expired" once. Requests time out after 45 s (90 s for `/ai/`) with a plain message.
- **Dialogs** use `components/ui/dialog.tsx` (focus trapped, Escape, focus returned to the opener, page behind hidden). Do not write a hand-made modal.
- **Phones:** text links and text buttons set in `text-xs` get a 24 px tap height from one rule in `styles/index.css`; use real labels on every form control; one `h1` per screen and no skipped heading level (`CourseCard` takes `headingLevel`).
- Checks: `backend/tests/v2/day1SecurityBrowser`, `day1A11yBrowser`, `reactStageBVisual` (5 viewports x light / dark).

## Adding a course
A course needs **no frontend change**: create it in the backend (course, topics, materials, questions) and it appears on the dashboard, My Courses, Course page, Materials, Gaps, Diagnostic, Practice, Assessments, Progress, Profile, onboarding and Ask AI. Its colour is chosen automatically (`config/courseTheme.ts`; add it to `PREFERRED` only if you want a specific colour). The Materials topic cards follow the student's learning path, otherwise the backend order (by name). `backend/tests/v2/day1CourseAgnosticBrowser` proves this with a made-up course.
