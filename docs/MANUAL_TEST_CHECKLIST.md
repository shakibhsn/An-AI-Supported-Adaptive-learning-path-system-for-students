# Manual test checklist: real phone, Microsoft Edge, YouTube player

Prepared 2026-11-17. **None of the tests below has been performed.** Everything in this repository was tested in headless Chromium (desktop and phone-sized viewports), and Firefox and WebKit only loaded the login page. This sheet exists so those gaps are closed by a person with the real device or browser. Fill in the result columns; until a row says PASS with a date and a name, treat it as NOT TESTED.

| Area | Status today |
|---|---|
| Real phone (Android and iPhone) | **NOT TESTED** |
| Microsoft Edge | **NOT TESTED** |
| YouTube iframe under the Content-Security-Policy, over the real internet | **NOT TESTED** |
| Firefox, Safari/WebKit beyond the login page | **NOT TESTED** (login page only, headless) |

## A. Real phone (do it on at least one Android and one iPhone)

**Setup.** Phone and PC on the same Wi-Fi. Find the PC's address (`ipconfig`, the IPv4 of the Wi-Fi adapter), allow Node through the Windows firewall on *private* networks only, then open `http://<PC-address>:4000` on the phone. Use a synthetic student account, never a real student.

| # | Check | Expected | Result / date / tester |
|---|---|---|---|
| A1 | Open the login page | Logo, form and "Log In / Sign Up" fit the screen; no sideways scrolling | |
| A2 | Log in | Dashboard opens; greeting and "My Courses" cards visible | |
| A3 | Course cards (dashboard and My Courses) | One column; title, status badge, progress panel and **View Course** button fully visible; nothing cut off | |
| A4 | Rotate to landscape and back | Layout adapts; no overlapping | |
| A5 | **AI assistant** (the floating "Ask AI") | Panel opens; the **question box is visible without scrolling**; the close button works; the keyboard does not hide the question box | |
| A6 | Ask the assistant a question | A reply or the clear "temporarily unavailable" message appears | |
| A7 | Materials: open a topic, a video and an article | Cards are tappable; the external link opens | |
| A8 | Start an Easy assessment, answer MCQ and a written answer, submit | Result page shows; if the AI is unavailable it says "Provisional" with **Re-check marking** | |
| A9 | Final Test (a topic that has one) | Timer visible; answers save; submitting works; the result page is readable | |
| A10 | Study plan | Opens with a "Generate my study plan" button (no automatic AI request) | |
| A11 | Dark mode toggle | All text readable | |
| A12 | Log out, then try the browser Back button | Login page; the app does not show student data | |
| A13 | Keep the page open and idle for 6+ minutes, then tap | StudyGuard idle: study time did not keep growing while idle | |

## B. Microsoft Edge (desktop)

Repeat the whole student flow from section A at desktop size, plus:

| # | Check | Expected | Result / date / tester |
|---|---|---|---|
| B1 | Login, dashboard, My Courses, Course page, Materials, Progress, Profile | All render correctly; no console errors (F12 → Console) | |
| B2 | Developer console (developer account) | Sections open; tables readable | |
| B3 | Assessments: Easy → result → review; Final Test start and submit | Same behaviour as Chrome | |
| B4 | F12 → Console: look for "Content Security Policy" messages on every page | None | |
| B5 | Print preview of a result page | Readable (nice to have) | |

## C. YouTube player (needs the real internet; Content-Security-Policy is active on the React page)

Use a topic whose material is a YouTube video or playlist (the Materials page).

| # | Check | Expected | Result / date / tester |
|---|---|---|---|
| C1 | Open a YouTube material | The embedded player loads and plays. F12 → Console shows **no** "Refused to load ... Content Security Policy" error | |
| C2 | If something is blocked | Note the exact blocked host from the console; it is added to `CSP_EXTRA_FRAME` / `CSP_EXTRA_CONNECT` (see `.env.example`), or report it | |
| C3 | StudyGuard while the video plays | The "Learning" timer runs only while the video plays; it shows "Paused" when you pause | |
| C4 | Switch to another browser tab for 30 s and return | Timer paused while hidden, resumes on return | |
| C5 | Video that cannot be embedded (the owner disabled embedding) | The existing fallback link to open it on YouTube is shown | |
| C6 | Open an external article and come back | Return works; the external open is recorded without a duration | |
| C7 | School/campus network | Check that YouTube is reachable; if it is blocked there, students see the fallback link | |

## D. Firefox and Safari (nice to have)

Login, dashboard and one assessment in each. Record the browser version.

## How to record a failure

Browser or phone model and OS version, the page address, what you did, a screenshot, and the console error text (desktop F12). A failure that is only in one browser should be reported to the project owner with that detail; do not guess a cause.
