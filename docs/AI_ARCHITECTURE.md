# AI Architecture: Gemini Adaptive Learning and the Groq AI Assistant

Updated 2026-11-09.

**Status: implemented and tested with mocks only. Gemini is not enabled in any real environment and has never been called for real.**

## 1. Who does what

| Provider | Role | Features |
|---|---|---|
| **Gemini** | Adaptive Learning Intelligence | The **Adaptive Learning** card on the Course page. After activation, also the learning plan (`personalize`) and progress analysis (`analyze`). |
| **Groq** | AI Learning Assistant | The **AI chat tutor**: explains concepts and materials, gives step-by-step guidance, helps with mistakes. Also short-answer and rubric grading (unchanged). |

Neither provider changes scores, mastery, unlocks or the learning path. The adaptive engine and the assessment rules own those. Gemini only interprets the student's recorded evidence and recommends what to do next.

## 2. Adaptive Learning: how a recommendation is made

**Input:** `POST /api/ai/advisor { courseId, refresh? }`. The student is identified from the login session; any user id in the request body is ignored.

### Step 1. Build the evidence digest

`advisor.service.ts`, function `buildAdvisorDigest`, reads only stored records for this student and this course:

| Evidence | Source |
|---|---|
| Mastery and status per topic | `TopicMastery` |
| Easy / Medium / Hard best % and number of attempts (completed attempts only), with their pass marks (80% / 85%) | `AssessmentAttempt` |
| Topic Final Test: attempts, best %, passed. Official attempts only; developer tests are ignored | `ExamAttempt` |
| Practice answers and accuracy | `PracticeQuestionAttempt` |
| StudyGuard study minutes per topic and this week, rounded to 5 minutes | `LearningActivity` |
| Materials completed and available per topic | `MaterialCompletion`, `LearningMaterial` |
| Follow-up improvement | `FollowUpAttempt` |
| Prerequisite topic | `Topic` |
| Official learning path order | `LearningPath` |

### Step 2. Compute weak topics and a next step (no AI)

- **Weak topics** (`identifyWeakTopics`). A topic is weak if any of these holds:
  - mastery is below 60%;
  - Easy or Medium best is below its pass mark;
  - the Topic Final Test has been taken but not passed;
  - practice accuracy is below 50% over at least 5 answers.

  Each weak topic carries its reasons. A topic with no evidence is never called weak.
- **Rule-based next step** (`ruleBasedNextStep`): revise, practise, attempt the next assessment or Final Test, or start the next path topic, with a reason.

### Step 3. Return early when Gemini can't be used

- **AI disabled** (current state): the response carries these insights only. No AI call is made.
- **Not enough evidence** (no completed assessment, fewer than 5 practice answers and no mastery record): the response explains what activity is needed first. No AI call is made.

### Step 4. Use the stored recommendation when the evidence hasn't changed

The cache key is a fingerprint of the evidence.

| Situation | What happens |
|---|---|
| Same evidence, stored report under 7 days old | Stored report returned |
| Refresh pressed, same evidence, report under 30 minutes old | Stored report returned, marked "no new activity" |
| Evidence changed (new assessment, practice, material completed, study time crossing a 5-minute step) | New report allowed |

At most `ADVISOR_MAX_PER_HOUR` (default 3) new reports per student per hour.

### Step 5. Call Gemini

- One Gemini call with the de-identified digest. It contains no name, email, student id, user id or material URL. Materials appear as references M1, M2, and so on.
- The previous recommendation is included so Gemini doesn't repeat itself without a reason.

### Step 6. Check Gemini's answer

`validateAdvisorReport` keeps only topics from the digest and only material references from the digest, mapped back to the real stored material. It removes URLs and caps lengths. A cut-off or invalid answer is never shown.

### Step 7. If Gemini fails

The response is a friendly "unavailable" message plus the insights. Groq is used only if `ADVISOR_GROQ_FALLBACK=true`, and its answer is labelled as the backup.

### Step 8. Store the result

The report is stored as an `AIInteraction` row of type `advisor`, an existing table holding JSON text. **No migration.** Reports stored earlier, which lack the new fields, still load.

### Output

- `report`: summary, next step `{topic, action, reason}`, priority topics, recommended materials `{materialId, title, topic, type, why, completed}`, next goal, topic relationships, study plan, encouragement.
- `insights`: weak topics with reasons, rule-based next step, evidence counts.
- `provider`, `fallback`, `cached`, `unchanged`, `generatedAt`.

### Refresh strategy

There is no automatic regeneration. The card loads when the Course page opens and returns the stored recommendation unless the evidence changed. So a finished quiz, assessment or Final Test, or meaningful study time, produces a new recommendation at the next visit or refresh. Nothing is generated while the student isn't looking.

## 3. Student UI

There is one **Adaptive Learning** card on the existing Course page, between the focus card and the topic list. No other screen changed.

| State | What the card shows |
|---|---|
| Loading | Loading message |
| Not enough data | What to do first, plus a "Go to Assessments" button |
| AI disabled or unavailable | Weak-topic priorities with reasons, a result-based next step, and a short note |
| Success | Summary, recommended next step, next goal, suggested materials (with "Open materials"), weak-topic priorities, provider and time, any backup notice, and an "Update recommendations" button |
| Error | Message plus a "Try again" button |

All AI text is HTML-escaped. Tested at 1280, 820 and 390 px widths with no sideways scroll.

## 4. Groq AI chat tutor

The workflow is unchanged: `POST /api/ai/chat` → `llm.chat()` → Groq.

- The tutor receives course/topic context, the student's mastery, the learning path, available resources and recent conversation history.
- It answers with step-by-step explanations, keeps replies complete (cut-off replies are trimmed to the last complete section, with "continue"), and uses a larger token budget for Bangla.
- Chat stays on Groq even when Gemini is enabled.
- Gemini can back up the chat tutor only if the Step 1 fallback is explicitly configured (`GEMINI_FALLBACK_TASKS` contains `chat`).

## 5. Provider routing and fallback rules

**Owner decision, 2026-11-09:** Groq is the provider for both the tutor and the adaptive features. Gemini stays disabled, but its code is kept for later.

This is selected with **`ADAPTIVE_PROVIDER=groq`**, which isn't set in `.env` yet. With it set:
- Adaptive Learning recommendations, the learning plan and progress analysis all use Groq. Gemini is never called for them, even if it were enabled.
- The evidence digest, server-computed weak topics and next step, validation, caching, student isolation, per-student hourly cap and Groq rate limits all apply unchanged.
- If Groq is unavailable, the card still shows the result-based priorities.

With `ADAPTIVE_PROVIDER` unset (the default), the table below applies.

| Task | Primary provider | Backup (only when explicitly configured) |
|---|---|---|
| Adaptive recommendations (`advisor`) | Gemini, after activation | Groq if `ADVISOR_GROQ_FALLBACK=true` |
| Learning plan (`personalize`), progress analysis (`analyze`) | **Gemini once activated.** Groq until then, unchanged | Groq if `ADVISOR_GROQ_FALLBACK=true`. Otherwise the existing rule-based fallback text |
| Chat tutor (`chat`) | Groq | Gemini if `GEMINI_FALLBACK_ENABLED=true` and `chat` is listed in `GEMINI_FALLBACK_TASKS` |
| Short-answer and rubric grading | Groq | Gemini if listed in `GEMINI_FALLBACK_TASKS` (Step 1); keyword grading always last |

**General rules:**
- Only one provider is called per request, unless the first one fails for an availability reason and a backup is configured.
- A valid answer is never re-asked of the other provider.
- The provider that actually answered is recorded: `provider` on results, the `GradingEvent` detail, and the Advisor report.
- Each provider has its own concurrency gate, circuit breaker, retry policy and per-minute budget:
  - **Groq:** `GROQ_MAX_CONCURRENT` 6, `GROQ_RPM_LIMIT` 28 with a grading reserve.
  - **Gemini:** `GEMINI_MAX_CONCURRENT` 2 with a queue of 5, `GEMINI_BREAKER_FAILURES` 3, `GEMINI_RPM_LIMIT` 10, and `GEMINI_FALLBACK_RPM_LIMIT` 10 for Step 1 fallbacks.

## 6. Environment settings

Defaults keep Gemini off. Secrets live in `backend/.env` and are never logged or sent to the browser.

| Setting | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY`, `GEMINI_MODEL` | (set in `.env`) | Gemini credentials and model |
| `GEMINI_ADVISOR_ENABLED` | unset (off) | **Master switch** for Gemini Adaptive Learning. Also requires `npm run verify:gemini` to have succeeded for the current model. |
| `ADVISOR_GROQ_FALLBACK` | off | Allow Groq to answer adaptive tasks when Gemini fails (labelled) |
| `ADVISOR_MAX_PER_HOUR` | 3 | New recommendations per student per hour |
| `GEMINI_RPM_LIMIT` | 10 | Gemini requests per minute for the whole server |
| `GEMINI_FALLBACK_ENABLED`, `GEMINI_FALLBACK_TASKS`, `GEMINI_FALLBACK_RPM_LIMIT`, `GEMINI_FALLBACK_MIN_MS` | off / empty / 10 / 2000 | Step 1: Gemini as backup for chat and grading |
| `GROQ_*`, `XAI_*` | unchanged | Groq |

## 7. Current limitations

1. Gemini has never been called for real. The model name and key format are unconfirmed until `verify:gemini` runs.
2. The free Gemini tier may allow Google to use the data sent. The digest has no personal data, but check the plan's terms before activation.
3. Recommendations are advice and are not validated by an instructor. Weak topics and the rule-based step are deterministic, so they are explainable.
4. "Open materials" opens the course's Materials screen. It doesn't jump to the single recommended material.
5. Recommendations are per course. There is no cross-course view.
6. Activating Gemini also moves the learning plan and progress analysis from Groq to Gemini. Their output is checked by the same parsing and rule-based fallback as before, but their wording style will differ.
