/**
 * Assessment answer REVIEW (GET /api/assessment-attempts/:id/review): per-question submitted answer, correct answer, status,
 * explanation / key points - for Easy, Medium and Hard, MCQ / Short Answer / Problem-Application, answered and unanswered.
 * Proves the review is read-only (scores, mastery, attempts and unlock state do not move), is refused before submission, is
 * owner-only, repeatable, and invents nothing where the bank has no explanation / worked solution.
 * Real Express app + real `minova_test` PostgreSQL; the timed feature is OFF (the plain hub). AI marking falls back to keywords.
 *
 * Run: npm run test:review
 */
import './integration/testEnv';
import './helpers/mockGradingProvider';   // AI marking is mocked (a keyword estimate is only provisional now)
import http from 'http';
import type { AddressInfo } from 'net';
delete process.env.TIMED_ASSESSMENT_ENABLED;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const RV = require('../src/services/assessmentReview.service') as typeof import('../src/services/assessmentReview.service');

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(cond: boolean, label: string, extra = '') { if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); } }
console.log = () => undefined;
console.error = () => undefined;

// ---------------- pure rules (no database) ----------------
{
  const served = [
    { id: 'm1', questionType: 'MCQ', question: 'Q1', subtopic: 'S', options: [{ letter: 'A', text: 'one' }, { letter: 'B', text: 'two' }], correctAnswer: 'B', maxScore: 1 },
    { id: 'm2', questionType: 'MCQ', question: 'Q2', subtopic: 'S', options: [{ letter: 'A', text: 'x' }, { letter: 'B', text: 'y' }], correctAnswer: 'A', maxScore: 1 },
    { id: 'm3', questionType: 'MCQ', question: 'Q3', subtopic: 'S', options: [{ letter: 'A', text: 'x' }, { letter: 'B', text: 'y' }], correctAnswer: 'A', maxScore: 1 },
    { id: 's1', questionType: 'SHORT_ANSWER', question: 'SA1', subtopic: 'S', maxScore: 2 },
    { id: 'p1', questionType: 'PROBLEM_SOLVING', question: 'PS1', subtopic: 'S', maxScore: 2 },
    { id: 'p2', questionType: 'PROBLEM_SOLVING', question: 'PS2', subtopic: 'S', maxScore: 2 },
  ];
  const saved = {
    m1: { selectedAnswer: 'b', isCorrect: true, earned: 1 },
    m2: { selectedAnswer: 'B', isCorrect: false, earned: 0 },
    s1: { answerText: 'half right', earned: 1, feedback: 'fb', source: 'llm' as const },
    p1: { answerText: '   ', earned: 0 },
  };
  const bank = new Map<string, { explanation: string | null; expectedConcepts: unknown }>([
    ['m1', { explanation: 'because two', expectedConcepts: null }], ['m2', { explanation: '   ', expectedConcepts: null }],
    ['s1', { explanation: null, expectedConcepts: ['alpha', 'beta', 5, ''] }], ['p1', { explanation: null, expectedConcepts: ['x'] }],
  ]);
  const r = RV.buildReview({ id: 'a', difficulty: 'EASY', status: 'completed', score: 2, maxScore: 8, percentage: 25, questionIds: served.map((s) => s.id), served: served as never, saved, subtopicBreakdown: { S: { percentage: 25 } } }, bank);
  const by = Object.fromEntries(r.questions.map((q: any) => [q.questionId, q]));
  check(by.m1.status === 'CORRECT' && by.m1.selectedAnswer === 'B' && by.m1.correctAnswerText === 'two' && by.m1.explanation === 'because two', 'unit: a correct MCQ shows the selected and correct option and the stored explanation');
  check(by.m2.status === 'INCORRECT' && by.m2.selectedAnswerText === 'y' && by.m2.correctAnswerText === 'x', 'unit: an incorrect MCQ shows both options');
  check(by.m2.explanation === null && by.m2.explanationAvailable === false && /not available/.test(by.m2.explanationMessage), 'unit: a blank stored explanation is reported as unavailable (nothing invented)');
  check(by.m3.status === 'UNANSWERED' && by.m3.selectedAnswer === null, 'unit: no saved result = UNANSWERED (never "incorrect")');
  check(by.s1.status === 'PARTIAL' && by.s1.submittedAnswer === 'half right' && JSON.stringify(by.s1.keyPoints) === '["alpha","beta"]' && by.s1.evaluationFeedback === 'fb', 'unit: short answer shows the submitted text, key points (non-strings dropped) and saved feedback, PARTIAL when part marks');
  check(by.p1.status === 'UNANSWERED' && by.p1.solution === null && by.p1.solutionAvailable === false && /not available/.test(by.p1.solutionMessage), 'unit: a blank written answer is UNANSWERED; no worked solution is invented');
  check(by.p2.status === 'UNANSWERED' && Array.isArray(by.p2.keyPoints) && by.p2.keyPoints.length === 0, 'unit: a question missing from the bank still renders (no key points)');
  check(r.summary.correct === 1 && r.summary.incorrect === 1 && r.summary.partial === 1 && r.summary.unanswered === 3 && r.summary.total === 6, 'unit: summary counts');
  check(r.summary.score === 2 && r.summary.maxScore === 8 && r.summary.percentage === 25 && r.summary.passed === false, 'unit: score / percentage come from the SAVED attempt');
  const exp = RV.buildReview({ id: 'a', difficulty: 'EASY', status: 'expired', score: null, maxScore: 8, percentage: null, questionIds: ['m1'], served: served as never, saved: null, subtopicBreakdown: null }, bank);
  check(exp.scored === false && exp.summary.score === null && exp.summary.passed === null && exp.questions[0].status === 'UNANSWERED' && RV.nextAction(exp).type === 'RETRY', 'unit: an expired (unscored) attempt reviews as all unanswered, no score, no pass flag');
  check(RV.nextAction(RV.buildReview({ id: 'a', difficulty: 'HARD', status: 'completed', score: 3, maxScore: 10, percentage: 30, questionIds: [], served: [], saved: {}, subtopicBreakdown: null }, new Map())).type === 'REVIEW', 'unit: Hard has no next level and no pass flag');
}

// ---------------- real backend ----------------
let base = '';
async function api(method: string, path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
let seq = 0;
async function newStudent(tag: string) {
  const n = ++seq;
  const user = await prisma.user.create({ data: { name: `RV ${tag} ${n}`, studentId: `RV-${n}-${Date.now()}`, email: `rv-${n}-${Date.now()}@example.test`, passwordHash: 'x' } });
  return { user, token: signToken({ userId: user.id, email: user.email }) };
}
type Student = Awaited<ReturnType<typeof newStudent>>;

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'RVC', name: 'Review Course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Review Topic' } });
  const EXPL = (d: string, i: number) => `Because ${d} MCQ ${i} says so.`;
  for (const d of ['EASY', 'MEDIUM', 'HARD'] as const) {
    for (let i = 0; i < 12; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} MCQ ${i}`, difficulty: d, questionType: 'MCQ', subtopic: `S${i % 3}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l} of ${i}` })), correctAnswer: 'A', explanation: EXPL(d, i) } });
    for (let i = 0; i < 4; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} SA ${i}`, difficulty: d, questionType: 'SHORT_ANSWER', subtopic: `S${i % 3}`, options: [], correctAnswer: '', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 1 } });
    for (let i = 0; i < 4; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `${d} PS ${i}`, difficulty: d, questionType: 'PROBLEM_SOLVING', subtopic: `S${i % 3}`, options: [], correctAnswer: '', expectedConcepts: ['gamma step', 'delta step'], maxScore: 1 } });
  }
  const start = (s: Student, difficulty: string) => api('POST', `/api/topics/${topic.id}/assessment/start`, s.token, { difficulty });
  const state = (s: Student) => api('GET', `/api/topics/${topic.id}/assessment/state`, s.token);
  const review = (s: Student, id: string) => api('GET', `/api/assessment-attempts/${id}/review`, s.token);
  const unlockVia = async (s: Student) => prisma.assessmentAttempt.create({ data: { userId: s.user.id, courseId: course.id, topicId: topic.id, difficulty: 'EASY', questionIds: [], servedQuestions: [], status: 'completed', score: 10, maxScore: 10, percentage: 100, completedAt: new Date() } });

  type Plan = { mcqRight: number; mcqWrong: number; saFull: number; saPartial: number; psGiven: number };
  /** Start, answer according to the plan (the rest of each type is left UNANSWERED), submit. */
  async function play(s: Student, difficulty: string, plan: Plan) {
    const st = await start(s, difficulty);
    if (st.status !== 200) return { st, submit: null as any, attemptId: null as any, answers: [] as any[] };
    const attempt = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st.json.attemptId } });
    const served = attempt.servedQuestions as any[];
    const answers: any[] = [];
    let r = plan.mcqRight, w = plan.mcqWrong, sf = plan.saFull, sp = plan.saPartial, pg = plan.psGiven;
    for (const q of served) {
      if (q.questionType === 'MCQ') {
        if (r > 0) { r--; answers.push({ questionId: q.id, selectedAnswer: q.correctAnswer }); }
        else if (w > 0) { w--; answers.push({ questionId: q.id, selectedAnswer: q.correctAnswer === 'A' ? 'B' : 'A' }); }
      } else if (q.questionType === 'SHORT_ANSWER') {
        if (sf > 0) { sf--; answers.push({ questionId: q.id, answerText: 'alpha concept and beta concept' }); }
        else if (sp > 0) { sp--; answers.push({ questionId: q.id, answerText: 'only the alpha concept' }); }
      } else if (pg > 0) { pg--; answers.push({ questionId: q.id, answerText: 'an unrelated attempt' }); }
    }
    const submit = await api('POST', `/api/assessment-attempts/${st.json.attemptId}/submit`, s.token, { answers });
    return { st, submit, attemptId: st.json.attemptId as string, answers };
  }
  const snapshot = async (s: Student) => JSON.stringify({
    attempts: await prisma.assessmentAttempt.findMany({ where: { userId: s.user.id }, orderBy: { id: 'asc' }, select: { id: true, status: true, score: true, maxScore: true, percentage: true, answers: true, servedQuestions: true, subtopicBreakdown: true, completedAt: true } }),
    mastery: await prisma.topicMastery.findMany({ where: { userId: s.user.id }, orderBy: { id: 'asc' } }),
    unlock: (await state(s)).json.difficulties,
  });

  // ===== before submission: nothing is revealed =====
  const S1 = await newStudent('easy');
  const st1 = await start(S1, 'EASY');
  check(st1.status === 200 && !/Because EASY MCQ|alpha concept|gamma step|correctAnswer|explanation|expectedConcepts/.test(st1.text), 'the question set sent at start contains no correct answers, explanations or key points');
  const early = await review(S1, st1.json.attemptId);
  check(early.status === 409 && early.json.code === 'REVIEW_NOT_AVAILABLE' && !/Because|alpha concept/.test(early.text), 'review before submission is refused (409) and leaks nothing');
  const during = await api('GET', `/api/assessment-attempts/${st1.json.attemptId}`, S1.token);
  check(!/Because EASY MCQ|alpha concept|correctAnswer|explanation/.test(during.text), 'the attempt endpoint does not leak answers while in progress either');
  const attempt1 = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st1.json.attemptId } });
  const served1 = attempt1.servedQuestions as any[];
  check(served1.filter((q) => q.questionType === 'MCQ').length === 6 && served1.filter((q) => q.questionType === 'SHORT_ANSWER').length === 2 && served1.filter((q) => q.questionType === 'PROBLEM_SOLVING').length === 2, 'the Easy assessment is still 10 questions: 6 MCQ + 2 Short Answer + 2 Problem');
  const stranger = await newStudent('stranger');
  // submit with a deliberate mix: 4 MCQ right, 1 wrong, 1 unanswered; SA: one full, one unanswered; PS: one answered (0 marks), one unanswered
  const sub = await api('POST', `/api/assessment-attempts/${st1.json.attemptId}/submit`, S1.token, { answers: (() => {
    const out: any[] = []; let r = 4, w = 1, sf = 1, pg = 1;
    for (const q of served1) {
      if (q.questionType === 'MCQ') { if (r > 0) { r--; out.push({ questionId: q.id, selectedAnswer: q.correctAnswer }); } else if (w > 0) { w--; out.push({ questionId: q.id, selectedAnswer: q.correctAnswer === 'A' ? 'B' : 'A' }); } }
      else if (q.questionType === 'SHORT_ANSWER') { if (sf > 0) { sf--; out.push({ questionId: q.id, answerText: 'alpha concept and beta concept' }); } }
      else if (pg > 0) { pg--; out.push({ questionId: q.id, answerText: 'an unrelated attempt' }); }
    }
    return out;
  })() });
  check(sub.status === 200 && sub.json.score === 5 && sub.json.maxScore === 10 && sub.json.percentage === 50, 'the original submission scores 5/10 = 50% (4 MCQ + 1 short answer)', JSON.stringify([sub.status, sub.json?.score]));

  // ===== EASY review (mixed answered / unanswered) =====
  const before = await snapshot(S1);
  const rv = await review(S1, st1.json.attemptId);
  check(rv.status === 200 && rv.json.questions.length === 10 && rv.json.difficulty === 'EASY', 'review of a submitted Easy attempt: all 10 questions, in the order served');
  check(rv.json.questions.map((q: any) => q.questionId).join() === (attempt1.questionIds as string[]).join(), 'questions appear in the order the student saw them');
  const q = rv.json.questions as any[];
  const mcq = q.filter((x) => x.questionType === 'MCQ'), sa = q.filter((x) => x.questionType === 'SHORT_ANSWER'), ps = q.filter((x) => x.questionType === 'PROBLEM_SOLVING');
  check(mcq.filter((x) => x.status === 'CORRECT').length === 4 && mcq.filter((x) => x.status === 'INCORRECT').length === 1 && mcq.filter((x) => x.status === 'UNANSWERED').length === 1, 'MCQ: 4 correct, 1 incorrect, 1 unanswered');
  const wrong = mcq.find((x) => x.status === 'INCORRECT');
  const rightQ = mcq.find((x) => x.status === 'CORRECT');
  const unans = mcq.find((x) => x.status === 'UNANSWERED');
  check(wrong.selectedAnswer !== wrong.correctAnswer && wrong.selectedAnswerText && wrong.correctAnswerText && wrong.options.length === 4, 'incorrect MCQ: shows the option chosen, the correct option (letter and text) and all options');
  check(rightQ.selectedAnswer === rightQ.correctAnswer && /^Because EASY MCQ \d+ says so\.$/.test(rightQ.explanation) && rightQ.explanationAvailable === true, 'correct MCQ: the stored explanation is shown');
  check(unans.selectedAnswer === null && unans.selectedAnswerText === null && unans.correctAnswer && unans.explanation, 'unanswered MCQ: marked unanswered, still shows the correct answer and explanation');
  check(sa.filter((x) => x.status === 'CORRECT').length === 1 && sa.filter((x) => x.status === 'UNANSWERED').length === 1, 'short answer: one full-marks, one unanswered');
  const saDone = sa.find((x) => x.status === 'CORRECT');
  check(saDone.submittedAnswer === 'alpha concept and beta concept' && JSON.stringify(saDone.keyPoints) === '["alpha concept","beta concept"]' && saDone.earned === 1, 'short answer: submitted text, expected key points and marks earned');
  check(saDone.explanation === null && saDone.explanationAvailable === false && /not available/.test(saDone.explanationMessage), 'short answer: no stored explanation -> clear "not available" message, nothing invented');
  const psDone = ps.find((x) => x.status !== 'UNANSWERED');
  check(ps.length === 2 && ps.filter((x) => x.status === 'UNANSWERED').length === 1 && psDone.status === 'INCORRECT' && psDone.submittedAnswer === 'an unrelated attempt', 'problem/application: one answered (0 marks), one unanswered');
  check(ps.every((x) => x.solution === null && x.solutionAvailable === false && /not available/.test(x.solutionMessage)) && ps.every((x) => JSON.stringify(x.keyPoints) === '["gamma step","delta step"]'), 'problem/application: no worked solution is invented; key points are shown with a clear message');
  check(rv.json.summary.correct === 5 && rv.json.summary.incorrect === 2 && rv.json.summary.unanswered === 3 && rv.json.summary.partial === 0 && rv.json.summary.total === 10, 'summary counts: 5 correct, 2 incorrect, 3 unanswered');
  check(rv.json.summary.score === sub.json.score && rv.json.summary.percentage === sub.json.percentage && rv.json.summary.passThreshold === 80 && rv.json.summary.passed === false, 'review score and percentage equal the original submission; Easy threshold 80, not passed');
  check(rv.json.nextAction.type === 'REVIEW_AND_RETRY' && /80%/.test(rv.json.nextAction.message), 'next action for a failed Easy: review and retry (threshold 80%)');
  check(rv.json.mastery && rv.json.mastery.current === sub.json.topicMastery.current && rv.json.mastery.source === 'CURRENT', 'mastery shown equals the official saved mastery (labelled as current for untimed attempts)');
  check(JSON.stringify([...rv.json.weakSubtopics].sort()) === JSON.stringify([...sub.json.weakSubtopics].sort()), 'weak subtopics equal the saved result (same set; the database may store keys in a different order)');

  // ===== read-only: repeated and refreshed reviews change nothing =====
  const rv2 = await review(S1, st1.json.attemptId);
  const rv3 = await api('GET', `/api/assessment-attempts/${st1.json.attemptId}/review`, signToken({ userId: S1.user.id, email: S1.user.email }));
  check(JSON.stringify(rv2.json) === JSON.stringify(rv.json) && JSON.stringify(rv3.json) === JSON.stringify(rv.json), 'refreshing / reviewing again (even with a new login token) returns the identical review');
  check((await snapshot(S1)) === before, 'three reviews changed nothing: attempt, score, answers, mastery and unlock state are byte-identical');
  check((await prisma.assessmentAttempt.count({ where: { userId: S1.user.id } })) === 1, 'no duplicate attempt was created');
  check((await api('POST', `/api/assessment-attempts/${st1.json.attemptId}/review`, S1.token, {})).status === 404 && (await api('PUT', `/api/assessment-attempts/${st1.json.attemptId}/review`, S1.token, {})).status === 404, 'the review cannot be written to (POST/PUT are not routes)');
  check((await review(stranger, st1.json.attemptId)).status === 404, "another student cannot read this student's review (404)");
  check((await api('GET', `/api/assessment-attempts/${st1.json.attemptId}/review`, null)).status === 401, 'unauthenticated: 401');
  check((await review(S1, 'does-not-exist')).status === 404, 'unknown attempt: 404');
  check((await state(S1)).json.lastAttempts.EASY === st1.json.attemptId && (await state(S1)).json.lastAttempts.MEDIUM === null, 'the hub state points to the last finished attempt per level (for "Review last attempt")');

  // ===== EASY passed =====
  const S2 = await newStudent('easy-pass');
  const e2 = await play(S2, 'EASY', { mcqRight: 6, mcqWrong: 0, saFull: 2, saPartial: 0, psGiven: 0 });
  const r2 = await review(S2, e2.attemptId);
  check(e2.submit.json.percentage === 80 && e2.submit.json.passed === true && r2.json.summary.passed === true && r2.json.summary.unlockedNextDifficulty === 'MEDIUM' && r2.json.nextAction.type === 'NEXT_LEVEL', 'Easy 80%: passed, Medium unlocked, next action is the next level');
  check(r2.json.summary.correct === 8 && r2.json.summary.unanswered === 2 && r2.json.questions.filter((x: any) => x.questionType === 'PROBLEM_SOLVING').every((x: any) => x.status === 'UNANSWERED'), 'Easy 80%: 8 correct, the 2 unanswered problems are shown as unanswered');
  check((await state(S2)).json.difficulties.MEDIUM.unlocked === true, 'and the real unlock state agrees (the review did not cause or block it)');

  // ===== MEDIUM passed (100%) and failed (30%) =====
  const S3 = await newStudent('medium');
  await unlockVia(S3);
  const m3 = await play(S3, 'MEDIUM', { mcqRight: 6, mcqWrong: 0, saFull: 2, saPartial: 0, psGiven: 2 });
  // problem answers earn 0 -> 8/10 = 80% < 85: a real fail near the threshold
  const r3 = await review(S3, m3.attemptId);
  check(m3.submit.json.percentage === 80 && r3.json.summary.passThreshold === 85 && r3.json.summary.passed === false && r3.json.summary.unlockedNextDifficulty === null, 'Medium 80%: below the 85% Medium threshold -> not passed, Hard stays locked');
  check(r3.json.nextAction.type === 'REVIEW_AND_RETRY' && /85%/.test(r3.json.nextAction.message), 'Medium failed: next action refers to 85%');
  const S3b = await newStudent('medium-pass');
  await unlockVia(S3b);
  const m3b = await prisma.assessmentAttempt.create({ data: { userId: S3b.user.id, courseId: course.id, topicId: topic.id, difficulty: 'MEDIUM', questionIds: [], servedQuestions: [], status: 'completed', score: 8.5, maxScore: 10, percentage: 85, completedAt: new Date() } });
  const r3b = await review(S3b, m3b.id);
  check(r3b.status === 200 && r3b.json.summary.passed === true && r3b.json.summary.unlockedNextDifficulty === 'HARD' && r3b.json.nextAction.type === 'NEXT_LEVEL', 'Medium 85%: passed, Hard unlocked (a saved attempt with no per-question data still reviews safely)');
  check(r3b.json.questions.length === 0, 'an attempt saved without question data returns an empty review rather than failing');

  // ===== HARD =====
  const S4 = await newStudent('hard');
  await unlockVia(S4);
  await prisma.assessmentAttempt.create({ data: { userId: S4.user.id, courseId: course.id, topicId: topic.id, difficulty: 'MEDIUM', questionIds: [], servedQuestions: [], status: 'completed', score: 9, maxScore: 10, percentage: 90, completedAt: new Date() } });
  const h4 = await play(S4, 'HARD', { mcqRight: 2, mcqWrong: 4, saFull: 0, saPartial: 1, psGiven: 1 });
  const r4 = await review(S4, h4.attemptId);
  check(h4.submit.status === 200 && r4.status === 200 && r4.json.difficulty === 'HARD' && r4.json.summary.passThreshold === null && r4.json.summary.passed === null && r4.json.summary.unlockedNextDifficulty === null, 'Hard: reviewed; no threshold, no pass flag, nothing further to unlock');
  check(r4.json.nextAction.type === 'REVIEW' && r4.json.questions.length === 10, 'Hard: next action is to keep practising');
  check(r4.json.questions.some((x: any) => x.questionType === 'SHORT_ANSWER' && x.status === 'PARTIAL' && x.earned === 0.5), 'a partly-correct short answer is shown as PARTIAL with its marks (0.5)');
  check(r4.json.summary.partial === 1 && r4.json.summary.correct + r4.json.summary.incorrect + r4.json.summary.partial + r4.json.summary.unanswered === 10, 'counts add up to the 10 questions');
  const sAfterHard = (await state(S4)).json.difficulties;
  check(sAfterHard.EASY.unlocked && sAfterHard.MEDIUM.unlocked && sAfterHard.HARD.unlocked, 'a failed Hard attempt and its review relock nothing');

  // ===== a retake gets its own review; the earlier one is untouched =====
  const first = await review(S2, e2.attemptId);
  const e2b = await play(S2, 'EASY', { mcqRight: 2, mcqWrong: 4, saFull: 0, saPartial: 0, psGiven: 0 });
  const second = await review(S2, e2b.attemptId);
  const firstAgain = (await review(S2, e2.attemptId)).json;
  const strip = (j: any) => JSON.stringify({ ...j, mastery: undefined });
  check(second.json.summary.percentage === 20 && strip(firstAgain) === strip(first.json), 'a later retake has its own review and the earlier attempt questions, answers and score are unchanged', JSON.stringify([second.json.summary.percentage]));
  check(firstAgain.mastery.source === 'CURRENT' && firstAgain.mastery.current === second.json.mastery.current, 'for untimed attempts the mastery figure is explicitly the CURRENT mastery (it moves with later attempts; the per-attempt questions and score never do)');
  check((await state(S2)).json.lastAttempts.EASY === e2b.attemptId, 'the hub points to the newest finished attempt');

  // ===== expired / unscored attempt =====
  const S5 = await newStudent('expired');
  const ex = await prisma.assessmentAttempt.create({ data: { userId: S5.user.id, courseId: course.id, topicId: topic.id, difficulty: 'EASY', questionIds: (attempt1.questionIds as string[]), servedQuestions: attempt1.servedQuestions as never, status: 'expired', maxScore: 10, completedAt: new Date() } });
  const rex = await review(S5, ex.id);
  check(rex.status === 200 && rex.json.scored === false && rex.json.summary.score === null && rex.json.summary.percentage === null && rex.json.summary.unanswered === 10 && rex.json.mastery === null && rex.json.nextAction.type === 'RETRY', 'an expired (unscored) attempt: all 10 unanswered, no score, no mastery, "start a new attempt"');
  const stuck = await prisma.assessmentAttempt.create({ data: { userId: S5.user.id, courseId: course.id, topicId: topic.id, difficulty: 'MEDIUM', questionIds: [], servedQuestions: [], status: 'grading', maxScore: 10 } });
  check((await review(S5, stuck.id)).status === 409, 'an attempt that is still being graded is not reviewable yet (409)');

  // ===== worked solutions (UNVERIFIED), stored outside the question records =====
  const solKeys = Object.keys(require('../src/data/courses/dsa/workedSolutions.json').solutions) as string[];
  const dcourse = await prisma.course.create({ data: { code: 'DSA', name: 'DSA (solutions test)' } });
  const dtopic = await prisma.topic.create({ data: { courseId: dcourse.id, name: 'Solutions Topic' } });
  for (let i = 0; i < 12; i++) await prisma.practiceQuestion.create({ data: { courseId: dcourse.id, topicId: dtopic.id, question: 'DSA MCQ ' + i, difficulty: 'EASY', questionType: 'MCQ', subtopic: 'S', options: ['A', 'B'].map((l) => ({ letter: l, text: l })), correctAnswer: 'A', explanation: 'e' } });
  for (let i = 0; i < 4; i++) await prisma.practiceQuestion.create({ data: { courseId: dcourse.id, topicId: dtopic.id, question: 'DSA SA ' + i, difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: 'S', options: [], correctAnswer: '', expectedConcepts: ['alpha concept'], maxScore: 1 } });
  const psTexts = [solKeys[0], solKeys[1], 'An unlisted problem with no stored solution A', 'An unlisted problem with no stored solution B'];
  for (const t of psTexts) await prisma.practiceQuestion.create({ data: { courseId: dcourse.id, topicId: dtopic.id, question: t, difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: 'S', options: [], correctAnswer: '', expectedConcepts: ['step one', 'step two'], maxScore: 1 } });
  const S6 = await newStudent('solutions');
  const st6 = await api('POST', '/api/topics/' + dtopic.id + '/assessment/start', S6.token, { difficulty: 'EASY' });
  check(st6.status === 200 && !/Unverified|"steps"|"example"/.test(st6.text) && !st6.text.includes(require('../src/data/courses/dsa/workedSolutions.json').solutions[solKeys[0]].steps[0]), 'a worked solution is not sent when the attempt starts');
  const a6 = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st6.json.attemptId } });
  check((await api('GET', '/api/assessment-attempts/' + st6.json.attemptId + '/review', S6.token)).status === 409, 'and the review (with solutions) is refused before submission');
  const sub6 = await api('POST', '/api/assessment-attempts/' + st6.json.attemptId + '/submit', S6.token, { answers: (a6.servedQuestions as any[]).filter((q) => q.questionType !== 'MCQ').map((q) => ({ questionId: q.id, answerText: 'my attempt' })) });
  check(sub6.status === 200, 'submitted');
  const rv6 = (await api('GET', '/api/assessment-attempts/' + st6.json.attemptId + '/review', S6.token)).json;
  const ps6 = rv6.questions.filter((x: any) => x.questionType === 'PROBLEM_SOLVING');
  check(ps6.length === 2, 'two problem questions reviewed');
  for (const p of ps6) {
    if (solKeys.includes(p.question)) check(p.solutionAvailable === true && p.solution.status === 'UNVERIFIED' && p.solution.steps.length >= 3 && /Unverified/.test(p.solutionMessage) && /not reviewed or approved by an instructor/.test(p.solutionMessage), 'a listed problem shows its worked solution marked UNVERIFIED with steps');
    else check(p.solution === null && p.solutionAvailable === false && /not available/.test(p.solutionMessage), 'an unlisted problem still says no solution is available (nothing invented)');
  }
  check(rv6.questions.filter((x: any) => x.questionType !== 'PROBLEM_SOLVING').every((x: any) => !('solution' in x) || x.solution === null), 'Short Answer and MCQ never get a worked solution');
  const before6 = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st6.json.attemptId }, select: { score: true, percentage: true, answers: true } });
  await api('GET', '/api/assessment-attempts/' + st6.json.attemptId + '/review', S6.token);
  const after6 = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st6.json.attemptId }, select: { score: true, percentage: true, answers: true } });
  check(JSON.stringify(before6) === JSON.stringify(after6) && (await prisma.practiceQuestion.count({ where: { courseId: dcourse.id, explanation: null, questionType: 'PROBLEM_SOLVING' } })) === 4, 'viewing solutions changes no score, and the Problem question records are unchanged (still no stored explanation)');
  const stub = RV.buildReview({ id: 'a', difficulty: 'EASY', status: 'completed', score: 0, maxScore: 2, percentage: 0, questionIds: ['p1', 'p2'], served: [{ id: 'p1', questionType: 'PROBLEM_SOLVING', question: 'listed', subtopic: null, maxScore: 1 }, { id: 'p2', questionType: 'PROBLEM_SOLVING', question: 'unlisted', subtopic: null, maxScore: 1 }] as never, saved: {}, subtopicBreakdown: null }, new Map(), (t) => (t === 'listed' ? { status: 'UNVERIFIED', steps: ['one', 'two', 'three'] } : null));
  check((stub.questions[0] as any).solutionAvailable === true && (stub.questions[1] as any).solutionAvailable === false, 'unit: only the question with a stored solution gets one');

  say(`\n${passed} passed, ${failed} failed (assessment answer review)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
