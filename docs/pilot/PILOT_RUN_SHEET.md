# Pilot run sheet (DRAFT)

2026-11-10. A draft for the owner to edit. **Nothing here was run, and nothing was created.** Fields marked `[ ]` are filled in by the owner.

**Two versions of the session:**
- **Version A: without the Final Test.** Ready with limitations once the "before the session" items are done.
- **Version B: with the Final Test.** Not possible until a topic's questions are verified and published (the bank is empty today). Steps marked **B only**.

> **Version B for a 30 to 34 student lab (2026-11-11):** the grading choice, student instructions, account checklist, two-wave submission plan, instructor troubleshooting guide, emergency pause and feedback additions are in `docs/topic-exam/FINAL_TEST_PILOT_READINESS.md`. With Gemini grading on (`FINAL_TEST_GRADING_PROVIDER=gemini`) the Final Test never falls back to keyword grading; the keyword note below applies to Easy/Medium/Hard and to the Final Test only when that setting is unset.

Supervisor: `[ ]`   Date and room: `[ ]`   Students (pilot codes P1 to P5): `[ ]`   Course and topic used: `[ ]`

## 1. Before the session

### Owner approvals (none has been given yet)
- [ ] Fresh `studyguard` backup and restore-check (procedure: `docs/PRE_TESTING_CLOSURE.md` section 4).
- [ ] Session lifetime shortened for the pilot (`JWT_EXPIRES_IN=12h`, then restart the backend).
- [ ] Real Groq usage during the session (tutor chat, Adaptive Learning, grading). The app limits itself to 28 Groq requests per minute across everything.

### Checks anyone can do (read-only)
- [ ] Backend answers on port 4000 and the page loads on port 3000 (or the single-tunnel setup with `SERVE_FRONTEND=true` and `TRUST_PROXY=1`).
- [ ] Open the page on the room's network. Tailwind is compiled into the page and needs no internet. **Google Fonts and the YouTube player are still loaded from the internet:** if blocked, the page uses system fonts and the video shows an "Open on YouTube" link. Test on the actual network the day before.
- [ ] The audit script reports 13 migrations applied, 0 failed, and 0 official attempts by developers.
- [ ] Only the owner's computer is logged in as the Developer.

### Accounts
- [ ] Each student registers with their own university email, or the owner decides otherwise (accounts are not created by the assistant).
- [ ] Nobody shares an account. Each student chooses their own password.
- [ ] Confirm each student sees the right course, and that none has a role attached.
- [ ] **B only:** a Developer creates one Final Test testing grant per student for the chosen topic, with an expiry that covers the session. Check each grant belongs to the right student.

### Dry run with one test student (the day before)
Follow section 2 with a single student. Fix anything that fails before inviting five.

## 2. The session (about 90 minutes)

| Time | Student does | Supervisor checks |
|---|---|---|
| 0:00 (10 min) | Log in, open the course page. **Adaptive Learning card:** a student with no results sees a message asking for the diagnostic, an Easy assessment or 5 practice answers. This is expected. | The card shows the message, not an error. The page is styled. |
| 0:10 (20 min) | Open **Learning materials** and study (the StudyGuard timer runs). Ask the **tutor** one question. | The timer counts. The tutor answers (note how long it takes). **Do not let all five ask at the same moment.** |
| 0:30 (25 min) | Take the **Easy assessment** for the chosen topic, then review the answers. **Stagger the submissions at least 30 seconds apart:** the assessment pool contains written-answer questions, and those use the same AI grader (see the grading note below). | The result and review open. No error banner. Note any answer whose feedback says it was scored by keyword match. |
| 0:55 (5 min) | **Reload the Adaptive Learning card.** It now has evidence and may show a recommendation. A recommended material should open with **Open material**. | A recommendation appears, or a plain "unavailable" message with the server's result-based hints. Each new recommendation is a real Groq call (at most 3 per student per hour). |
| 1:00 (20 min) | **B only: Final Test (testing session).** Timer persists on refresh. **Stagger the starts so submissions are at least 30 seconds apart.** | Timer correct. Autosave works. See the grading note below. |
| 1:20 (10 min) | Fill in the feedback form (`FEEDBACK_FORM.md`). | |

### Why staggered submissions matter (Easy/Medium/Hard and the Final Test)
With the default limits, only about 21 written answers per minute can be AI-graded. If five students submit at the same moment (the model used a 10-answer test), about 29 of 50 answers fall back to **keyword grading, which marks correct answers far too low** (measured offline on the Final Test draft rubrics: about 13% for fully correct answers; the practice questions' concepts were not measured). Submissions at least 30 seconds apart were all AI-graded in the model. **Treat any written-answer result in this pilot as provisional**, and a Final Test result especially. A keyword-graded answer says so in its feedback and is tagged `provider: keyword` in the stored result. Check the tags afterwards (section 4).

## 3. While it runs
- Keep the **server log** visible. Watch for `ai.fallback`, `busy`, `circuit_open`, 429 or 503.
- Keep the **Developer monitor** open (**B only**): it shows each testing session's state.
- Keep the owner's phone or notes for the bug report (section 5).

### Stop conditions (P1: stop the session and fix before continuing)
- A student's answers were lost, or a score is clearly wrong.
- A student can see another student's data.
- A student cannot log in.
- The backend is down or returns server errors for more than a minute.

### Not a stop condition (note and continue)
- A slow tutor reply, an "AI unavailable" message, or a keyword-graded answer (record the time and the student code).

## 4. After the session
- [ ] Run the read-only audit script and confirm: no official attempts by developers, no attempts stuck in progress, nothing completed without a score.
- [ ] List the answers whose stored provider is `keyword` (Easy/Medium/Hard and, in version B, the Final Test), and tell those students their score is provisional.
- [ ] Collect the feedback forms and the bug reports.
- [ ] Take a note of any expired grants. Do not extend or revoke them without deciding to.
- [ ] Log everyone out. Clear the browser data on shared computers.
- [ ] Decide what to fix before the next session.

## 5. Bug report (one per issue)

Time: ___  Student code: ___  Screen: ___  What was done: ___  What happened: ___  What was expected: ___  Screenshot: ___  Device and browser: ___

| Severity | Meaning | Action |
|---|---|---|
| P1 | Lost answers, wrong score, access to others' data, cannot log in | Stop; fix before continuing |
| P2 | Feature broken with a workaround | Fix before the next session |
| P3 | Cosmetic or wording | Batch |

## 6. Known limitations to tell students
- This is a test of the system, not an assessment that counts.
- The AI tutor and recommendations may occasionally be unavailable.
- The page is being redesigned. Looks will change.
- Passwords are your own. Tell the supervisor if you forget it.
