# LearnSight — An AI Adaptive Learning Path System for Students

**LearnSight** is a full-stack adaptive learning platform built for the Department of Computer Science & Engineering at United International University (UIU). It finds where each student is weak, builds a prerequisite-aware learning path from their real results, points them to curated study materials, and uses an AI tutor to explain, personalize and review — while the academic decisions (paths, unlocks, grades) stay deterministic, auditable and explainable.

> **The core design rule:** the AI never decides anything about a student's path, unlocks or official marks. A separate, unit-tested engine computes the topic order from the prerequisite graph and the student's recorded mastery. The AI explains, personalizes and marks written answers — and when it cannot, the system says so honestly instead of guessing.

<p align="center">
  <img src="docs/screenshots/02-dashboard.png" alt="LearnSight student dashboard" width="900">
</p>

## Contents

1. [Screenshots](#screenshots)
2. [What the system does](#what-the-system-does)
3. [How learning works](#how-learning-works)
4. [How AI is used (and how it is kept safe)](#how-ai-is-used-and-how-it-is-kept-safe)
5. [Architecture and technology](#architecture-and-technology)
6. [Getting started](#getting-started)
7. [Configuration](#configuration)
8. [Testing](#testing)
9. [Security and reliability](#security-and-reliability)
10. [Project status and known limits](#project-status-and-known-limits)
11. [Documentation map](#documentation-map)

---

## Screenshots

All screenshots were taken from an isolated staging copy with **synthetic accounts and synthetic data only** — no real student information.

| | |
|---|---|
| **Login** — university sign-in<br><img src="docs/screenshots/01-login.png" width="420"> | **Dashboard** — courses, progress, topics completed<br><img src="docs/screenshots/02-dashboard.png" width="420"> |
| **My Courses**<br><img src="docs/screenshots/03-my-courses.png" width="420"> | **Course page** — Adaptive Learning from the student's own results<br><img src="docs/screenshots/04-course-adaptive-learning.png" width="420"> |
| **Learning materials**<br><img src="docs/screenshots/05-materials.png" width="420"> | **Learning gaps** — ranked weak topics with reasons<br><img src="docs/screenshots/06-learning-gaps.png" width="420"> |
| **AI study plan** — generated only when the student asks<br><img src="docs/screenshots/07-study-plan.png" width="420"> | **Progress** — mastery per topic<br><img src="docs/screenshots/08-progress.png" width="420"> |
| **Assessments hub** — Easy / Medium / Hard per topic<br><img src="docs/screenshots/09-assessments-hub.png" width="420"> | **Topic levels** — locked until the previous level is passed<br><img src="docs/screenshots/11-topic-assessment-levels.png" width="420"> |
| **Assessment quiz**<br><img src="docs/screenshots/12-assessment-quiz.png" width="420"> | **AI assistant** — floating tutor<br><img src="docs/screenshots/14-ai-assistant.png" width="420"> |
| **Profile**<br><img src="docs/screenshots/10-profile.png" width="420"> | **Developer console** — question bank, grading, testing sessions<br><img src="docs/screenshots/17-developer-console.png" width="420"> |
| **Mobile dashboard**<br><img src="docs/screenshots/15-mobile-dashboard.png" width="200"> | **Mobile course page**<br><img src="docs/screenshots/16-mobile-course.png" width="200"> |

**Honest marking when the AI is unavailable.** If the AI cannot mark a written answer, the attempt is saved as *provisional*: the answers are kept, the score is shown only as an estimate, nothing is unlocked and mastery does not change until the student presses **Re-check marking**.

<p align="center">
  <img src="docs/screenshots/13-assessment-result-provisional.png" alt="Provisional assessment result with a Re-check marking button" width="520">
</p>

---

## What the system does

**For students**
- **Diagnostic quiz** per course, scored per topic, with weak-topic detection.
- **Learning gaps and an adaptive learning path** — ordered by the prerequisite graph and the student's real mastery; it regenerates after new results and previous versions are kept for comparison.
- **Learning materials** — curated articles, videos and playlists per topic, with completion tracking and an embedded YouTube player.
- **Adaptive practice** — question difficulty moves up or down from a rolling window of the student's real accuracy.
- **Topic assessments** — three levels per topic (Easy → Medium → Hard). Easy needs **80%** to unlock Medium, Medium needs **85%** to unlock Hard. Mixed multiple-choice, short-answer and problem-solving questions, with a full answer review afterwards.
- **Topic Final Test** — a timed, per-topic exam drawn from a verified question bank, with attempt limits, a result and a review.
- **AI tutor chat, AI study plan, Adaptive Learning card** — all grounded in the student's own recorded data.
- **StudyGuard** — real, event-based study-time tracking (pauses when the tab is hidden or the student is idle). External materials are logged as an open event, never as guessed minutes.
- **Light and dark themes, responsive layouts, accessibility checks** (keyboard, focus, contrast).

**For instructors and developers (Developer console)**
- Question bank with versioning, verification, publishing and coverage reports.
- Grading and AI status, grading queue, human review of Final Test answers.
- Per-student testing sessions (isolated from official results) and an audit log.

**Courses:** Computer Architecture, Database Management Systems, Data Structures & Algorithms, Object-Oriented Programming, Operating Systems and Structured Programming Language. The code is course-agnostic: a new course is data (course, topics, prerequisites, questions, materials), not code.

---

## How learning works

```
Student
  ↓
Diagnostic quiz  →  per-topic mastery + weak topics (deterministic thresholds)
  ↓
Adaptive learning path (prerequisite-aware, deterministic — never the AI)
  ↓
Curated materials  +  adaptive practice  +  Easy → Medium → Hard assessments
  ↓
Updated mastery  →  path regenerates  →  topic Final Test
  ↓
AI tutor / study plan / recommendations explain and personalize around that path
```

Every recommendation carries a server-computed reason string; the AI may reword it but cannot invent or reorder it. Every query is scoped to the authenticated student's id taken from the verified session, never from the request.

---

## How AI is used (and how it is kept safe)

| Job | Provider |
|---|---|
| Tutor chat, study plan, progress analysis, Adaptive Learning recommendation, submit-time marking of written answers | **Groq** (OpenAI-compatible API, called server-side only; keys never reach the browser) |
| Final Test semantic grading | **Gemini** — built, optional and **off by default** |

Safeguards that matter for an academic system:

- **No fake grades.** A written answer the AI could not mark is *provisional* (see above). A malformed, missing or out-of-range AI reply is a failure, never a silent zero. Provisional results never unlock levels, never change mastery and can be re-marked safely, exactly once.
- **No AI call just because a page opened.** The study plan and the AI recommendation are generated when the student presses a button; opening a page only shows free, result-based insights. Requests are cancelled when the student navigates away.
- **A capacity layer in front of the provider.** Requests-per-minute and tokens-per-minute budgets (every retry counts), a priority queue (grading first, then chat, then plans, then background analysis, with aging so nothing starves), a bounded queue with timeouts, a pause when the provider says "retry after", and de-duplication of identical simultaneous requests. When capacity runs out the student gets a clear temporary-unavailable message and their data is kept.
- **The provider's real limits are never assumed.** Limits come from configuration or from the provider's own response headers.

---

## Architecture and technology

```
frontend-react/        React 19 + Vite 7 + TypeScript (strict) + Tailwind 3.4 + shadcn/Radix UI
                       (feature-based modules, public-API boundaries checked by an architecture audit)
frontend/index.html    "Classic" single-file frontend, kept as a rollback at /classic
backend/               Express + TypeScript + Prisma ORM
  src/services/        business logic (mastery, adaptive engine, assessments, exams, AI, StudyGuard, ...)
  src/controllers/     one controller per resource
  prisma/              schema (46 models) and SQL migrations
PostgreSQL             the only datastore
```

- **Serving:** the backend serves the built React app at `/` (and the Classic page at `/classic`) in single-origin mode, so one port carries the page and `/api`. `localhost:5173` is the Vite development server.
- **Testing database:** all automated tests run against an isolated database (`minova_test`) with mocked AI providers — no real provider is ever called by a test.
- **Tooling:** Playwright for real-browser tests, `tsx` for backend tests, Vitest for frontend unit tests.

---

## Getting started

**Requirements:** a current Node.js LTS release and PostgreSQL 14 or newer.

```bash
# 1. Database
psql -U postgres -c "CREATE DATABASE studyguard;"

# 2. Backend
cd backend
npm install
cp .env.example .env          # then edit .env (see Configuration)
npx prisma migrate deploy     # apply the migrations
npx prisma db seed            # seed courses, topics, questions, materials
npm run dev                   # http://localhost:4000   (health: /health)

# 3. React frontend (development server with hot reload)
cd ../frontend-react
npm install
npm run dev                   # http://localhost:5173
```

**Single-origin mode (React served by the backend on port 4000):**

```bash
cd frontend-react && npm run build           # creates frontend-react/dist
# in backend/.env:  SERVE_FRONTEND=true  and  FRONTEND_MODE=react
# restart the backend -> http://localhost:4000 (React) and http://localhost:4000/classic (rollback)
```

The seed script prints a demo account; credentials are not stored in the source. Details, rollback steps and the operations runbook are in [`docs/CUTOVER_LOCAL_REACT.md`](docs/CUTOVER_LOCAL_REACT.md) and [`docs/OPERATIONS_RUNBOOK.md`](docs/OPERATIONS_RUNBOOK.md).

---

## Configuration

Copy `backend/.env.example` to `backend/.env`; it documents every setting. The essentials:

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Random secret for signing sessions (`openssl rand -hex 32`) |
| `XAI_API_KEY`, `XAI_BASE_URL`, `XAI_MODEL` | AI provider credentials (an OpenAI-compatible endpoint such as Groq) |
| `GROQ_RPM_LIMIT`, `GROQ_TPM_LIMIT` | Your provider's requests / tokens per minute. Read them from your provider console and set them; none are assumed. |
| `FRONTEND_ORIGIN` | CORS allow-list |
| `SERVE_FRONTEND`, `FRONTEND_MODE` | Serve the built frontend from the backend (`react` or the classic page) |
| `UNIVERSITY_EMAIL_DOMAIN` | Sign-up email domain check (default `uiu.ac.bd`) |

`.env` files are git-ignored and must never be committed.

---

## Testing

```bash
# Backend (isolated test database, mocked AI providers)
cd backend
npm run typecheck
npm run test:grading-safety       # provisional grading, regrade, unlock rules
npm run test:ai-capacity          # token/request budgets, priorities, queue, retries
npm run test:studyguard           # study-time integrity
npm run test:lifecycle            # graceful shutdown, crash handling
npm run test:token-revocation     # session revocation
npm run test:integration          # end-to-end API behaviour

# Frontend
cd frontend-react
npm run typecheck && npm test && npm run arch && npm run build
```

The project also has a broader backend regression (≈90 entries) and 14 real-browser (Chromium) suites covering login, dashboards, materials, assessments, the Developer console, security, accessibility, responsive layouts and course-agnostic behaviour. Capacity was checked with a mock provider using 1–34 synthetic students (see [`docs/load-test/`](docs/load-test)).

> Tests wipe the **test** database and must never be pointed at real data; the test environment refuses to run unless the database is `minova_test`.

---

## Security and reliability

- Passwords hashed with bcrypt (cost 12) on a worker-thread pool; sessions are JWTs, and logout can revoke a student's sessions server-side (additive migration, applied by the operator).
- Roles are read from the database on every protected request; students cannot reach Developer routes (they get a plain 404). Students can only read and change their own attempts and activity.
- Rate limits per student (not per IP, so a shared campus address is safe), a Content-Security-Policy on the React page, `helmet` headers, redacted structured logs (no student text or secrets).
- Graceful shutdown on SIGTERM/SIGINT; an uncaught error ends in an orderly stop and a non-zero exit so a supervisor can restart a clean process.
- Study time is clamped to server-measured time; ended study spans cannot be reopened or rewritten.

---

## Project status and known limits

LearnSight is ready for a **controlled pilot**. Be aware of these limits:

- **AI capacity is limited by the provider quota.** The live quota has not been verified; set `GROQ_RPM_LIMIT` / `GROQ_TPM_LIMIT` from your provider console before any class-wide AI use. Mock tests showed that the platform itself (login, navigation, assessments) holds at 30–34 simultaneous students, while AI features degrade gracefully (fallback replies, provisional marking) when the quota is small.
- There is no scheduled database backup and no process supervisor in this repository; the runbook explains both.
- The session-revocation migration (`backend/prisma/migrations/20261114120000_token_revocation`) must be applied by the operator; until then logout only discards the token on the device.
- Two frontend development dependencies (`react-router-dom`, `vitest`) have security advisories that need major-version upgrades, planned as a separate change.
- Final Test questions are published only after human verification; none are published automatically.

---

## Documentation map

| Document | What it covers |
|---|---|
| [`docs/OPERATIONS_RUNBOOK.md`](docs/OPERATIONS_RUNBOOK.md) | Starting, stopping, AI capacity settings, backups, applying the revocation migration |
| [`docs/CUTOVER_LOCAL_REACT.md`](docs/CUTOVER_LOCAL_REACT.md) | Serving React from the backend, and the rollback to Classic |
| [`docs/LEARNSIGHT_UI_AND_SETUP.md`](docs/LEARNSIGHT_UI_AND_SETUP.md) | Branding, palette and setup |
| [`docs/AI_ARCHITECTURE.md`](docs/AI_ARCHITECTURE.md) | AI roles and design |
| [`docs/topic-exam/`](docs/topic-exam) | Topic Final Test design, backup and recovery |
| [`docs/load-test/`](docs/load-test) | Capacity and load-test reports |
| [`frontend-react/docs/`](frontend-react/docs) | Frontend architecture and development guide |

*Built as a final-year design project at United International University, Department of CSE.*
