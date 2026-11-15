# Final Test pilot readiness

2026-11-11. This document covers the student instructions, the account checklist, the lab run sheet additions, the feedback template, the instructor troubleshooting guide, the emergency pause and recovery. It complements `docs/pilot/PILOT_RUN_SHEET.md` (versions A and B) and `docs/pilot/FEEDBACK_FORM.md`, and does not repeat them.

**Status:** a lab pilot **without** the Final Test (version A) can run once the run sheet's "before the session" items are done. A pilot **with** the Final Test (version B) is **not possible today**: 0 of 57 topics have published questions, and no account can verify them (`REVIEWER_AUTHORIZATION_OPTIONS.md`).

## 1. Which grading the Final Test would use (decide before version B)

| Choice | Setting | What students get | Teacher load | Prerequisites |
|---|---|---|---|---|
| **Gemini semantic grading** (recommended if the evaluation passes) | `FINAL_TEST_GRADING_PROVIDER=gemini` | marks within about 35 min at 10 RPM for 34 students; unreliable answers go to a teacher | only the review cases | Gemini verified; gold-set pass meets the targets; owner approves the setting |
| **Teacher marking only** (safe fallback) | `FINAL_TEST_GRADING_PROVIDER=review_only` | every written answer waits for a teacher; no AI | all 340 written answers | none beyond a reviewer account |
| Previous path (not recommended for the Final Test) | unset | Groq holistic score at submit; keyword fallback when the AI budget is exhausted, which under-marks correct answers (6.9% of full-mark answers got full marks in the offline baseline) | none | none |

## 2. Student instructions (read out or hand out)

1. Sign in with your own account. Never share your password, and never use someone else's computer session.
2. Open your course, then the topic the teacher names. You will see **Easy, Medium and Hard** assessments. The **Final Test** opens only after you have completed all three.
3. The Final Test has 10 questions (5 theory, 5 problem-solving) and a timer that keeps running if you refresh. Your answers are saved as you type.
4. **Stay on the test tab.** Leaving it triggers a warning, and repeated or long absences submit the test automatically.
5. Press **Submit** once. You then see "Grading in progress". **That is normal.** Results can take up to about 35 minutes when the whole class submits. You may close the page; your answers are saved and the result will be there later.
6. If a teacher needs to check an answer, you see "Waiting for a teacher". That answer is **not counted as zero**, and the attempt does not use one of your three attempts until it is confirmed.
7. The pass mark is **80%**. You have **3 attempts**, with a waiting time between them. The answer review opens according to the course rules.
8. If anything looks wrong, raise your hand and do **not** start a second attempt.

## 3. Account checklist

- [ ] Every pilot student has their own account, signs in successfully the day before, and has a working Student ID.
- [ ] No pilot student has a DEVELOPER or ADMIN role (read-only check of `UserRole`).
- [ ] **Version B only:** the chosen topic has at least 5 theory and 5 problem-solving questions verified by a reviewer **other than their author**, IN_OUTLINE and PUBLISHED (Developer console > Readiness shows "meets 5 + 5").
- [ ] **Version B, testing session:** one Final Test testing grant per student for that topic, with an expiry covering the session. The 20 grants created on 2026-11-10 (all for one student, OOP, expiring 2026-11-11 around 16:45 UTC) are **not** pilot grants; let them expire or revoke them.
- [ ] **Version B, official Final Test:** each student has completed Easy, Medium and Hard for the topic. The Final Test is locked otherwise (tested: a direct start is refused).
- [ ] A reviewer account (DEVELOPER, not the questions' author) is available during the session and the day after, for "Waiting for a teacher" cases.
- [ ] A fresh backup and restore-check was taken that day (`BACKUP_AND_RECOVERY_READINESS.md`).

## 4. Run sheet additions for version B

| When | Action | Who |
|---|---|---|
| 1 day before | Dry run with one test student through the whole Final Test, including the result screen | Developer |
| 30 min before | Backend up and `GET /api/health` OK. Grading setting as decided in section 1. Developer console > Readiness shows the topic at 5 + 5 | Developer |
| Start | Students start the Final Test (simultaneous starts are fine: 34 at once tested) | Students |
| End of time | **Stagger submissions in two waves** of about 17, around 10 minutes apart (halves the longest grading wait at 10 RPM) | Instructor |
| After submit | Watch Developer console > Final Test reviews; resolve "Waiting for a teacher" cases | Reviewer |
| Next day | Confirm every attempt is `completed` (none left in `grading` or `pending_review`); collect feedback | Developer |

## 5. Instructor troubleshooting guide

| Symptom | Likely cause | Action |
|---|---|---|
| "Final Test is locked" | Easy / Medium / Hard not all completed, or no testing grant | Check the topic page; for testing, check the grant in Developer console > Testing |
| "There are not enough eligible questions" | The topic has no published questions | Not fixable during the session; switch to version A |
| "Grading in progress" for a long time | Normal at 10 RPM (about 34 min for 34 students); the screen shows answers ahead and an estimate | Wait. If the number ahead does not go down for 5 minutes, see "grading stalled" |
| Grading stalled (number ahead not moving) | Provider outage or quota exhausted | After 5 min without progress, answers older than 30 min go to a teacher automatically; consider the emergency pause (section 6) |
| "Waiting for a teacher" | Low confidence, no evidence, possible injection, provider failure, or a timeout | The reviewer resolves it in Developer console > Final Test reviews. It is never zero. |
| Student closed the page | Answers are saved | The student signs in again; the attempt or result is there |
| Timer looks wrong after refresh | The deadline is set by the server; the page re-syncs | Refresh once; if it is still wrong, note it as a bug |
| Auto-submitted early | Tab left too long or too often | Expected behaviour; note it in the feedback |
| Two attempts for one student | Should not happen (tested) | Stop condition: note the attempt ids and tell the Developer |

## 6. Emergency pause and recovery

- **Pause AI grading (no data lost):** set `FINAL_TEST_GRADING_PROVIDER=review_only` in `backend/.env` and restart the backend. Queued answers move to teacher review, and new submissions go straight to review. This is an environment change and needs the owner's approval, unless it was pre-approved as the pilot's emergency step.
- **Stop new Final Tests:** archive the topic's published questions. New starts then see "not enough eligible questions". Attempts already started keep their questions.
- **Backend crash:** restart it. In-progress attempts resume with the server-side timer, and queued answers are picked up again after their lease (90 s); each answer is graded exactly once (tested).
- **Database problem:** follow `BACKUP_AND_RECOVERY_READINESS.md` section 3.1 (restore into a new database and switch `DATABASE_URL`; never restore in place).

## 7. Feedback template additions (append to `docs/pilot/FEEDBACK_FORM.md` for version B)

- Did you understand that "Grading in progress" was normal? (yes / no / not sure)
- How long did you wait for your Final Test result? (under 5 min / 5 to 15 / 15 to 35 / longer / I left)
- Did the marks for your written answers feel fair? (1 to 5) Which question felt unfair, and why?
- Was any question unclear or outside what was taught? (question number and reason)
- Was the time enough? (too short / right / too long)

## 8. Workflow validation (evidence; all mocks or `minova_test`)

| Step | Evidence |
|---|---|
| Login, wrong password, double-submit guard | `tests/v2/studentPortalBrowser.minovaTest.ts` |
| Easy / Medium / Hard visible; thresholds Easy 80%, Medium 85% | `tests/assessmentReview.test.ts`, `tests/v2/finalTestBrowser.minovaTest.ts` |
| Final Test locked until unlocked; a direct start refused | `tests/finalTestGrading.test.ts` (LOCKED), `tests/topicExam.test.ts` |
| Start, timer, autosave, refresh, tab warnings | `tests/topicExam.test.ts`, `tests/topicFinalTest.test.ts`, `tests/assessmentTiming.test.ts`, `tests/topicExamUi.test.ts` |
| Submit, queue, pending screen, result, analysis, recommendations | `tests/finalTestGrading.test.ts`, `tests/v2/finalTestGradingBrowser.minovaTest.ts` |
| Teacher review, self-review refused, audit | `tests/finalTestGrading.test.ts` |
| Attempts (3), cooldown, review gating | `tests/topicExam.test.ts`, `tests/examSelection.test.ts` |
| No cross-topic leakage | `tests/finalTestGrading.test.ts` (NO CROSS-TOPIC LEAKAGE) |
| Student isolation (34 students) | `tests/finalTestGrading.test.ts` (PILOT) |
| Final Test pass mark still 80% | `tests/finalTestGrading.test.ts` (THRESHOLD) |
| No course-wide Final Test in the Student Portal | the portal never renders the course exam card (`window.__COURSE_EXAM_CARD__` is not set); see the open point below |

**Open point (needs a decision):** in `studyguard`, `COURSE_EXAM_V2_ENABLED=true` and the **OOP** course exam config is `enabled=true`. The portal hides it, but the course-exam API would let a student who has completed every OOP topic start a course-wide exam by a direct API call. There are 0 course-exam attempts today. Closing this means either setting that config to disabled (a data change in `studyguard`), or a server guard on the student start route (a behaviour change). Both need approval.
