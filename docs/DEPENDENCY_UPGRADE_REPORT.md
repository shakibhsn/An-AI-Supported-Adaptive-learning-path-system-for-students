# Frontend dependency upgrade report (react-router-dom, vitest)

Prepared 2026-11-17. **No upgrade was applied to the project.** The experiments below ran on throwaway copies of `frontend-react` (outside the repository), so `package.json` and the lockfile are unchanged.

## 1. The advisories (npm audit, frontend-react, today)

| Package | Installed | Severity | Where it runs | Fix needs |
|---|---|---|---|---|
| `vitest` | 3.2.7 | critical | development only (test runner); never built into the app or served | vitest ≥ 4.1.12 (latest is 5.1.0) |
| `tinypool` (via vitest) | 1.x | critical (prototype-pollution to code execution in worker options) | development only | comes with the vitest upgrade |
| `@vitest/mocker` (via vitest) | 3.x | moderate (path traversal / manual-mock registration) | development only | comes with the vitest upgrade |
| `react-router-dom` / `react-router` | 6.30.6 | moderate (open redirect with a backslash in `<Link>` / `useNavigate`, a bypass of an earlier fix; a server-side-rendering deserialisation issue) | **shipped in the browser bundle** | react-router-dom ≥ 7.18.0 (latest 7.18.5) |

**Real exposure.**
- *vitest chain:* only a developer machine running the tests could be affected, and only by hostile test input or mocks; none of it is part of the production build (`vite build` output does not contain it) or the served files. Risk to students: none. Risk to the developer machine: low.
- *react-router:* the app does not render server-side (the deserialisation issue needs SSR), and navigation targets come from the app's own routes; the one place that handles external links uses the project's `safeHttpUrl` guard, and the Day 1 security suite found no unsafe-redirect path. Practical risk: low, but it is in the shipped bundle, so it should be fixed in a planned change.

## 2. Compatibility experiments (throwaway copies; results from this run)

| Experiment | Install | Typecheck | Unit tests | Architecture audit | Production build | `npm audit` afterwards |
|---|---|---|---|---|---|---|
| vitest **4.1.12** (smallest fixed version) | OK | 0 errors | 8 files, **46/46** | pass | pass | critical **0**, moderate 2 (react-router) |
| vitest **5.1.0** (what `npm audit` suggests) | OK | 0 errors | 8 files, **46/46** | pass | pass | critical **0**, moderate 2 (react-router) |
| react-router-dom **7.18.5** | OK | 0 errors | 8 files, **46/46** | pass | pass | moderate 1 and critical 2 left (the vitest chain) |

Reading: each upgrade removes its own advisories and breaks nothing that is checked statically. Doing both removes all five (the two experiments are independent: the remaining ones in each row belong to the other package).

## 3. What the experiments do NOT prove (still to do before applying)

- **Runtime routing behaviour under React Router 7.** 37 source files import `react-router-dom`. Type checking, unit tests and a build cannot show that navigation, redirects, scroll restoration, search-parameter handling, the route guards, the "assessment `?attempt=`" deep links or the browser Back button still behave. The 14 real-browser Chromium suites (about 1,000 checks, plus the 3,080-check visual sweep) are the right proof and were **not** run against the upgrade.
- **Vitest 4/5 runtime differences** beyond these 46 tests (none are expected to matter: the project has only 8 small test files).
- Future flags and deprecation warnings of React Router 7 in the browser console.

## 4. Recommendation

1. **Do both upgrades, but as one separate, reviewed change on its own branch**, not mixed into feature work and not days before a lab session.
2. **Order and size:**
   - *Step 1 (vitest to 4.1.12 or 5.1.0, development only).* Low risk, mechanical; the experiment passed everything. Prefer **5.1.0** (current major, longest support) unless a plugin pins 4.x. Do this first and run `npm test`.
   - *Step 2 (react-router-dom to 7.18.5).* Moderate effort: install, typecheck (passed), then run **all 14 browser suites** and a manual pass of navigation (login redirect, deep links, Back/Forward, 404 page). Keep the current lockfile as the rollback.
3. **Acceptance gate:** typecheck, unit tests, architecture check, build and all 14 browser suites at the same counts as before, plus the manual navigation pass in `docs/MANUAL_TEST_CHECKLIST.md`.
4. **Timing:** after the first lab pilot or at a quiet point; the risk is low but non-zero and the exposure meanwhile is low.
5. **Rollback:** `git checkout -- package.json package-lock.json && npm ci` in `frontend-react`.

## 5. Not changed

`package.json` and `package-lock.json` of `frontend-react` are exactly as they were. The backend dependencies were already brought to 0 known vulnerabilities earlier (`npm audit fix`, non-breaking).
