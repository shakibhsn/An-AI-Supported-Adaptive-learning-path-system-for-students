# Final Test API contracts (for a future frontend)

2026-11-11. This describes the server responses the current single-file Student Portal relies on, so that a future frontend (for example React / Vite, **not started**) can be built against them without backend changes. The backend is the source of truth for every number, lock and state. A client never computes a pass, a percentage or an unlock.

All routes need `Authorization: Bearer <token>`. Another user's attempt always returns **404** (never 403), so that ids cannot be probed.

## Student

| Route | Returns (main fields) |
|---|---|
| `GET /api/topics/:topicId/exam/state` | `eligible`, `unlocked`, `prerequisites`, `missing`, `rules` (incl. `passPercentage` 80, `maxAttempts` 3, cooldown), `availability.plannedQuestions`, `attempts { used, remaining, passed, bestPercentage, availableAt }`, `canStart`, `blocked { code, message }`, `activeAttempt`, `pendingResult { attemptId, status }`, `lastAttempt` |
| `POST /api/topics/:topicId/exam/start` | `201 { attemptId, ... }` (a second start while one is open or being graded never creates a second attempt; tested). `403 LOCKED / NOT_ELIGIBLE / ATTEMPTS_EXHAUSTED`; `409 ALREADY_PASSED / NO_QUESTIONS`; `429 COOLDOWN` |
| `GET /api/exam-attempts/:id` | the attempt view: questions **without** rubric, model answer or worked solution; saved answers; server deadline |
| `PUT /api/exam-attempts/:id/answer` | autosave; `409 ATTEMPT_CLOSED / CONFIRMATION_REQUIRED` |
| `POST /api/exam-attempts/:id/visibility`, `/tab-warning` | tab-integrity events; may auto-submit |
| `POST /api/exam-attempts/:id/submit` | `200 { status: 'grading' \| 'pending_review' \| 'completed', ... }`; idempotent |
| `GET /api/exam-attempts/:id/result` | see below |
| `GET /api/exam-attempts/:id/review` | answers and solutions only when the rules allow it; `409 REVIEW_NOT_AVAILABLE` while being graded or awaiting a teacher |

### `GET /api/exam-attempts/:id/result`

**While not confirmed** (`awaitingGrade: true`, `provisional: true`):

```
status: 'grading' | 'pending_review'; outcome: 'PENDING'; passed: null; percentage: null; score: null
maxScore; confirmed { score, outOf }; beingGraded; awaitingReview; passPercentage
headline; message; submittedAt; testingSession; attempts
queue: { answersAhead, yourAnswersLeft, estimatedMinutes | null, answersPerMinute | null, note } | null    // new 2026-11-11; null when not queued
analysis: AnalysisItem[]
```

**Once confirmed:**

```
outcome: 'PASSED' | 'NOT_PASSED'; percentage; score; maxScore; passed
headline; message; achievement | null; improvement[]; reviewAvailable; reviewNote; attempts; testingSession
feedbackSource: 'AI_SEMANTIC' | 'AUTOMATIC'
analysis?: AnalysisItem[]; recommendations?: RecItem[]          // only when semantic grading records exist
```

**`AnalysisItem`:**

```
questionId, number, questionType, subtopic, question, answerText, maxMarks
awardedMarks | null, percentage | null
status: 'GRADED' | 'BEING_GRADED' | 'AWAITING_REVIEW' | 'REVIEWED'
correctConcepts[], missingConcepts[], incorrectReasoning[], feedback, confirmedByStaff, statusNote
```

**`RecItem`:** `kind` (`review_concepts` / `practice_problem_solving` / `review_theory` / `foundations` / `retry` / `next_topic` / `well_done`), `title`, `detail`, `topicId?`, `topicName?`, `materials[] { materialId, title, type, completed }`.

**Rules a client must keep:**
- Never show a percentage or pass / fail while `awaitingGrade` is true.
- Never show an `AWAITING_REVIEW` answer as zero.
- Poll at most every 4 s, and only while `status === 'grading'`.

## Developer / reviewer (DEVELOPER or ADMIN role; 404 for everyone else)

| Route | Purpose |
|---|---|
| `GET /api/dev/final-test/reviews` | answers waiting for a teacher, with the rubric, reference, reasons and the AI suggestion |
| `POST /api/dev/final-test/reviews/:attemptId` | `{ decisions: [{ questionId, awarded, note?, feedback? }] }`. `SELF_REVIEW` when it is your own attempt; `NOT_AWAITING_REVIEW`; awarded must lie between 0 and the maximum. Audited as `FINAL_TEST_REVIEW`. |
| `GET /api/dev/question-bank/versions/:versionId/reviews` | new 2026-11-11: `{ versionId, authorId, authorName, verificationStatus, publicationStatus, outlineStatus, outlineRef, reviews: [{ outcome, note, checklist, exceptionId, reviewerId, reviewerName, at }] }` |
| `/api/dev/question-bank/...` (existing) | list, create, edit, verify, outline, publish, archive. The server enforces `SELF_REVIEW` and all publication rules. |

## Stability notes

- New fields are additive. The current page ignores fields it does not know, and a new client should do the same.
- `queue` may be `null` even while grading (for example when the attempt has just been settled); treat it as optional.
- Error bodies are always `{ code, error }`. Clients should branch on `code`, never on the text.
