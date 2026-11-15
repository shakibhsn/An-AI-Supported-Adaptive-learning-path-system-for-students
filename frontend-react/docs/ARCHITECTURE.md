# LearnSight React frontend: architecture

Describes the code as it is (2026-11-13, after the modular refactor). The audit that led to it: `ARCHITECTURE_AUDIT.md`. Rules are enforced by `npm run arch`.

## Folder structure
```
src/
  main.tsx                 entry: installs StudyGuard (tab visibility / unload), renders <App/>
  app/                     composition only
    App.tsx                BrowserRouter + last-resort ErrorBoundary + providers + routes
    router.tsx             THE route table: every URL, its guard, its page (lazy-loaded) and a per-page ErrorBoundary
    guards.tsx             RequireAuth, RoleGate (students), StaffGate (Developer / Admin)
    providers.tsx          ThemeProvider > ToastProvider > AuthProvider
    layouts/AppShell.tsx   signed-in layout (the Classic header): gradient hairline, brand block, navigation capsule, Ask AI chip, theme, Back, profile widget, Logout, mobile menu panel, floating assistant; provides courses, learning session, assistant
    theme/ThemeContext.tsx light / dark (same storage key as the classic app)
    NotFoundPage.tsx
  config/app.ts            brand, institution, current term (VITE_* overridable). No course is configured here.
  config/courseTheme.ts    course accent colours as data: today's courses keep their Classic colours, any other course gets a stable colour from the same palette
  services/                cross-cutting, no UI
    api/client.ts          THE HTTP client: token, headers, 401 -> sign-out event, interrupted responses, ApiError
    api/learnerApi.ts      learner data read by several features (courses, topics, gaps, progress, profile, learning path)
    auth/signInFlag.ts     "just signed in" flag (login page -> dashboard)
    studyguard/            ActivityTracker: study-time spans, heartbeat, keepalive end / unload flush
  hooks/useApiData.ts      the one data-loading hook (loading / error / reload, ignores stale responses)
  components/
    ui/                    shadcn/ui components: button, card, badge, input, skeleton, state, and on real Radix primitives dialog (Radix Dialog),
                           sheet (Radix Dialog side panel: the mobile menu), tabs (Radix Tabs: every course tab bar), tooltip (Radix Tooltip)
    shared/                genuinely shared UI: CourseCard, CourseTabs, Quiz, QuestionStem, StatTile, ProgressRing, PageHeader, Logo,
                           MasteryMapGrid, InsightsAndImprovement, StatusBadge, SectionCard (+ AsyncSection), BrandSpotlightCard
    navigation/StudentNav  the ten Classic navigation entries (header capsule and mobile panel, `NAV` + `activeNavId`), the header profile widget
    feedback/              ErrorBoundary, ToastContext, RouteAnnouncer (screen-reader announcement of a screen change + document title)
    reactbits/             React Bits components, unmodified, with their licence: SpotlightCard (course cards, stat tiles), CountUp (summary
                           numbers, lazy chunk), GradientText (large brand headings); wrapped by shared/BrandSpotlightCard, AnimatedNumber, BrandGradientText
  features/<feature>/      one folder per product area (see FEATURE_MAP.md)
    index.ts               the feature's PUBLIC API (the only file other code may import)
    pages/ components/ hooks/ services/ utils/   only the sub-folders a feature actually needs
  lib/                     pure helpers (cn, formatting, safeUrl: only http(s) addresses from data are ever linked)
  types/api.ts             API response types shared by several features
  styles/index.css         Tailwind layers, dark-mode overrides, design tokens
```

## Feature boundaries
- A feature owns its pages, components, hooks, API service and types. Other code imports it **only through `features/<name>/index.ts`**, which exports exactly what is used outside (generated from real usage, then maintained by hand).
- Exception: `app/router.tsx` imports page modules directly, because each page must be its own lazy chunk (importing a page through an index would pull it into the main bundle).
- `npm run arch` fails on any circular dependency or any import that reaches inside another feature. At the time of writing: 0 cycles, 0 violations, 52 cross-feature imports, all through public APIs.
- Cross-cutting state is a feature of its own with a small public API: `learning-session` (diagnostic / follow-up results of this session), `ai-assistant` (assistant target, hide during quizzes), `adaptive-learning` (Current Learning Target, Adaptive Learning card), `courses` (course list provider, my-courses hook).

## Shared components
Only components used by two or more features live in `components/shared`; a component used by one feature stays inside it. `components/ui` holds the design-system primitives and never imports a feature.

## API architecture
1. `services/api/client.ts` is the only code that calls `fetch` for JSON APIs (StudyGuard's unload flush also uses fetch keepalive, inside `services/studyguard`). It adds the Bearer token, the ngrok header when needed, turns HTTP errors into `ApiError`, dispatches the sign-out event on 401, and treats an interrupted response body as a failed request (status 0) instead of an empty object.
2. Every URL and method is written once, in a service: `services/api/learnerApi.ts` for learner data used across features, `features/<f>/services/<f>Api.ts` for a feature's own endpoints (auth, final test, assessments, practice, diagnostic, materials, assistant, adaptive, study plan, progress, testing). Components call `finalTestApi.submitRaw(id, { body })`, never `fetch`.
3. The Developer / Admin console keeps its own adapter (`features/admin/services/adminApi.ts`: `api`, `dev`, `devPatch`) because every console action wants "status 0 instead of a thrown error" to show the failure next to the button. Its endpoint paths are still written inline in the console sections (see "Retained" below).
4. Request cancellation: `useApiData` ignores responses that arrive after the component changed its request or unmounted; a cancelled / dropped request surfaces as an error state, never as wrong data.
5. No secret is in the frontend: AI providers are called only by the backend.

## Routing
`app/router.tsx` is the single route table (29 routes, including the 404 catch-all). Student routes are wrapped in `RoleGate` (staff are sent to `/dev`), staff routes in `StaffGate`, and everything except `/login` in `RequireAuth`. Login and Dashboard are in the main bundle; every other page is a lazy chunk with a loading state. Direct URLs and refresh work because the backend serves `index.html` for unknown non-API paths (Option A switch, `backend/src/app.ts`).

## State management
Local component state first. Shared state uses React context, each owned by one module: auth session (`features/auth`), theme (`app/theme`), toasts (`components/feedback`), course list (`features/courses`), learning session (`features/learning-session`), assistant target (`features/ai-assistant`). No global store: nothing needed one.

## Authentication flow
Login / register (`authApi`) returns a JWT stored under `adaptive_learning_path_token` (same key as the classic app). `AuthProvider` restores the session with `/auth/me`; while it loads, `RequireAuth` shows "Restoring your session". A 401 from any call fires `learnsight:unauthorized`, which signs out and returns to `/login` with the original URL remembered. Roles come from the server; the guards are display routing only, and the server checks the role on every call.

## Error handling
- An `ErrorBoundary` around every page (resets when the route changes) and one around the whole app. A render failure shows what failed with "Try again" / "Go to the dashboard" and is reported with `console.error`; the shell, navigation and assistant keep working.
- Data errors are states, not crashes: `useApiData` gives `{ loading, error, reload }`, pages render `ErrorState` with a retry.
- Final Test: autosave, tab rule and submission retry on network failure with the same event id; the Developer runner reports a tab change it could not deliver; StudyGuard retries a cancelled end request once and logs failures.

## Retained on purpose (not split)
- `features/admin/exam-runner/CourseExamRunner.tsx` (22 kB): one cohesive screen (the course-exam runner: clock, batch autosave, tab rule, grading wait, result, review). The question bank was split (`question-bank/`: section, question row, new-question form, criteria editor, outline form, constants).
- `features/final-test/hooks/useFinalTestEngine.ts` (12 kB): timer, autosave and the tab rule share their "ending / finished / alive" state, so they are one hook on purpose.
- `any` is left only where it is the deliberate boundary: the admin HTTP adapter's generic default (`features/admin/services/adminApi.ts`) and the router's lazy-page helper. Every console response the screens read is typed in `features/admin/types.ts`.
- `CourseExamRunner` re-implements the Final Test engine against a different API contract (revision batches); merging them would couple two independent backends.
