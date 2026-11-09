/**
 * Unit tests for the timed-assessment rules (pure functions: no database, no network, no real clock).
 * Run: npx tsx tests/assessmentTiming.test.ts   (part of `npm test`)
 */
import {
  TIMING_DEFAULTS, timingConfig, timedAssessmentEnabled, remainingMs, saveWindow, mayAcceptSave, isFinalisableAfterDeadline,
  onTabHidden, onWarningChoice, savesBlockedByWarning, normalizeWarningState, normalizeSubmitReason, normalizeResultPayload, isAnsweredEntry, countSavedAnswers, validateAnswerInput, summarizeResults,
} from '../src/services/assessmentTiming.service';
import { nowMs, setClockForTests } from '../src/utils/clock';
import { ASSESSMENT_CONFIG } from '../src/services/assessment.service';

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}

// --- configuration -----------------------------------------------------------------------------------------------
for (const k of ['ASSESSMENT_TIME_EASY_SECONDS', 'ASSESSMENT_TIME_MEDIUM_SECONDS', 'ASSESSMENT_TIME_HARD_SECONDS', 'ASSESSMENT_GRACE_MS', 'TIMED_ASSESSMENT_ENABLED']) delete process.env[k];
let c = timingConfig();
check(c.timeLimitSeconds.EASY === 900 && c.timeLimitSeconds.MEDIUM === 1200 && c.timeLimitSeconds.HARD === 1800, 'default limits: Easy 15, Medium 20, Hard 30 minutes');
check(c.graceMs === 5000, 'default latency grace is 5 s');
check(!('hiddenLimitMs' in c) && !('hiddenJitterMs' in c), 'the old 10-second hidden-page rule and its allowance are gone from the configuration');
process.env.ASSESSMENT_TIME_EASY_SECONDS = '60';
c = timingConfig();
check(c.timeLimitSeconds.EASY === 60 && c.timeLimitSeconds.HARD === 1800, 'limits are configurable from the backend environment (not hardcoded in the page)');
process.env.ASSESSMENT_TIME_EASY_SECONDS = 'banana';
check(timingConfig().timeLimitSeconds.EASY === 900, 'a malformed override falls back to the default instead of breaking exams');
delete process.env.ASSESSMENT_TIME_EASY_SECONDS;
check(timedAssessmentEnabled() === false, 'Topic Assessments are never timed');
process.env.TIMED_ASSESSMENT_ENABLED = 'true';
check(timedAssessmentEnabled() === false, 'the old TIMED_ASSESSMENT_ENABLED flag is ignored: Topic Assessments stay untimed (the timer now belongs to the Full Topic Exam only)');
delete process.env.TIMED_ASSESSMENT_ENABLED;
check(ASSESSMENT_CONFIG.QUESTIONS_PER_ASSESSMENT === 10 && ASSESSMENT_CONFIG.TYPE_MIX.MCQ === 6 && ASSESSMENT_CONFIG.TYPE_MIX.SHORT_ANSWER === 2 && ASSESSMENT_CONFIG.TYPE_MIX.PROBLEM_SOLVING === 2 && ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD === 80 && ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD === 85, 'assessment structure and pass thresholds are unchanged (10 = 6+2+2, 80 / 85)');

// --- clock ---------------------------------------------------------------------------------------------------------
const real = Date.now();
check(Math.abs(nowMs() - real) < 50, 'the clock is the real server clock by default');
setClockForTests(() => 1_000_000);
check(nowMs() === 1_000_000, 'tests can install a fake clock');
setClockForTests(null);
check(Math.abs(nowMs() - Date.now()) < 50, 'and restore the real one');

// --- deadline / grace ------------------------------------------------------------------------------------------------
const D = 1_000_000;
check(remainingMs(D, D - 1500) === 1500 && remainingMs(D, D) === 0 && remainingMs(D, D + 9999) === 0, 'remaining time counts down to 0 and never goes negative');
check(saveWindow(D, D - 1, 5000) === 'open' && saveWindow(D, D, 5000) === 'open' && saveWindow(D, D + 1, 5000) === 'grace' && saveWindow(D, D + 5000, 5000) === 'grace' && saveWindow(D, D + 5001, 5000) === 'closed', 'windows: open until the deadline, grace for 5 s, then closed');
check(mayAcceptSave(D, D - 1, 5000) === true, 'a save before the deadline is accepted');
check(mayAcceptSave(D, D + 2000, 5000) === false, 'a save in the grace window WITHOUT proof it was made in time is refused (grace is not extra exam time)');
check(mayAcceptSave(D, D + 2000, 5000, D - 500) === true, 'a save in the grace window is accepted only when the answer was made at or before the deadline');
check(mayAcceptSave(D, D + 2000, 5000, D + 1) === false, 'an answer claimed AFTER the deadline is refused even inside the grace window');
check(mayAcceptSave(D, D + 2000, 5000, D + 99999) === false, 'an answer claimed in the future is refused');
check(mayAcceptSave(D, D + 2000, 5000, Number.NaN) === false && mayAcceptSave(D, D + 2000, 5000, null) === false, 'garbage / missing timestamps do not buy grace time');
check(mayAcceptSave(D, D + 5001, 5000, D - 10) === false, 'after the grace window nothing is accepted');
check(isFinalisableAfterDeadline(D, D + 4999, 5000) === false && isFinalisableAfterDeadline(D, D + 5000, 5000) === true, 'the server finalises on its own only after deadline + grace (so in-flight saves can land)');

// --- tab switching: first leave => dialog on return; second leave => immediate submission ---------------------------
const noSwitches = { count: 0, warningState: 'NONE' as const };
const first = onTabHidden(noSwitches);
check(first.count === 1 && first.warningState === 'PENDING' && first.action === 'WARN_ON_RETURN', 'first time the tab is left: counted, warning becomes PENDING, nothing is submitted');
const secondAfterYes = onTabHidden({ count: 1, warningState: 'ACCEPTED' });
check(secondAfterYes.count === 2 && secondAfterYes.action === 'SUBMIT', 'leaving again after choosing YES: submit immediately');
const secondBeforeAnswer = onTabHidden({ count: 1, warningState: 'PENDING' });
check(secondBeforeAnswer.count === 2 && secondBeforeAnswer.action === 'SUBMIT', 'leaving again before answering the dialog also submits immediately');
check(onTabHidden({ count: 5, warningState: 'ACCEPTED' }).action === 'SUBMIT', 'every later leave submits (never a second dialog)');
check(onTabHidden(noSwitches).action === 'WARN_ON_RETURN' && noSwitches.count === 0, 'the rule is a pure function: it does not mutate the stored state');
check(JSON.stringify(Object.keys(first).sort()) === JSON.stringify(['action', 'count', 'warningState']), 'the decision depends on stored state only (no durations, clocks or timers)');

const yes = onWarningChoice({ count: 1, warningState: 'PENDING' }, 'CONTINUE');
check(yes.ok && yes.warningState === 'ACCEPTED' && yes.action === 'CONTINUE_EXAM', 'YES while pending: ACCEPTED, exam continues');
const no = onWarningChoice({ count: 1, warningState: 'PENDING' }, 'SUBMIT');
check(no.ok && no.warningState === 'DECLINED' && no.action === 'SUBMIT_DECLINED', 'NO while pending: DECLINED, submit now');
check(!onWarningChoice(noSwitches, 'CONTINUE').ok && !onWarningChoice({ count: 1, warningState: 'ACCEPTED' }, 'SUBMIT').ok, 'an answer with no pending dialog is rejected (cannot be used to reset or skip state)');
const bad = onWarningChoice({ count: 1, warningState: 'PENDING' }, 'maybe');
check(!bad.ok && bad.reason === 'INVALID_CHOICE', 'an unknown choice is rejected');

const shown = new Date();
check(savesBlockedByWarning('PENDING', shown) === true, 'answer saves are blocked while the dialog is on screen and unanswered');
check(savesBlockedByWarning('PENDING', null) === false, 'answers typed just before leaving (dialog not shown yet) are still accepted');
check(savesBlockedByWarning('ACCEPTED', shown) === false && savesBlockedByWarning('NONE', null) === false, 'saves are allowed after YES and when no warning exists');
check(normalizeWarningState('PENDING') === 'PENDING' && normalizeWarningState('garbage') === 'NONE' && normalizeWarningState(undefined) === 'NONE', 'unknown stored warning values fall back to NONE');

// --- reason names + compatibility ---
check(normalizeSubmitReason('AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED') === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', 'the decline reason AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED is recognised');
check(normalizeSubmitReason('AUTO_SUBMITTED_TAB_SWITCH') === 'AUTO_SUBMITTED_TAB_SWITCH' && normalizeSubmitReason('AUTO_SUBMITTED_TIMEOUT') === 'AUTO_SUBMITTED_TIMEOUT' && normalizeSubmitReason('MANUAL') === 'MANUAL' && normalizeSubmitReason('EXPIRED_EMPTY') === 'EXPIRED_EMPTY', 'the four current reason values are recognised');
check(normalizeSubmitReason('HIDDEN_TIMEOUT') === 'AUTO_SUBMITTED_TAB_SWITCH' && normalizeSubmitReason('TIMEOUT') === 'AUTO_SUBMITTED_TIMEOUT', 'pre-rename values map to the new names (history keeps its meaning)');
check(normalizeSubmitReason('nonsense') === null && normalizeSubmitReason(undefined) === null && normalizeSubmitReason(42) === null, 'unknown / missing values are not invented into a reason');
const np = normalizeResultPayload({ submitReason: 'TIMEOUT', score: 3 });
check(np.submitReason === 'AUTO_SUBMITTED_TIMEOUT' && np.score === 3, 'a stored result payload is normalised without touching other fields');
const orig = { submitReason: 'HIDDEN_TIMEOUT' };
normalizeResultPayload(orig);
check(orig.submitReason === 'HIDDEN_TIMEOUT', 'normalising never mutates the stored object');

// --- answers ------------------------------------------------------------------------------------------------------------
check(isAnsweredEntry({ selectedAnswer: 'B' }) && isAnsweredEntry({ answerText: 'x' }) && !isAnsweredEntry({ answerText: '   ' }) && !isAnsweredEntry({ selectedAnswer: '' }) && !isAnsweredEntry(null), 'what counts as an answered question');
check(countSavedAnswers({ a: { selectedAnswer: 'A', savedAt: 'x' }, b: { answerText: ' ', savedAt: 'x' } }) === 1, 'blank text is not counted as saved');
const mcq = { id: 'q1', questionType: 'MCQ', options: [{ letter: 'A' }, { letter: 'B' }, { letter: 'C' }, { letter: 'D' }] };
const sa = { id: 'q2', questionType: 'SHORT_ANSWER' };
check(JSON.stringify(validateAnswerInput(mcq, { selectedAnswer: 'b' })) === JSON.stringify({ ok: true, entry: { selectedAnswer: 'B' } }), 'MCQ letter is normalised');
check(validateAnswerInput(mcq, { selectedAnswer: 'Z' }).ok === false, 'MCQ letter outside the served options is rejected');
check(validateAnswerInput(mcq, { answerText: 'x' }).ok === false && validateAnswerInput(sa, { selectedAnswer: 'A' }).ok === false, 'answer kind must match the question type');
check(validateAnswerInput(undefined, { selectedAnswer: 'A' }).ok === false, 'a question that is not in the attempt is rejected');
check((validateAnswerInput(mcq, {}) as { entry: unknown }).entry === null && (validateAnswerInput(sa, { answerText: '  ' }) as { entry: unknown }).entry === null, 'empty input clears the answer');
check(validateAnswerInput(sa, { answerText: 'x'.repeat(TIMING_DEFAULTS.MAX_TEXT_ANSWER_CHARS + 1) }).ok === false, 'over-long text is rejected');
check(validateAnswerInput(sa, { answerText: 12 as never }).ok === false, 'non-string text is rejected');

// --- partial-result summary ----------------------------------------------------------------------------------------------
const served = [
  { id: 'm1', questionType: 'MCQ', maxScore: 1 }, { id: 'm2', questionType: 'MCQ', maxScore: 1 }, { id: 'm3', questionType: 'MCQ', maxScore: 1 },
  { id: 's1', questionType: 'SHORT_ANSWER', maxScore: 2 }, { id: 'p1', questionType: 'PROBLEM_SOLVING', maxScore: 2 },
];
const results: Record<string, any> = {
  m1: { selectedAnswer: 'A', isCorrect: true, earned: 1, maxScore: 1 },
  m2: { selectedAnswer: 'B', isCorrect: false, earned: 0, maxScore: 1 },
  m3: { selectedAnswer: null, isCorrect: false, earned: 0, maxScore: 1 },
  s1: { answerText: 'node pointer', earned: 1, maxScore: 2, source: 'fallback' },
  p1: { answerText: '', earned: 0, maxScore: 2, source: 'fallback' },
};
const s = summarizeResults(served, results);
check(s.totalQuestions === 5 && s.answeredCount === 3 && s.unansweredCount === 2, 'answered / unanswered counts', JSON.stringify(s));
check(s.correctCount === 1 && s.incorrectCount === 2, 'correct = full marks; incorrect = answered but not full marks', JSON.stringify(s));
check(s.attemptedEarned === 2 && s.attemptedPossible === 4 && s.attemptedAccuracy === 50, 'attempted accuracy uses ONLY answered questions (2 of 4 marks = 50%), no marks invented for blanks', JSON.stringify(s));
check(s.isProvisional === true, 'a keyword-fallback short answer makes the result provisional');
const none = summarizeResults(served, {});
check(none.answeredCount === 0 && none.unansweredCount === 5 && none.attemptedAccuracy === null && none.isProvisional === false, 'no answers: accuracy is null (not 0%), nothing provisional');
const allLlm = summarizeResults(served, { m1: results.m1, s1: { answerText: 'x', earned: 2, maxScore: 2, source: 'llm' } });
check(allLlm.isProvisional === false && allLlm.correctCount === 2, 'AI-graded answers are not provisional');

console.log(`\n${passed} passed, ${failed} failed (assessment timing rules)`);
process.exit(failed > 0 ? 1 : 0);
