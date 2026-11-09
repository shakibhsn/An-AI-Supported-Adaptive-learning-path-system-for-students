/**
 * ADAPTIVE LEARNING INTELLIGENCE (Gemini) + AI LEARNING ASSISTANT (Groq): real Express app + `minova_test`, MOCKS ONLY.
 * Gemini and Groq are fake hosts inside a fetch stub; every other external URL throws, so no real provider request is possible.
 * Run: npx tsx tests/adaptiveLearning.test.ts
 */
import fs from 'fs';
import './integration/testEnv';
process.env.GEMINI_RPM_LIMIT = '0'; process.env.GEMINI_BREAKER_FAILURES = '100000'; process.env.GROQ_BREAKER_FAILURES = '100000';
process.env.ADVISOR_MAX_PER_HOUR = '50'; process.env.AI_RATE_PER_USER_PER_MIN = '1000';   // this suite sends many requests per student on purpose
delete process.env.ADVISOR_GROQ_FALLBACK; delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;
type Fn = (body: any) => Response | Promise<Response>;
const calls = { groq: [] as any[], gemini: [] as any[], other: [] as string[] };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const gem = (text: string, finish = 'STOP') => res(200, { candidates: [{ content: { parts: [{ text }] }, finishReason: finish }] });
const groq = (text: string) => res(200, { choices: [{ message: { content: text }, finish_reason: 'stop' }] });
let geminiFn: Fn = () => res(500, {}); let groqFn: Fn = () => groq('Groq tutor reply about BFS.');
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('https://gemini.mock/')) { const b = JSON.parse(String(init?.body ?? '{}')); calls.gemini.push(b); return geminiFn(b); }
  if (u.startsWith('https://groq.mock/')) { const b = JSON.parse(String(init?.body ?? '{}')); calls.groq.push(b); return groqFn(b); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  if (u.startsWith('https://openlibrary.org/')) return res(200, { docs: [] });   // the tutor's existing book lookup (not an AI provider), mocked
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const A = require('../src/services/advisor.service') as typeof import('../src/services/advisor.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const llm = require('../src/services/llm.service') as typeof import('../src/services/llm.service');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.error = () => undefined; console.warn = () => undefined;
let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const r = await realFetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* empty */ }
  return { status: r.status, json, text };
}
const VERIFY = process.env.GEMINI_VERIFICATION_FILE as string;
const verify = () => fs.writeFileSync(VERIFY, JSON.stringify({ ok: true, model: 'mock-gemini', verifiedAt: '2026-11-09T00:00:00Z' }));
const unverify = () => { try { fs.unlinkSync(VERIFY); } catch { /* none */ } };

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'connected to minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'ADL', name: 'Adaptive course' } });
  const rec = await prisma.topic.create({ data: { courseId: course.id, name: 'Recursion' } });
  const ll = await prisma.topic.create({ data: { courseId: course.id, name: 'Linked Lists', prerequisiteTopicId: rec.id } as any });
  const trees = await prisma.topic.create({ data: { courseId: course.id, name: 'Trees' } });
  const m1 = await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: ll.id, title: 'Linked list basics video', type: 'video', url: 'https://www.youtube.com/watch?v=secretlink1', difficulty: 'EASY' } as any });
  await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: ll.id, title: 'Linked list practice notes', type: 'article', url: 'https://example.edu/ll-notes', difficulty: 'MEDIUM' } as any });
  await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: rec.id, title: 'Recursion tracing', type: 'video', url: 'https://www.youtube.com/watch?v=secretlink2', difficulty: 'EASY' } as any });
  const q1 = await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: ll.id, question: 'LL q?', options: [{ letter: 'A', text: 'a' }, { letter: 'B', text: 'b' }], correctAnswer: 'A', difficulty: 'EASY', questionType: 'MCQ' } as any });
  const mk = async (tag: string) => { const u = await prisma.user.create({ data: { name: 'Real Name ' + tag, studentId: 'ADL-SECRET-' + tag, email: `${tag}.private@uiu.test`, passwordHash: 'x' } }); return { id: u.id, token: signToken({ userId: u.id, email: u.email }) }; };
  const seedEvidence = async (uid: string) => {
    await prisma.topicMastery.create({ data: { userId: uid, courseId: course.id, topicId: ll.id, masteryPercentage: 45, status: 'Needs Improvement' } });
    await prisma.topicMastery.create({ data: { userId: uid, courseId: course.id, topicId: rec.id, masteryPercentage: 85, status: 'Mastered' } });
    for (const p of [55, 62]) await prisma.assessmentAttempt.create({ data: { userId: uid, courseId: course.id, topicId: ll.id, difficulty: 'EASY', questionIds: [], servedQuestions: [], status: 'completed', score: p / 10, maxScore: 10, percentage: p, completedAt: new Date() } });
    for (const d of ['EASY', 'MEDIUM', 'HARD']) await prisma.assessmentAttempt.create({ data: { userId: uid, courseId: course.id, topicId: rec.id, difficulty: d, questionIds: [], servedQuestions: [], status: 'completed', score: 9, maxScore: 10, percentage: 90, completedAt: new Date() } });
    await prisma.assessmentAttempt.create({ data: { userId: uid, courseId: course.id, topicId: ll.id, difficulty: 'MEDIUM', questionIds: [], servedQuestions: [], status: 'in_progress' } });   // unfinished: must not count
    for (let i = 0; i < 6; i++) await prisma.practiceQuestionAttempt.create({ data: { userId: uid, questionId: q1.id, topicId: ll.id, difficulty: 'EASY', isCorrect: i === 0 } });
    await prisma.learningActivity.create({ data: { userId: uid, courseId: course.id, topicId: ll.id, activityType: 'READING', source: 'in_app', startedAt: new Date(Date.now() - 3600000), endedAt: new Date(), durationSeconds: 1500 } });
    await prisma.materialCompletion.create({ data: { userId: uid, materialId: m1.id } });
    const ex = { userId: uid, topicId: rec.id, attemptNumber: 1, status: 'completed', deadlineAt: new Date(), configSnapshot: {}, servedQuestions: [], savedAnswers: {}, eventIds: [], percentage: 60, passed: false } as any;
    await prisma.examAttempt.create({ data: ex });
    await prisma.examAttempt.create({ data: { ...ex, attemptNumber: 2, isDevTest: true, percentage: 100, passed: true } });   // developer test: must be ignored
  };

  // ================================================= evidence digest (real records only)
  const S = await mk('s'); await seedEvidence(S.id);
  const d = (await A.buildAdvisorDigest(S.id, course.id))!;
  const tLL = d.topics.find((t) => t.topic === 'Linked Lists')!, tRec = d.topics.find((t) => t.topic === 'Recursion')!;
  check(tLL.assessments.EASY?.bestPercentage === 62 && tLL.assessments.EASY?.attempts === 2 && tLL.assessments.MEDIUM === null, 'EVIDENCE: Easy best 62% over 2 completed attempts; the unfinished Medium attempt is not counted', JSON.stringify(tLL.assessments));
  check(tRec.finalTest?.attempts === 1 && tRec.finalTest.passed === false && tRec.finalTest.bestPercentage === 60, 'EVIDENCE: the official Topic Final Test (60%, not passed) is used; the developer test attempt is ignored', JSON.stringify(tRec.finalTest));
  check(tLL.practiceAnswers === 6 && tLL.practiceAccuracy === 17 && tLL.activityMinutes === 25 && tLL.materialsCompleted === 1 && tLL.materialsAvailable === 2, 'EVIDENCE: practice (6 answers, 17%), StudyGuard time (25 min) and completed materials (1 of 2) come from stored rows', JSON.stringify(tLL));
  check(d.evidence.assessmentsCompleted === 5 && d.evidence.finalTestsTaken === 1 && d.evidence.practiceAnswers === 6, 'EVIDENCE: totals count only completed, official records', JSON.stringify(d.evidence));
  const wLL = d.weakTopics.find((w) => w.topic === 'Linked Lists'), wRec = d.weakTopics.find((w) => w.topic === 'Recursion');
  check(!!wLL && wLL.reasons.some((r) => /mastery 45%/.test(r)) && wLL.reasons.some((r) => /EASY assessment best 62%/.test(r)) && wLL.reasons.some((r) => /practice accuracy 17%/.test(r)), 'WEAK TOPICS: Linked Lists is weak, with reasons taken from its mastery, Easy result and practice accuracy', JSON.stringify(wLL));
  check(!!wRec && wRec.reasons.length === 1 && /Final Test not passed/.test(wRec.reasons[0]), 'WEAK TOPICS: Recursion (mastered, Easy/Medium/Hard passed) is flagged ONLY because its Final Test is not passed yet', JSON.stringify(wRec));
  check(d.weakTopics[0].topic === 'Linked Lists' && !d.weakTopics.some((w) => w.topic === 'Trees'), 'WEAK TOPICS: weakest first; a topic with no evidence (Trees) is never called weak');
  check(d.ruleBasedNextStep?.topic === 'Linked Lists' && d.ruleBasedNextStep.action === 'practise' && /62%/.test(d.ruleBasedNextStep.reason), 'NEXT STEP (rule-based): practise Linked Lists - Easy best 62% below the 80% pass mark', JSON.stringify(d.ruleBasedNextStep));
  const pd = JSON.stringify(A.providerDigest(d));
  check(!/secretlink|example\.edu|https?:/.test(pd) && !pd.includes(m1.id) && !/Real Name|SECRET|private@|uiu\.test/.test(pd) && !pd.includes(S.id), 'PRIVACY: the provider digest has no material URLs or ids, no name, email, student id or user id');
  check(d.materials.length >= 2 && d.materials.every((m) => /^M\d+$/.test(m.ref)) && d.materials.find((m) => m.title === 'Linked list basics video')?.completed === true, 'MATERIALS: only existing course materials are offered (as refs), with real completion flags');

  // ================================================= disabled (current real state): no provider call, insights still shown
  process.env.GEMINI_ADVISOR_ENABLED = 'false'; unverify(); calls.gemini.length = 0; calls.groq.length = 0;
  let r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id });
  check(r.json?.enabled === false && r.json.code === 'ADVISOR_DISABLED' && r.json.insights?.weakTopics?.[0]?.topic === 'Linked Lists' && r.json.insights.suggestedNext?.action === 'practise' && calls.gemini.length + calls.groq.length === 0, 'DISABLED: no AI call, but the student sees their real weak-topic priorities and a result-based next step');
  process.env.GEMINI_ADVISOR_ENABLED = 'true';
  r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id });
  check(r.json?.enabled === false && calls.gemini.length === 0, 'DISABLED: flag on but model NOT verified -> still no Gemini call');
  process.env.GEMINI_ADVISOR_ENABLED = 'false';
  const E0 = await mk('e0');
  r = await api('POST', '/api/ai/advisor', E0.token, { courseId: course.id });
  check(r.json?.code === 'ADVISOR_DISABLED' && r.json.insights?.dataSufficient === false && /diagnostic/.test(r.json.insights.message) && /5 practice questions/.test(r.json.insights.message) && calls.gemini.length + calls.groq.length === 0, 'DISABLED + no data: the insufficient-data message is shown (diagnostic / Easy assessment / 5 practice answers), no provider call');
  groqFn = () => groq('A linked list stores nodes connected by pointers.');
  calls.groq.length = 0;
  const tutor = await api('POST', '/api/ai/chat', S.token, { courseId: course.id, topic: 'Linked Lists', message: 'What is a linked list?' });
  check(tutor.status === 200 && tutor.json?.success === true && /pointers/.test(tutor.json.reply) && calls.groq.length === 1 && calls.gemini.length === 0, 'DISABLED: the Groq chat tutor works normally (one Groq call, Gemini never called)', `${tutor.status} ${JSON.stringify(tutor.json).slice(0, 160)}`);
  // study time alone is not evidence of understanding
  const T = await mk('t');
  await prisma.learningActivity.create({ data: { userId: T.id, courseId: course.id, topicId: ll.id, activityType: 'READING', source: 'in_app', startedAt: new Date(Date.now() - 7200000), endedAt: new Date(), durationSeconds: 3600 } });
  r = await api('POST', '/api/ai/advisor', T.token, { courseId: course.id });
  check(r.json?.insights?.dataSufficient === false && (r.json.insights.weakTopics || []).length === 0, 'CORRECTNESS: 60 minutes of study time alone is not treated as performance (no weak topics invented; asks for an assessment)');
  // prerequisites and the official learning path order are used
  const P = await mk('p'); await seedEvidence(P.id);
  await prisma.topicMastery.create({ data: { userId: P.id, courseId: course.id, topicId: trees.id, masteryPercentage: 20, status: 'Weak/Critical' } });
  await prisma.learningPath.create({ data: { userId: P.id, courseId: course.id, status: 'active', items: { create: [{ topicId: ll.id, sequenceOrder: 1, status: 'pending', estimatedMinutes: 30 }, { topicId: trees.id, sequenceOrder: 2, status: 'pending', estimatedMinutes: 30 }] } } as any });
  const dp = (await A.buildAdvisorDigest(P.id, course.id))!;
  check(dp.topics.find((t) => t.topic === 'Linked Lists')?.prerequisite === 'Recursion' && dp.officialLearningPath.join('>') === 'Linked Lists>Trees', 'CORRECTNESS: prerequisites and the active learning path come from the stored records');
  check(dp.weakTopics[0].topic === 'Trees' && dp.ruleBasedNextStep?.topic === 'Trees', 'CORRECTNESS: the weakest recorded topic (Trees, 20%) is the first priority and the rule-based next step', JSON.stringify(dp.ruleBasedNextStep));
  check(calls.gemini.length === 0, 'DISABLED: none of the result-only insights called Gemini');
  calls.groq.length = 0;
  process.env.GEMINI_ADVISOR_ENABLED = 'true';
  verify();

  // ================================================= insufficient data
  const E = await mk('e');
  r = await api('POST', '/api/ai/advisor', E.token, { courseId: course.id });
  check(r.json?.report === null && r.json.insights?.dataSufficient === false && /Easy assessment/.test(r.json.message) && calls.gemini.length === 0, 'INSUFFICIENT DATA: a student with no results gets a clear "what to do first" message and no AI call', JSON.stringify(r.json).slice(0, 200));

  // ================================================= Gemini recommendation (validated)
  const goodRef = d.materials.find((m) => m.title === 'Linked list basics video')!.ref;
  geminiFn = () => gem(JSON.stringify({
    summary: 'Linked Lists is your weakest topic (45% mastery, Easy best 62%). See https://evil.example/x',
    nextStep: { topic: 'Linked Lists', action: 'practise', reason: 'Easy best is 62%, below the 80% pass mark.' },
    priorityTopics: ['Linked Lists', 'Invented Topic'],
    recommendedMaterials: [{ ref: goodRef, why: 'Start with the basics.' }, { ref: 'M99', why: 'does not exist' }, { ref: goodRef, why: 'duplicate' }],
    nextGoal: 'Reach 80% in the Linked Lists Easy assessment.',
    weakTopicRelationships: [{ topic: 'Linked Lists', relatedTopic: 'Recursion', explanation: 'Recursion is its prerequisite.' }],
    studyPlan: [{ topic: 'Linked Lists', activity: 'Trace insertion by hand', minutes: 25 }, { topic: 'Nope', activity: 'x', minutes: 5 }],
    encouragement: 'You are close.',
  }));
  calls.gemini.length = 0;
  r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id });
  const rep = r.json?.report;
  check(r.json?.success === true && r.json.provider === 'gemini' && r.json.fallback === false && r.json.cached === false && calls.gemini.length === 1 && calls.groq.length === 0, 'GEMINI: one Gemini call produces the recommendation (provider "gemini", Groq not called)');
  check(rep?.nextStep?.topic === 'Linked Lists' && rep.nextStep.action === 'practise' && /Reach 80%/.test(rep.nextGoal), 'GEMINI: next step (practise Linked Lists) and a realistic next goal are returned');
  check(rep.priorityTopics.join() === 'Linked Lists' && rep.studyPlan.length === 1 && !/https?:/.test(rep.summary), 'VALIDATION: invented topics and URLs are removed');
  check(rep.recommendedMaterials.length === 1 && rep.recommendedMaterials[0].materialId === m1.id && rep.recommendedMaterials[0].completed === true && !('url' in rep.recommendedMaterials[0]), 'VALIDATION: only real materials survive (unknown ref and duplicate dropped), mapped back to the stored material');
  const prompt = JSON.stringify(calls.gemini[0]);
  check(!/Real Name|SECRET|private@|secretlink/.test(prompt) && prompt.includes('weakTopics') && prompt.includes('ruleBasedNextStep'), 'PRIVACY: the Gemini request contains the evidence digest and no personal data or material URLs');
  check(!r.text.includes('itest-gemini-key') && !r.text.includes('itest-groq-key'), 'SECURITY: no API key in the response');

  // ================================================= cache + refresh strategy
  calls.gemini.length = 0;
  r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id });
  check(r.json?.cached === true && calls.gemini.length === 0, 'CACHE: unchanged evidence -> stored recommendation, no API call');
  r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id, refresh: true });
  check(r.json?.cached === true && r.json.unchanged === true && calls.gemini.length === 0, 'REFRESH: pressing refresh with no new activity (within 30 min) reuses it and says so - no repeated API call');
  await prisma.learningActivity.create({ data: { userId: S.id, courseId: course.id, topicId: ll.id, activityType: 'READING', source: 'in_app', startedAt: new Date(), endedAt: new Date(), durationSeconds: 100 } });
  r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id });
  check(r.json?.cached === true && calls.gemini.length === 0, 'CACHE: under 5 minutes of extra study time does not trigger a new call (time is bucketed)', JSON.stringify({ st: r.status, c: r.json?.cached, code: r.json?.code, g: calls.gemini.length, ev: r.json?.insights?.evidence }));
  await prisma.assessmentAttempt.create({ data: { userId: S.id, courseId: course.id, topicId: ll.id, difficulty: 'EASY', questionIds: [], servedQuestions: [], status: 'completed', score: 8.5, maxScore: 10, percentage: 85, completedAt: new Date() } });
  r = await api('POST', '/api/ai/advisor', S.token, { courseId: course.id });
  check(r.json?.cached === false && calls.gemini.length === 1, 'REFRESH: a newly completed assessment changes the evidence -> one new recommendation');
  const sentDigest = JSON.parse(calls.gemini[0]?.contents?.at(-1)?.parts?.[0]?.text ?? '{}');
  check(sentDigest.previousRecommendation?.topic === 'Linked Lists' && sentDigest.previousRecommendation.action === 'practise', 'NO SILENT REPEAT: the model is told what it recommended last time', JSON.stringify(sentDigest.previousRecommendation));
  check(r.json?.insights?.weakTopics?.find((w: any) => w.topic === 'Linked Lists')?.reasons.every((x: string) => !/EASY assessment/.test(x)), 'WEAK TOPICS update: after passing Easy (85%) the Easy reason disappears');

  // ================================================= isolation
  const B = await mk('b');
  r = await api('POST', '/api/ai/advisor', B.token, { courseId: course.id, userId: S.id });
  check(r.json?.insights?.dataSufficient === false && r.json.report === null && !r.text.includes('Linked list basics video'), 'ISOLATION: another student (even passing a userId in the body) only ever gets their OWN evidence');
  check((await api('POST', '/api/ai/advisor', null, { courseId: course.id })).status === 401, 'ISOLATION: authentication is required');
  check((await api('POST', '/api/ai/advisor', B.token, { courseId: 'no-such-course' })).status === 404, 'not-found course -> 404');

  // ================================================= failures and fallback
  const F = await mk('f'); await seedEvidence(F.id);
  geminiFn = () => res(503, { error: { message: 'overloaded' } }); calls.gemini.length = 0; calls.groq.length = 0;
  r = await api('POST', '/api/ai/advisor', F.token, { courseId: course.id });
  check(r.status === 503 && r.json.code === 'ADVISOR_UNAVAILABLE' && calls.groq.length === 0 && r.json.insights?.weakTopics?.length > 0, 'FAILURE (default): Gemini down -> friendly 503 with the result-based insights; Groq is NOT used (not explicitly configured)');
  check((await prisma.aIInteraction.count({ where: { userId: F.id, interactionType: 'advisor' } })) === 0, 'FAILURE: nothing is stored for a failed request');
  process.env.ADVISOR_GROQ_FALLBACK = 'true';
  groqFn = () => groq(JSON.stringify({ summary: 'Backup advice from the evidence.', nextStep: { topic: 'Linked Lists', action: 'revise', reason: 'Mastery 45%.' }, priorityTopics: ['Linked Lists'], recommendedMaterials: [], nextGoal: 'Finish one material.', weakTopicRelationships: [], studyPlan: [], encouragement: 'Keep going.' }));
  r = await api('POST', '/api/ai/advisor', F.token, { courseId: course.id });
  check(r.json?.provider === 'groq' && r.json.fallback === true && /Gemini/.test(r.json.notice) && calls.groq.length === 1, 'FALLBACK (explicitly configured): Groq answers, labelled as the backup');
  delete process.env.ADVISOR_GROQ_FALLBACK;
  geminiFn = () => gem('{"summary":"cut', 'MAX_TOKENS');
  const F2 = await mk('f2'); await seedEvidence(F2.id); calls.groq.length = 0;
  r = await api('POST', '/api/ai/advisor', F2.token, { courseId: course.id });
  check(r.status === 503 && calls.groq.length === 0, 'FAILURE: a cut-off Gemini answer is never shown');

  // ================================================= concurrency controls (Gemini gate: 2 in flight, queue 5)
  geminiFn = async () => { await new Promise((x) => setTimeout(x, 400)); return gem(JSON.stringify({ summary: 'ok summary', nextStep: null, priorityTopics: [], recommendedMaterials: [] })); };
  const many = await Promise.all(Array.from({ length: 9 }, async (_, i) => { const st = await mk('c' + i); await seedEvidence(st.id); return st; }));
  calls.gemini.length = 0;
  const outs = await Promise.all(many.map((st) => api('POST', '/api/ai/advisor', st.token, { courseId: course.id })));
  const ok = outs.filter((o) => o.json?.success === true).length, busy = outs.filter((o) => o.status === 503).length;
  check(ok >= 7 && ok + busy === 9 && calls.gemini.length === ok && outs.every((o) => o.status !== 500), 'CONCURRENCY: 9 simultaneous requests -> at most 2 in flight + 5 queued; the rest get a friendly 503, never a 500', JSON.stringify({ ok, busy, calls: calls.gemini.length }));

  // ================================================= routing: learning plan / analysis = Gemini; chat tutor = Groq
  geminiFn = () => gem(JSON.stringify({ summary: 'Gemini plan', todaysPlan: [], topicGuidance: [], encouragement: 'x' }));
  calls.gemini.length = 0; calls.groq.length = 0;
  const plan = await llm.personalize({ course: 'ADL', learningPath: ['Linked Lists'], weakTopics: [], studyTimeMinutes: 30 } as any);
  check(plan.success && calls.gemini.length === 1 && calls.groq.length === 0, 'ROUTING: with Gemini enabled + verified, the learning plan is generated by Gemini (Groq not called)');
  groqFn = () => groq('BFS visits nodes level by level.');
  const chat = await llm.chat({ course: 'ADL', topic: 'Graphs', mastery: 40, learningPath: [], message: 'What is BFS?' });
  check(chat.success && chat.provider === 'groq' && calls.groq.length === 1 && calls.gemini.length === 1, 'ROUTING: the chat tutor stays Groq even when Gemini is enabled');
  geminiFn = () => res(503, {}); calls.groq.length = 0;
  const plan2 = await llm.personalize({ course: 'ADL', learningPath: ['Linked Lists'], weakTopics: [], studyTimeMinutes: 30 } as any);
  check(!plan2.success && plan2.source === 'fallback' && calls.groq.length === 0, 'ROUTING: Gemini down -> the existing rule-based plan fallback; Groq is not silently used');
  unverify(); calls.gemini.length = 0; calls.groq.length = 0; groqFn = () => groq(JSON.stringify({ summary: 'Groq plan', todaysPlan: [], topicGuidance: [], encouragement: 'x' }));
  const plan3 = await llm.personalize({ course: 'ADL', learningPath: ['Linked Lists'], weakTopics: [], studyTimeMinutes: 30 } as any);
  check(plan3.success && calls.groq.length === 1 && calls.gemini.length === 0, 'ROUTING: while Gemini is not verified (today), the learning plan keeps working on Groq exactly as before');

  // ================================================= ADAPTIVE_PROVIDER=groq (Groq-primary adaptive learning; Gemini off and never called)
  process.env.ADAPTIVE_PROVIDER = 'groq'; process.env.GEMINI_ADVISOR_ENABLED = 'false'; unverify(); delete process.env.ADVISOR_GROQ_FALLBACK;
  geminiFn = () => { throw new Error('Gemini must not be called'); };
  const G = await mk('g'); await seedEvidence(G.id);
  const gRef = (await A.buildAdvisorDigest(G.id, course.id))!.materials.find((m) => m.title === 'Linked list basics video')!.ref;
  groqFn = () => groq(JSON.stringify({ summary: 'Linked Lists needs work (45%, Easy best 62%). https://evil.example', nextStep: { topic: 'Linked Lists', action: 'practise', reason: 'Easy best 62% < 80%.' }, priorityTopics: ['Linked Lists', 'Made Up'], recommendedMaterials: [{ ref: gRef, why: 'basics' }, { ref: 'M77', why: 'invented' }], nextGoal: 'Reach 80% in Easy.', weakTopicRelationships: [], studyPlan: [{ topic: 'Ghost', activity: 'x', minutes: 5 }], encouragement: 'Go on.' }));
  calls.gemini.length = 0; calls.groq.length = 0;
  check((await api('GET', '/api/ai/advisor/status', G.token)).json?.enabled === true, 'GROQ-PRIMARY: the Adaptive Learning feature reports enabled with only the existing Groq configuration');
  r = await api('POST', '/api/ai/advisor', G.token, { courseId: course.id });
  const gr = r.json?.report;
  check(r.json?.success === true && r.json.provider === 'groq' && r.json.fallback === false && !r.json.notice && calls.groq.length === 1 && calls.gemini.length === 0, 'GROQ-PRIMARY: one Groq call produces the recommendation, labelled "groq" (not a backup), Gemini never called', JSON.stringify({ p: r.json?.provider, f: r.json?.fallback, g: calls.groq.length, gm: calls.gemini.length }));
  check(gr?.priorityTopics.join() === 'Linked Lists' && gr.studyPlan.length === 0 && gr.recommendedMaterials.length === 1 && gr.recommendedMaterials[0].materialId === m1.id && !/https?:/.test(gr.summary), 'GROQ-PRIMARY: the same validation applies - invented topics, materials and links are removed');
  const gPrompt = JSON.parse(calls.groq[0]?.messages?.at(-1)?.content ?? '{}');
  check(Array.isArray(gPrompt.weakTopics) && gPrompt.weakTopics[0]?.topic === 'Linked Lists' && !/Real Name|SECRET|private@|secretlink/.test(JSON.stringify(calls.groq[0])), 'GROQ-PRIMARY: Groq receives the server-computed evidence (weak topics) and no personal data or material URLs');
  calls.groq.length = 0;
  r = await api('POST', '/api/ai/advisor', G.token, { courseId: course.id });
  check(r.json?.cached === true && calls.groq.length === 0, 'GROQ-PRIMARY: unchanged evidence -> cached, no new Groq call');
  const G2 = await mk('g2'); await seedEvidence(G2.id); groqFn = () => res(503, { error: 'down' }); calls.groq.length = 0;
  r = await api('POST', '/api/ai/advisor', G2.token, { courseId: course.id });
  check(r.status === 503 && r.json.code === 'ADVISOR_UNAVAILABLE' && r.json.insights?.weakTopics?.[0]?.topic === 'Linked Lists' && r.json.insights.suggestedNext && calls.gemini.length === 0, 'GROQ-PRIMARY: Groq unavailable -> friendly 503 WITH the result-based priorities and next step; Gemini not tried');
  const G3 = await mk('g3'); calls.groq.length = 0;
  r = await api('POST', '/api/ai/advisor', G3.token, { courseId: course.id });
  check(r.json?.insights?.dataSufficient === false && r.json.report === null && calls.groq.length === 0, 'GROQ-PRIMARY: insufficient data -> message, no Groq call');
  r = await api('POST', '/api/ai/advisor', B.token, { courseId: course.id, userId: G.id });
  check(!r.text.includes('Linked list basics video') && r.json?.insights?.dataSufficient === false, 'GROQ-PRIMARY: isolation - another student never receives this student\'s evidence or recommendation');
  // plan + analysis stay on Groq even if Gemini were enabled AND verified
  process.env.GEMINI_ADVISOR_ENABLED = 'true'; verify(); calls.groq.length = 0; calls.gemini.length = 0;
  groqFn = () => groq(JSON.stringify({ summary: 'Groq plan', todaysPlan: [], topicGuidance: [], encouragement: 'x' }));
  const gp = await llm.personalize({ course: 'ADL', learningPath: ['Linked Lists'], weakTopics: [], studyTimeMinutes: 30 } as any);
  groqFn = () => groq('Your progress: Linked Lists is improving.');
  const ga = await llm.analyzeProgress({ course: 'ADL', topics: [], activityThisWeekMinutes: 0 });
  check(gp.success && ga.success && calls.groq.length === 2 && calls.gemini.length === 0, 'GROQ-PRIMARY: the learning plan and progress analysis use Groq even when Gemini is enabled and verified', JSON.stringify({ g: calls.groq.length, gm: calls.gemini.length }));
  const G4 = await mk('g4'); await seedEvidence(G4.id); calls.gemini.length = 0;
  groqFn = () => groq(JSON.stringify({ summary: 'ok', nextStep: null }));
  r = await api('POST', '/api/ai/advisor', G4.token, { courseId: course.id });
  check(r.json?.provider === 'groq' && calls.gemini.length === 0, 'GROQ-PRIMARY: recommendations stay on Groq even when Gemini is enabled and verified');
  unverify(); process.env.GEMINI_ADVISOR_ENABLED = 'false';
  const savedKey = process.env.XAI_API_KEY; delete process.env.XAI_API_KEY;
  const G5 = await mk('g5'); await seedEvidence(G5.id);
  r = await api('POST', '/api/ai/advisor', G5.token, { courseId: course.id });
  check(r.json?.code === 'ADVISOR_DISABLED' && r.json.insights?.weakTopics?.length > 0, 'GROQ-PRIMARY: without a Groq key the feature is reported disabled but the result-based insights remain');
  process.env.XAI_API_KEY = savedKey; delete process.env.ADAPTIVE_PROVIDER;
  check(llm.adaptiveProvider() === 'gemini', 'DEFAULT: with ADAPTIVE_PROVIDER unset the previous (Gemini-gated) behaviour applies');

  // ================================================= read-only guarantee
  const before = await prisma.topicMastery.findMany({ where: { userId: S.id }, orderBy: { topicId: 'asc' } });
  verify(); geminiFn = () => gem(JSON.stringify({ summary: 'again', nextStep: null }));
  await api('POST', '/api/ai/advisor', S.token, { courseId: course.id, refresh: true });
  const after = await prisma.topicMastery.findMany({ where: { userId: S.id }, orderBy: { topicId: 'asc' } });
  check(JSON.stringify(before) === JSON.stringify(after), 'READ-ONLY: recommendations never change mastery');

  check(calls.other.length === 0, 'NO REAL NETWORK: no request left the mock hosts', calls.other.join(', '));
  unverify(); server.close(); await prisma.$disconnect();
  console.info(`\n${passed} passed, ${failed} failed (Gemini Adaptive Learning + Groq tutor, mocks, minova_test)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack || e.message)); process.exit(1); });
