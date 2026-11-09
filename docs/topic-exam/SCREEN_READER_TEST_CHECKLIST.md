# Screen-reader test checklist (manual - not yet performed)

No real screen reader was available to the automated work. The automated audit (`backend/tests/v2/courseExamA11y.test.ts`) proves names, roles, contrast, focus trap, and live-region presence, **not** how a screen reader actually announces them. Run this once with NVDA (Windows, Firefox/Chrome) and once with VoiceOver (macOS/iOS Safari) before supervised student testing.

For each item record: Pass / Fail / note.

## Student - Course Final Exam
1. Assessments screen: the "Course Final Exam" card is announced with its state (Locked / Available / In progress / Grading / Passed) and the prerequisite list is read as a list.
2. Start: the instructions are readable; the checkbox "I have read the exam instructions" is announced with its label; "Begin exam" is announced as disabled until ticked.
3. Exam view: the Practice/Testing banner (if any) is announced (role=status). The timer is not read every second; at 10, 5 and 1 minute remaining "N minutes remaining" is announced once.
4. Question navigation: each chip is read as "Question N, answered / not answered", the current one as current. Previous/Next work with Enter/Space.
5. Answer box: announced as "Your answer"; typing does not trigger noisy announcements; the save status ("All answers saved" / "Not saved - will retry") is announced politely.
6. Submit dialog: on open, the title "Submit the exam?" and the answered count are read; Tab cycles only inside; Escape closes; focus returns to "Submit exam".
7. Tab-switch warning (alertdialog): announced immediately on return; Escape does NOT close it; both buttons reachable.
8. Offline / session-expired messages are announced (error text in the dialog or save status).
9. Grading view: progress text is announced when it changes; result view: percentage, Passed/Not passed (or "Not counted" for testing/practice) read in order.
10. Review: each question's marks and feedback read in order.

## Student - Testing sessions (Easy/Medium/Hard and course exam)
11. The "Testing session ... Not counted" label is announced before the Start button.
12. In-session view and result view are labelled "testing" and never say Passed/Not passed.

## Developer tools
13. Tab strip: the active tab is announced as pressed; switching tabs announces the new pane heading or table.
14. Question bank / verification queue tables: column headers are associated with cells.
15. Grant form: every field has its label read (email, session type, days, sessions, questions, topic, level, reason).
16. Revoke / History / Practice run buttons are announced with their purpose.

## Cross-cutting
17. Dark mode on: all of the above remain readable at 200% zoom and at 320 px width.
18. Keyboard only (no mouse): the whole exam can be completed, including dialogs.

## Known limits of the automated audit
- Contrast is computed from CSS colours; the audit asserts that no text in these screens sits on a gradient/image (so none had to be skipped), but it does not cover the page header outside the exam screens.
- Touch targets are checked at 24x24 px minimum (WCAG 2.2 AA), not the stricter 44x44 px recommendation.
