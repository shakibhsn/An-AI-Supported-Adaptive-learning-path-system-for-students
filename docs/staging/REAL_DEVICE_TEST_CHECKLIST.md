# Real-device test checklist (staging)

**This must be done by a person holding a physical phone.** Nothing in this file can be done by the automated browsers: those only *emulate* a phone (touch, small screen, pixel ratio). Mark each line Pass / Fail / N/A and write what you saw. Please fill in the device table first.

| | Android | iPhone |
|---|---|---|
| Device model | | |
| OS version | | |
| Browser and version (Chrome / Safari / other) | | |
| Network | same Wi-Fi as the staging computer | same Wi-Fi |
| Date / tester | | |

Address: `http://<staging-computer-ip>:4300/` (printed by `startStaging.ts`). Logins: `staging/run/CREDENTIALS.local.json`.
Android: use `android.tester@staging.test` (and `student3@staging.test` for the new-student flow). iPhone: use `iphone.tester@staging.test` (new student) and `tablet.tester@staging.test` if you want the unlocked Final Test.
No real student data is involved; use test accounts only.

## A. Login and navigation
- [ ] The page loads without a blank screen; the LearnSight logo is sharp.
- [ ] Log in with a wrong password: a clear error. Log in correctly: you reach the dashboard (or the welcome page for a new student).
- [ ] Open the menu button: the drawer opens, every item is tappable, it closes after choosing an item and with the close button.
- [ ] Refresh the page on a screen other than the dashboard: you stay on that screen and stay signed in.
- [ ] Rotate the phone: nothing is cut off, no sideways scrolling.
- [ ] Log out and log in again.

## B. Dashboard and learning materials
- [ ] Dashboard: cards readable, no overlapping text, buttons at least thumb size, no sideways scroll.
- [ ] Courses: the new-student account lists no course as "mine" and offers "Available courses"; adding a course moves it into My courses.
- [ ] Learning Materials: open a topic, play the sample video (it needs internet on the phone), pause it, switch the Current Topic.
- [ ] Mark a reading as complete.

## C. AI assistant interface (no real AI is connected)
- [ ] The floating "Ask AI" button is reachable and does not cover important buttons.
- [ ] The panel opens, the keyboard appears when you tap the message box, you can type and send.
- [ ] A graceful "AI is not available" style reply appears; no crash, no endless spinner.

## D. Practice and assessments
- [ ] Practice: answer questions by tapping; the feedback appears; Next works; the layout stays stable.
- [ ] Assessments: open Linked List levels; start Easy; answer by tapping; submit; see the result and review.
- [ ] Diagnostic (new-student account): complete the first-time setup (welcome, choose courses, diagnostic); the sidebar/menu is hidden during setup and Logout is available.

## E. Final Test (Linked List, test questions)
- [ ] Use an account with progress (`android.tester` or `tablet.tester`). The Final Test card is below the Easy/Medium/Hard levels.
- [ ] Start: the timer is visible and counts down; type a written answer with the on-screen keyboard; the "saved" state updates.
- [ ] Pull-to-refresh or reload: your answers and the remaining time are still there.
- [ ] Switch to another app and come back (first time): a warning dialog appears. (Do NOT do it a second time unless you want the exam to submit.)
- [ ] Submit and read the result; open the review if it is available.
- [ ] Code blocks in questions are readable and can be scrolled sideways inside their box without moving the whole page.

## F. StudyGuard (study-time tracking)
- [ ] Open Learning Materials or a practice session, stay about 1 minute with the screen on, then lock the screen or switch app for 30 seconds, come back, then leave the page.
- [ ] Afterwards open Profile (Learning Time Summary): a small amount of study time appears and it does not include the minutes the app was in the background. (The Developer can also check the activity rows in the staging database.)
- [ ] Close the tab while on a material and reopen later: no error, no frozen timer.

## G. Layout, touch and compatibility
- [ ] Text is readable without zooming; no text is cut off in light or dark mode (toggle the moon/sun button).
- [ ] Tapping targets: buttons and links are easy to hit; no double-tap zoom is needed.
- [ ] Scrolling is smooth; the top bar stays; the floating button does not jump.
- [ ] Anything that looks wrong: take a screenshot and note the screen name.

## Report back
Send the filled table, the Pass/Fail marks, notes and screenshots. A failure on a real device is **not** hidden by the automated results: I will treat it as a defect, reproduce it, and report it separately.
