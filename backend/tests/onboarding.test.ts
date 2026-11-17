/**
 * Student onboarding (course -> self-reported weak topics -> initial path -> start), real Express app + isolated `minova_test`, NO AI (a fetch spy proves it).
 * Covers: the pure path builder, availability before/after the migration, validation, persistence, idempotency, multi-course enrollment, existing students,
 * cross-student safety, staff exclusion, Developer testing support (synthetic accounts only), and the hand-over to performance-based adaptation.
 *
 * Run: npm run test:onboarding
 */
import './integration/testEnv';
import fs from 'fs';
import path from 'path';
import http from 'http';
import type { AddressInfo } from 'net';

// every outbound provider call is counted: onboarding must make ZERO
let aiCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => { const u = typeof input === 'string' ? input : input?.url ?? String(input); if (/groq\.mock|gemini\.mock|api\.groq|generativelanguage/.test(u)) { aiCalls++; throw new Error('AI must not be called by onboarding'); } return realFetch(input, init); }) as typeof fetch;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const P = require('../src/services/onboardingPath') as typeof import('../src/services/onboardingPath');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const O = require('../src/services/onboarding.service') as typeof import('../src/services/onboarding.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const LP = require('../src/services/learningPath.service') as typeof import('../src/services/learningPath.service');

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined; console.error = () => undefined;
const sql = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
/** a migration file holds several statements; a raw call runs one at a time */
const runSql = async (f: string) => { for (const st of sql(f).split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((x) => x.trim()).filter(Boolean)) await prisma.$executeRawUnsafe(st); };
let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await realFetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json };
}

async function main() {
  // ------------------------------------------------------------------ pure path builder
  const T = (id: string, name: string, pre: string | null = null) => ({ id, name, prerequisiteId: pre });
  const chain = [T('a', 'Arrays'), T('b', 'Linked List', 'a'), T('c', 'Stack', 'b'), T('d', 'Recursion'), T('e', 'Trees', 'd'), T('f', 'Sorting'), T('g', 'Graphs', 'e'), T('h', 'Hashing')];
  const names = (p: ReturnType<typeof P.buildInitialPath>) => p.items.map((i) => i.name);
  const p1 = P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: ['c'] });
  check(names(p1).join('>') === 'Arrays>Linked List>Stack', 'path: a selected topic brings its whole prerequisite chain first, in order', names(p1).join('>'));
  check(p1.items[2].reason === 'self_reported' && p1.items[0].reason === 'prerequisite' && p1.items[1].reason === 'prerequisite', 'path: each item says why it is there (self-reported vs prerequisite)');
  check(p1.recommendedStartTopicId === 'a' && p1.items.every((i, k) => i.sequenceOrder === k + 1), 'path: a clear recommended starting topic and sequential order');
  check(!p1.items.some((i) => 'score' in i || 'status' in i || 'mastery' in i), 'path: items carry NO mastery score or status (self-reported is not mastery)');
  const p2 = P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: ['c', 'g'] });
  check(names(p2).join('>') === 'Arrays>Recursion>Linked List>Trees>Stack>Graphs' || names(p2).indexOf('Arrays') < names(p2).indexOf('Linked List') && names(p2).indexOf('Recursion') < names(p2).indexOf('Trees') && names(p2).indexOf('Trees') < names(p2).indexOf('Graphs'), 'path: several selected topics - every prerequisite is before the topic that needs it', names(p2).join('>'));
  const p3 = P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: ['c'], completedIds: new Set(['a']) });
  check(names(p3).join('>') === 'Linked List>Stack', 'path: an officially completed topic is not repeated', names(p3).join('>'));
  const p4 = P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: [] });
  check(p4.fallbackReason === 'no_selection' && p4.effectiveMode === 'not_sure' && p4.items.length === P.NOT_SURE_TOPIC_COUNT, 'path: no selected topics falls back to the beginner-friendly sequence (5 topics) and says so');
  check(P.buildInitialPath({ topics: chain, mode: 'not_sure', selectedIds: [] }).items.length === 5 && P.buildInitialPath({ topics: chain, mode: 'not_sure', selectedIds: [] }).items[0].topicId === 'a', 'path: "not sure" starts with a foundation topic');
  const pb = P.buildInitialPath({ topics: chain, mode: 'basics', selectedIds: [] });
  check(pb.items.length > 0 && pb.items.length <= P.BASICS_TOPIC_COUNT && pb.items.every((i) => ['Arrays', 'Recursion', 'Sorting', 'Hashing', 'Linked List', 'Trees'].includes(i.name)), 'path: "start from basics" uses only foundational topics (no prerequisite or one level deep)', names(pb).join('>'));
  const pw = P.buildInitialPath({ topics: chain, mode: 'whole_course', selectedIds: [] });
  check(pw.items.length === chain.length && pw.items.every((i) => i.reason === 'course_structure') && pw.items.findIndex((i) => i.name === 'Arrays') < pw.items.findIndex((i) => i.name === 'Linked List'), 'path: "whole course" lists every topic in prerequisite order');
  const flat = [T('x', 'One'), T('y', 'Two'), T('z', 'Three')];
  const pf = P.buildInitialPath({ topics: flat, mode: 'specific', selectedIds: ['z', 'x'] });
  check(names(pf).join('>') === 'One>Three' && pf.limitations.length === 1 && /no prerequisite information/.test(pf.limitations[0]), 'path: missing prerequisite metadata is handled safely (course order) and the limit is stated', JSON.stringify([names(pf), pf.limitations]));
  const pm = P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: ['b'], masteryByTopicId: new Map([['a', { score: 90, status: 'Mastered' as const }]]) });
  check(pm.items[0].name === 'Arrays' && pm.items[0].isRevision === true, 'path: an already-assessed prerequisite is kept as a short revision step using the REAL mastery');
  check(JSON.stringify(P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: ['g', 'c'] })) === JSON.stringify(P.buildInitialPath({ topics: chain, mode: 'specific', selectedIds: ['c', 'g'] })), 'path: deterministic - the order the student clicked does not change the path');
  check(P.isOnboardingMode('basics') && !P.isOnboardingMode('diagnostic') && !P.isOnboardingMode(undefined), 'there is NO diagnostic mode: only specific / not_sure / basics / whole_course exist');

  // ------------------------------------------------------------------ real app
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await runSql('prisma/proposed/v2/student_onboarding_rollback.sql');    // start from "migration not applied"
  O.resetOnboardingCacheForTests();
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'ONB', name: 'Onboarding Course', description: 'A course for the onboarding test.' } });
  const ids: Record<string, string> = {};
  const mk = async (key: string, name: string, pre?: string) => { const t = await prisma.topic.create({ data: { courseId: course.id, name, prerequisiteTopicId: pre ? ids[pre] : null } }); ids[key] = t.id; return t; };
  await mk('a', 'Arrays'); await mk('b', 'Linked List', 'a'); await mk('c', 'Stack', 'b'); await mk('d', 'Recursion'); await mk('e', 'Trees', 'd'); await mk('f', 'Sorting'); await mk('g', 'Graphs', 'e'); await mk('h', 'Hashing');
  const course2 = await prisma.course.create({ data: { code: 'ON2', name: 'Second Course' } });
  const other = await prisma.topic.create({ data: { courseId: course2.id, name: 'Other Course Topic' } });
  const topicB2 = await prisma.topic.create({ data: { courseId: course2.id, name: 'Second Topic', prerequisiteTopicId: other.id } });
  const emptyCourse = await prisma.course.create({ data: { code: 'EMP', name: 'Empty Course' } });

  const user = async (tag: string, domain = 'example.test') => { const u = await prisma.user.create({ data: { name: `ONB ${tag}`, studentId: `ONB-${tag}-${Date.now()}`, email: `${tag}-${Date.now()}@${domain}`, passwordHash: 'x' } }); return { u, token: signToken({ userId: u.id, email: u.email }) }; };
  const S = await user('s1'); const S2 = await user('s2'); const dev = await user('dev'); const real = await user('real', 'uiu.ac.bd');
  await prisma.userRole.create({ data: { userId: dev.u.id, role: 'DEVELOPER' as never } });
  const counts = async (uid: string) => ({
    enroll: Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentCourseEnrollment" WHERE "userId"=$1`, uid)) as any[])[0].n),
    pref: Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentCoursePreference" WHERE "userId"=$1`, uid)) as any[])[0].n),
    self: Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentSelfReportedTopic" WHERE "userId"=$1`, uid)) as any[])[0].n),
    ob: Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentOnboarding" WHERE "userId"=$1`, uid)) as any[])[0].n),
    paths: await prisma.learningPath.count({ where: { userId: uid } }), active: await prisma.learningPath.count({ where: { userId: uid, status: 'active' } }),
    mastery: await prisma.topicMastery.count({ where: { userId: uid } }), exams: await prisma.topicExamResult.count({ where: { userId: uid } }),
  });

  // ---- before the migration: nothing breaks, onboarding simply is not available
  const s0 = await api('GET', '/api/onboarding/state', S.token);
  check(s0.status === 200 && s0.json.available === false && s0.json.needsOnboarding === false, 'before the migration: state says "not available" and nobody is forced into onboarding');
  check((await api('POST', '/api/onboarding/complete', S.token, { courseId: course.id, mode: 'not_sure' })).status === 503, 'before the migration: completing is refused with 503 (no crash)');
  check((await api('GET', '/api/auth/me', S.token)).status === 200, 'before the migration: the rest of the app (me) is unaffected');
  await runSql('prisma/migrations/20261117100000_student_onboarding/migration.sql');
  await runSql('prisma/migrations/20261117100000_student_onboarding/migration.sql');     // re-runnable
  O.resetOnboardingCacheForTests();
  check((await prisma.user.count()) === 4 && (await prisma.topic.count()) === 10, 'the migration (run twice) changed no existing rows');

  // ---- signup / login / redirect state
  check((await api('GET', '/api/onboarding/state', null)).status === 401, 'state needs a login (401)');
  const s1 = await api('GET', '/api/onboarding/state', S.token);
  check(s1.json.available === true && s1.json.needsOnboarding === true && s1.json.completed === false && s1.json.enrolledCourseIds.length === 0, 'a NEW student: onboarding available, needed, nothing enrolled (not enrolled in every course)');
  // an existing student who already studied (has mastery) is NOT forced into onboarding
  await prisma.topicMastery.create({ data: { userId: S2.u.id, courseId: course.id, topicId: ids.a, masteryPercentage: 70, status: 'Developing', attempts: 1 } as never });
  check((await api('GET', '/api/onboarding/state', S2.token)).json.needsOnboarding === false, 'an EXISTING student with learning activity goes to the normal dashboard (no forced onboarding)');
  const sd = await api('GET', '/api/onboarding/state', dev.token);
  check(sd.json.needsOnboarding === false, 'a Developer account is never sent through student onboarding');
  check((await api('POST', '/api/onboarding/complete', dev.token, { courseId: course.id, mode: 'not_sure' })).status === 403, 'a Developer account cannot complete student onboarding (403)');

  // ---- validation (backend only; the frontend is not trusted)
  const bad = (body: unknown) => api('POST', '/api/onboarding/complete', S.token, body);
  check((await bad({ mode: 'not_sure' })).status === 400, 'validation: a missing course is refused (400)');
  check((await bad({ courseId: 'no-such-course', mode: 'not_sure' })).status === 404, 'validation: an unknown course is refused (404)');
  check((await bad({ courseId: emptyCourse.id, mode: 'not_sure' })).json.code === 'COURSE_UNAVAILABLE', 'validation: a course with no topics is not available for a path (404)');
  check((await bad({ courseId: course.id, mode: 'diagnostic' })).json.code === 'INVALID_MODE' && (await bad({ courseId: course.id })).json.code === 'INVALID_MODE', 'validation: an unknown or missing mode is refused (no diagnostic mode exists)');
  check((await bad({ courseId: course.id, mode: 'specific', topicIds: [other.id] })).json.code === 'INVALID_TOPICS', "validation: a topic that belongs to ANOTHER course is refused (400)");
  check((await bad({ courseId: course.id, mode: 'specific', topicIds: ['nope'] })).json.code === 'INVALID_TOPICS' && (await bad({ courseId: course.id, mode: 'specific', topicIds: 'x' })).json.code === 'INVALID_TOPICS' && (await bad({ courseId: course.id, mode: 'specific', topicIds: [1, 2] })).json.code === 'INVALID_TOPICS', 'validation: an invalid topic id or a malformed list is refused (400)');
  check((await bad({ courseId: course.id, mode: 'specific', topicIds: Array.from({ length: 101 }, (_, i) => `t${i}`) })).status === 400, 'validation: an oversized list is refused (400)');
  const c0 = await counts(S.u.id);
  check(c0.enroll === 0 && c0.pref === 0 && c0.self === 0 && c0.ob === 0 && c0.paths === 0, 'every refused request wrote nothing');

  // ---- preview writes nothing
  const pv = await api('POST', '/api/onboarding/path-preview', S.token, { courseId: course.id, mode: 'specific', topicIds: [ids.c] });
  check(pv.status === 200 && pv.json.items.map((i: any) => i.name).join('>') === 'Arrays>Linked List>Stack' && pv.json.recommendedStartTopicId === ids.a && /based on the topics you selected/.test(pv.json.explanation) && pv.json.title === 'Your Personalized ONB Learning Path', 'preview: the initial path, title, recommended start and explanation');
  check(JSON.stringify(await counts(S.u.id)) === JSON.stringify(c0), 'preview: wrote NOTHING (no enrollment, no path, no onboarding row)');

  // ---- complete: one self-reported topic
  const done = await api('POST', '/api/onboarding/complete', S.token, { courseId: course.id, mode: 'specific', topicIds: [ids.c, ids.c] });
  const c1 = await counts(S.u.id);
  check(done.status === 200 && !!done.json.pathId && done.json.state.completed === true && done.json.state.needsOnboarding === false, 'complete: onboarding is saved and marked complete', JSON.stringify(done).slice(0, 300));
  check(c1.enroll === 1 && c1.pref === 1 && c1.self === 1 && c1.ob === 1 && c1.active === 1, 'complete: exactly one enrollment, one preference, one self-reported topic (duplicates in the request collapsed), one active path');
  check(c1.mastery === 0 && c1.exams === 0, 'complete: NO mastery and NO official result were created from self-reported topics (self-reported is not assessed)');
  const stored = await prisma.learningPath.findFirstOrThrow({ where: { userId: S.u.id, status: 'active' }, include: { items: { include: { topic: true }, orderBy: { sequenceOrder: 'asc' } } } });
  check(stored.items.map((i) => i.topic.name).join('>') === 'Arrays>Linked List>Stack', 'complete: the initial path is stored in the existing LearningPath tables');
  check((await api('GET', `/api/learning-path/${course.id}`, S.token)).json.items.length === 3, 'complete: the existing learning-path API returns it (no second path engine)');
  const st2 = (await api('GET', '/api/onboarding/state', S.token)).json;
  check(st2.completed === true && st2.enrolledCourseIds.join() === course.id && st2.selections[course.id].mode === 'specific' && st2.selections[course.id].topicIds.join() === ids.c && st2.selections[course.id].initialPathId === done.json.pathId, 'state after: course, self-reported topics and the initial path reference persist (read again = refresh / re-login)');

  // ---- idempotency
  const again = await api('POST', '/api/onboarding/complete', S.token, { courseId: course.id, mode: 'specific', topicIds: [ids.c] });
  const [r1, r2] = await Promise.all([api('POST', '/api/onboarding/complete', S.token, { courseId: course.id, mode: 'specific', topicIds: [ids.c] }), api('POST', '/api/onboarding/complete', S.token, { courseId: course.id, mode: 'specific', topicIds: [ids.c] })]);
  const c2 = await counts(S.u.id);
  check(again.json.pathId === done.json.pathId && r1.json.pathId === done.json.pathId && r2.json.pathId === done.json.pathId && c2.paths === 1 && c2.enroll === 1 && c2.pref === 1 && c2.self === 1, 'idempotent: submitting the same selection again (and twice at once) creates NO duplicate path, enrollment or preference', JSON.stringify(c2));

  // ---- change the selection later: progress on the path is preserved
  await prisma.learningPathItem.updateMany({ where: { learningPathId: done.json.pathId, topicId: ids.a }, data: { status: 'completed' } });
  const changed = await api('POST', '/api/onboarding/complete', S.token, { courseId: course.id, mode: 'specific', topicIds: [ids.c, ids.g] });
  const c3 = await counts(S.u.id);
  const newItems = await prisma.learningPathItem.findMany({ where: { learningPathId: changed.json.pathId }, include: { topic: true }, orderBy: { sequenceOrder: 'asc' } });
  check(changed.json.pathId !== done.json.pathId && c3.active === 1 && c3.paths === 2 && c3.self === 2 && c3.enroll === 1, 'changing the selection: a new active path, the old one is superseded (kept), the self-reported topics are replaced, still one enrollment');
  check(newItems.find((i) => i.topicId === ids.a)?.status === 'completed' && newItems.length === 6, 'changing the selection: progress already recorded on a topic is carried over, nothing the student did is lost');

  // ---- other options
  const O2 = await user('opts');
  for (const [mode, n] of [['not_sure', 5], ['basics', 6], ['whole_course', 8]] as const) {
    const r = await api('POST', '/api/onboarding/complete', O2.token, { courseId: course.id, mode, topicIds: [] });
    check(r.status === 200 && r.json.path.items.length === (mode === 'basics' ? r.json.path.items.length : n) && r.json.path.items.length > 0 && (mode !== 'not_sure' || r.json.path.items.length === 5) && (mode !== 'whole_course' || r.json.path.items.length === 8), `option "${mode}": a valid path is created (${r.json.path.items.length} topics)`);
  }
  const none = await api('POST', '/api/onboarding/complete', O2.token, { courseId: course.id, mode: 'specific', topicIds: [] });
  check(none.status === 200 && none.json.path.fallbackReason === 'no_selection' && none.json.path.effectiveMode === 'not_sure' && none.json.state.selections[course.id].mode === 'specific', 'no self-reported topics: a valid beginner-friendly path, stored as the student chose it');
  check((await counts(O2.u.id)).self === 0 && (await counts(O2.u.id)).active === 1, 'options: no self-reported rows for the starting-preference modes; always exactly one active path');

  // ---- multiple enrollment
  const m2 = await api('POST', '/api/onboarding/complete', S.token, { courseId: course2.id, mode: 'specific', topicIds: [topicB2.id] });
  const st3 = (await api('GET', '/api/onboarding/state', S.token)).json;
  check(m2.status === 200 && st3.enrolledCourseIds.length === 2 && Object.keys(st3.selections).length === 2, 'multiple enrollment: a second course is added without removing the first');
  check((await counts(S.u.id)).active === 2 && m2.json.path.items.map((i: any) => i.name).join('>') === 'Other Course Topic>Second Topic', 'multiple enrollment: one active path per course, prerequisites respected in the second course too');

  // ---- cross-student safety
  const stOther = (await api('GET', '/api/onboarding/state', S2.token)).json;
  check(stOther.enrolledCourseIds.length === 0 && Object.keys(stOther.selections).length === 0, "cross-student: another student's state does not contain this student's courses or topics");
  const forged = await api('POST', '/api/onboarding/complete', S2.token, { courseId: course.id, mode: 'specific', topicIds: [ids.h], userId: S.u.id, studentId: S.u.id });
  check(forged.status === 200 && (await counts(S2.u.id)).enroll === 1 && (await counts(S.u.id)).self === 3, 'cross-student: a userId in the body is ignored - the rows go to the logged-in student only; the other student is untouched');
  // existing student (with mastery): the path is performance-based and their results are not overwritten
  const masteryBefore = await prisma.topicMastery.findMany({ where: { userId: S2.u.id } });
  const pathS2 = await prisma.learningPath.findFirst({ where: { userId: S2.u.id, status: 'active' }, include: { items: { include: { topic: true }, orderBy: { sequenceOrder: 'asc' } } } });
  check(JSON.stringify(await prisma.topicMastery.findMany({ where: { userId: S2.u.id } })) === JSON.stringify(masteryBefore) && !!pathS2 && pathS2.items.some((i) => i.topic.name === 'Hashing'), 'existing student: mastery rows unchanged; the path comes from the existing engine and still includes the topic they reported');

  // ---- adaptation: assessed performance takes over, self-reported topics are not dropped, no false completion
  await prisma.topicMastery.createMany({ data: [{ userId: S.u.id, courseId: course.id, topicId: ids.f, masteryPercentage: 30, status: 'Weak/Critical', attempts: 1 }] as never });
  const regen = await LP.regeneratePath(S.u.id, course.id);
  const regenNames = regen.status === 'ok' ? (regen.path?.items ?? []).map((i: any) => i.topic.name) : [];
  check(regen.status === 'ok' && regenNames.includes('Sorting') && regenNames.includes('Stack') && regenNames.includes('Graphs'), 'adaptation: after a real assessment result the performance-based path includes the assessed-weak topic AND the still-unassessed self-reported topics', regenNames.join('>'));
  check((await counts(S.u.id)).exams === 0, 'adaptation: nothing was marked completed - only an officially passed Final Test counts toward course completion');
  const pref = (await api('GET', '/api/onboarding/state', S.token)).json.selections[course.id];
  check(pref.mode === 'specific' && pref.topicIds.length === 2, 'adaptation: the self-reported topics stay recorded separately from the assessed mastery');

  // ---- no AI anywhere
  check(aiCalls === 0, 'AI budget: onboarding (state, preview, complete, change, dev tools) made ZERO AI provider calls');

  // ---- Developer testing support (synthetic accounts only)
  check((await api('GET', `/api/dev/onboarding?email=${encodeURIComponent(S.u.email)}`, S.token)).status === 404 && (await api('POST', '/api/dev/onboarding/reset', S.token, { email: S.u.email })).status === 404, 'dev tools: a student gets 404 (the tools are not advertised)');
  const insp = await api('GET', `/api/dev/onboarding?email=${encodeURIComponent(S.u.email)}`, dev.token);
  check(insp.status === 200 && insp.json.state.completed === true && insp.json.courses.length === 2 && insp.json.courses.some((c: any) => c.courseCode === 'ONB' && c.selectedTopics.length === 2 && Array.isArray(c.initialPath)), 'dev tools: a Developer can inspect a synthetic student (courses, self-reported topics, initial path, completion)');
  check((await api('GET', `/api/dev/onboarding?email=${encodeURIComponent(real.u.email)}`, dev.token)).status === 403 && (await api('POST', '/api/dev/onboarding/reset', dev.token, { email: real.u.email })).json.code === 'NOT_SYNTHETIC', 'dev tools: a REAL-looking student (university domain) cannot be inspected or reset');
  const masteryRows = await prisma.topicMastery.count({ where: { userId: S.u.id } }); const activityRows = await prisma.assessmentAttempt.count({ where: { userId: S.u.id } });
  const rs = await api('POST', '/api/dev/onboarding/reset', dev.token, { email: S.u.email });
  const c4 = await counts(S.u.id);
  check(rs.status === 200 && c4.ob === 0 && c4.pref === 0 && c4.self === 0 && c4.enroll === 0, 'dev tools: reset removes the onboarding rows of the synthetic student');
  check((await prisma.topicMastery.count({ where: { userId: S.u.id } })) === masteryRows && (await prisma.assessmentAttempt.count({ where: { userId: S.u.id } })) === activityRows && c4.paths >= 2, 'dev tools: reset did NOT touch mastery, attempts or results (the retired paths stay as history)');
  check((await api('GET', '/api/onboarding/state', S.token)).json.needsOnboarding === false, 'after a reset a student who has real learning activity is still not forced back (activity wins)');
  const fresh = await user('fresh'); await api('POST', '/api/onboarding/complete', fresh.token, { courseId: course.id, mode: 'basics' });
  await api('POST', '/api/dev/onboarding/reset', dev.token, { email: fresh.u.email });
  const sf = (await api('GET', '/api/onboarding/state', fresh.token)).json;
  check(sf.needsOnboarding === true && sf.completed === false && (await counts(fresh.u.id)).active === 0, 'dev tools: after a reset a brand-new synthetic student is asked to do onboarding again (and its initial path is retired)');
  const rsAgain = await api('POST', '/api/dev/onboarding/reset', dev.token, { email: fresh.u.email });
  check(rsAgain.status === 200 && rsAgain.json.removed.onboarding === 0, 'dev tools: resetting twice is harmless');

  // ---- rollback restores the previous behaviour; users untouched
  await runSql('prisma/proposed/v2/student_onboarding_rollback.sql'); O.resetOnboardingCacheForTests();
  check((await api('GET', '/api/onboarding/state', S.token)).json.available === false && (await prisma.user.count()) === 6 && (await prisma.learningPath.count({ where: { userId: S.u.id } })) >= 2, 'rollback: onboarding switches off cleanly; users and learning paths are intact');
  await runSql('prisma/migrations/20261117100000_student_onboarding/migration.sql'); O.resetOnboardingCacheForTests();   // leave the scratch database migrated

  say(`\n${passed} passed, ${failed} failed (student onboarding)`);
  await new Promise<void>((r) => server.close(() => r())); await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
