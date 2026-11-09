# UI integration map: Course-Level Final Exam and Developer tools (integration into existing panels, not new panels)
Inspected: `frontend/index.html` (7,251 lines, single file, screens `s01`..`s20` + `screen_assess`, Tailwind classes, `hub-card`, `brand-*`, `btn-secondary`; helpers `apiFetch`, `assessApi`, `examNode`, `escapeHtml`, `courseIdCache`, `renderDynamicTabBar`). Nothing is rewritten and no navigation item is added.

## 1. Existing Student Panel sections that are reused
| Existing section | What is reused |
|---|---|
| **Assessments screen `s19`** (breadcrumb Dashboard > Assessments, the per-course tab bar `assessmentsTabBar`, body `assessmentsHubBody` built by `renderAssessmentsHub(course)`) | the screen, the course tabs, the breadcrumb, the card pattern (`hub-card rounded-2xl p-6`) |
| Card, button, badge, list-row and warning styles from the per-topic exam card (`renderExamCard`) | identical classes: `text-xs font-bold text-white bg-brand-600 ...` buttons, emerald/amber/slate badges, "To do / Done" prerequisite rows |
| Exam-taking look from `examView` (header with timer and Submit, progress bar, numbered chips, question card, Previous/Next, save status) | same layout and classes, built with the existing `examNode` helper |
| Helpers `assessApi` (auth header, `{status, ok, data}`), `escapeHtml`, `courseIdCache`, `showToast`, `courseIdCache` topic lists from `/courses/:id/topics` | called, not copied |
| Light/dark theme variables and the 375 px mobile layout | inherited from the classes above |

## 2. Exact places where Course-Level Final Exam functionality is added
1. **`renderAssessmentsHub(course)`**: one new placeholder `<div id="courseExamCard">` is inserted in the template **between "Topic Assessments" and "Follow-up Assessment"**, and `loadCourseExamCard(course)` is called after the existing markup is set. If the feature flag is off (the API answers 404) or the exam is not configured/enabled for that course, the card renders nothing and the page looks exactly as today.
2. **The card** (new content in that slot): availability badge (Locked / Available / In progress / Grading / Passed), instructions (questions, marks per type, duration, pass mark, attempts, cooldown, how grading works), **prerequisite completion per topic** (Easy 80, Medium 85, Hard submitted, with your best scores and topic names), attempt status, start/resume/retake, grading progress, **View result**, **Review answers**.
3. **Exam and result views**: one new container `#courseExamView` placed as a sibling of `assessmentsHubBody` inside `s19`. While an attempt is open the hub body is hidden and this view is shown (same pattern as `assessHubView` / `examView` in the topic screen); leaving restores the hub.
4. **Per-topic Full Topic Exam card** (`loadExamCard`, topic hub): unchanged by default. The course card exposes a one-line hook: when the course exam is live for the course, the per-topic card is not rendered (data and API are kept, reversible). This is the only touch of existing exam code (a guard of one line).

## 3. Existing Developer Panel sections that are extended
The existing Developer Panel is the violet dashed `<details>` card "Developer tools (testing only)" (`renderExamDevPanel`, container `#examDevPanel`, helpers `devExamApi`, `devSay`, `devErr`), plus the violet developer banner/bar in the exam view. It is topic-scoped and tied to `DEV_TOOLS_ENABLED`.
- **Extended, not duplicated:** the same visual component (same classes, same `<details>` + `devSay` pattern) is added as a second, course-scoped group in the **same container family**: a `#courseExamDevPanel` slot rendered in `s19` right under the course exam card, using the existing `dev*` helpers. It is shown only when the server says the logged-in user is a DEVELOPER/ADMIN (`canManage` hint; every call is authorised again by the server). The topic-scoped panel is untouched.
- The developer **banner** is reused for testing sessions (violet "TESTING_SESSION, not counted") in the exam view.
- Sections inside the extended panel (collapsible, one at a time): **Readiness and coverage**, **Question bank** (list, filters, create, view, verify, outline, publish/unpublish, archive), **Verification queue** (preset filter of the same list), **Course exam configuration** (structure, duration, pass mark, attempts, cooldown, topics, enable), **Grading and review queue**, **Testing overrides**, **Audit trail**.

## 4. New components genuinely required (and why)
| New piece | Why it cannot reuse something existing |
|---|---|
| `#courseExamCard`, `#courseExamView`, `#courseExamDevPanel` slots (3 `<div>`s) | nothing course-level exists in the current screens |
| One `<script>` block `course-exam-ui` at the end of the page (functions prefixed `cx`) | keeps all new logic isolated from the 7k-line main script; it only calls existing helpers |
| Small server additions: a `canManage` display hint and `latestAttempt`/`sections` in the exam state, `studentEmail` lookup when granting an override, a read-only `GET /api/dev/audit` | the UI needs these facts; the hint is display-only |
No new screen, no new navigation entry, no new CSS file, no change to colours or typography.

## 5. Files modified and why
| File | Change |
|---|---|
| `frontend/index.html` | 3 placeholder `<div>`s + 1 template line in `renderAssessmentsHub` + 1 guard line in `loadExamCard` + one appended `<script>` block |
| `backend/src/services/v2/courseExam.service.ts` | `getState` also returns `latestAttempt` and the structure sections (additive) |
| `backend/src/controllers/v2/courseExam.controller.ts`, `content.controller.ts`, `routes/courseExamV2.routes.ts` | `canManage` hint on the state response; grant by student email; read-only audit listing |
| `backend/tests/v2/courseExamUi.test.ts` (new) | Chromium tests of the integrated UI against the current page |
Unchanged: every other screen, workflow, style, the per-topic exam logic and its tests, the migrations, the databases.
