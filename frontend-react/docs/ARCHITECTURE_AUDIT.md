# frontend-react architecture audit (before the modular refactor)

Date: 2026-11-13. Read-only audit of `frontend-react/src` at checkpoint 8 plus the Stage E fixes. Tool: `node scripts/archAudit.mjs` (import graph built from the source, no third-party analyser), plus `tsc`, `grep` and reading the files.

## Facts
| Metric | Value |
|---|---|
| Source files (`.ts`/`.tsx`, incl. 6 tests) | 81 |
| Lines of TypeScript | about 7,300 (lines are dense: sizes are better measured in bytes) |
| Circular dependencies | **0** |
| Files not reachable from `main.tsx` | **0** |
| Cross-feature imports (feature A importing a file inside feature B) | **31** |
| Exported names that nothing imports | 36 (mostly types and helpers kept for symmetry) |
| Files with inline API calls in components | 22; about 100 call sites in total; the 4 admin files alone hold 40 |
| `any` | about 60 in the admin files (`dev/*`), 1 elsewhere |
| React Error Boundaries | **none**: one render error in any page blanks the whole app |
| Lazy-loaded routes | 2 (Developer console, exam runner); every student page is in the 521 kB main chunk |
| Tests | 5 vitest files (27 tests, co-located `*.test.ts(x)`); 11 Playwright browser suites live in `backend/tests/v2` and drive the BUILT app against the real Express API |

## Structure as found
`app/App.tsx` (providers + all routes + route guards + 404 in one file), `components/{ui,shared,layout}`, `contexts/` (Auth, Courses, Theme, Toast), `features/` (19 folders, flat: pages, widgets, hooks and API calls side by side), `hooks/useApiData`, `lib/` (API client, StudyGuard tracker, YouTube helper, formatting), `types/api.ts` (all shared API types).

## Findings
1. **Feature boundaries leak (31 cross-feature imports).** Main clusters:
   - `assistant/AssistantContext` imported by 7 features: a cross-cutting provider living inside one feature.
   - `learning/LearningSessionContext` imported by 6 features: shared session state with no public API.
   - `courses/useCoursesWithProgress` imported by dashboard, onboarding, profile, progress.
   - `dashboard/CurrentLearningTarget` and `dashboard/RecentActivity` imported by courses and profile: learning-path and activity widgets owned by the wrong feature.
   - `dev/*` imports `Stem` (the question-text renderer) from `final-test/FinalTestRunner`: a shared renderer buried in a 20 kB page component.
   - `dashboard -> auth/LoginPage` only for one constant (`JUST_SIGNED_IN`): a page imported for a session-storage key.
   - `final-test -> assessments/AssessmentReviewView`, `testing -> assessments/AssessmentQuiz`, `assessments -> final-test/FinalTestCard`, `assessments -> testing/TestingSessions`, `onboarding -> diagnostic/DiagnosticIntroCard`: legitimate composition, but through private files.
2. **Mixed responsibilities in large files.** `dev/DevSections.tsx` holds six unrelated console sections (overview, readiness, configuration, grading, Teacher Review, audit); `dev/DevTesting.tsx` (30 kB) mixes the grant form, monitor table and several dialogs; `final-test/FinalTestRunner.tsx` (20 kB) mixes the server timer, autosave with revisions, tab-integrity rule, submission, the question renderer and the page layout; `ProfilePage`, `ProgressPage` and `MaterialsPage` render many independent sections inline.
3. **API access is decentralised.** One shared client exists (`lib/api.ts`: token, headers, 401 handling and, since Stage E, interrupted bodies), but endpoint paths and request shapes are written inline in components, so the same endpoint appears in several files (for example `/progress` in 4 places, `/courses/:id/topics` in 5).
4. **Duplication.** `dev/CourseExamRunner` re-implements the Final Test runner's timer / autosave / tab rule against a different API (revision batches): not merged (different contracts), documented. `dev/devUi.tsx` has its own `api()`/`dev()` wrappers over the shared client (status-0 on network failure): a legitimate admin-specific adapter.
5. **No error isolation.** No Error Boundary: a thrown render error in one page takes down the shell, navigation and assistant.
6. **Routing.** All routes are centralised in `App.tsx` (good) but mixed with guards, providers and the 404 page; all student pages load eagerly.
7. **Types.** `types/api.ts` is shared and good; admin responses are untyped (`any`).
8. **State.** Reasonable: React context for auth, courses, theme, toast, assistant target and learning session; local state elsewhere; no global store needed. `useApiData` dedupes nothing but is simple and correct.
9. **Courses are not hard-coded** (course list from `/courses`; course codes come from data). Verified by search: no course code literal outside tests.
10. **Unused code.** No dead files; 36 unused exports (kept where they document a module's API, removed where truly dead).

## Decisions taken (implemented in the refactor)
- Keep the existing feature folders (they already match the screens) and give each feature an internal `pages / components / hooks / services / utils` split only where it has that content (no empty folders).
- **Public API rule:** a feature is imported by other code only through its `index.ts`. The audit script now flags any cross-feature import that bypasses an index.
- Move cross-cutting pieces out of features: AI-assistant context -> `features/ai-assistant` public API; learning session -> `features/learning-session`; learning-path widgets -> `features/adaptive-learning`; question-text renderer -> `components/shared`; the sign-in flag -> `services/auth`; the API client -> `services/api`; StudyGuard -> `services/studyguard`.
- Rename `assistant` -> `ai-assistant` and `dev` -> `admin` (with sub-areas) so the folder names match the screens.
- Split the large mixed files along their responsibilities (Developer console sections one per file; Final Test runner hooks).
- Add feature-specific API service modules for the student features; keep the admin adapter (`api`/`dev`) but move it into `features/admin/services`.
- `app/router.tsx` (routes, lazy pages), `app/providers.tsx`, route guards in `app/guards.tsx`, and an Error Boundary around every page plus one around the whole app.
- No new state library, no plugin system.
