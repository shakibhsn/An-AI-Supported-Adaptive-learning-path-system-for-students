/**
 * Learning resources: language column, language filter API, link classification (playlist / video / channel fallback),
 * a brand-new course needing no code, the idempotent stale-link update script, and tolerance of a database that does not
 * have the `language` column yet. Real Express app + real `minova_test` PostgreSQL. No network.
 *
 * Run: npm run test:materials
 */
import './integration/testEnv';
import http from 'http';
import type { AddressInfo } from 'net';
import fs from 'fs';
import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const R = require('../src/services/materialResource.service') as typeof import('../src/services/materialResource.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadAllCourses } = require('../src/data/courseDataLoader') as typeof import('../src/data/courseDataLoader');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { seedCourseContent } = require('../src/services/courseSeeder.service') as typeof import('../src/services/courseSeeder.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const U = require('../scripts/updateStaleMaterials') as typeof import('../scripts/updateStaleMaterials');

let passed = 0;
let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(cond: boolean, label: string, extra = '') { if (cond) { passed++; say(`PASS: ${label}`); } else { failed++; say(`FAIL: ${label} ${extra}`); } }
console.log = () => undefined;
console.warn = () => undefined;
console.error = () => undefined;

let base = '';
async function api(p: string, token: string | null) {
  const res = await fetch(`${base}${p}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json };
}
const dropColumn = fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261106090000_material_language/rollback.sql'), 'utf8').trim().replace(/;$/, '');
const addColumn = fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261106090000_material_language/migration.sql'), 'utf8').trim().replace(/;$/, '');

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  if (!(await R.materialLanguageSupported())) { say('FAIL: minova_test has no LearningMaterial.language column - apply the proposed migration to the TEST database first'); process.exit(1); }

  // ===== pure rules =====
  check(R.normalizeLanguage('bangla') === 'BN' && R.normalizeLanguage('Hindi') === 'HI' && R.normalizeLanguage('EN') === 'EN' && R.normalizeLanguage('english') === 'EN', 'language names and codes are accepted in any case');
  check(R.normalizeLanguage('French') === null && R.normalizeLanguage('') === null && R.normalizeLanguage(undefined) === null && R.normalizeLanguage(5) === null, 'anything else is not a language (no guessing)');
  const k = R.classifyMaterialUrl;
  check(k('https://www.youtube.com/playlist?list=PL123').linkKind === 'PLAYLIST' && k('https://www.youtube.com/playlist?list=PL123').embeddable, 'playlist link: PLAYLIST, embeddable');
  check(k('https://www.youtube.com/watch?v=abc').linkKind === 'VIDEO' && k('https://youtu.be/abc').linkKind === 'VIDEO' && k('https://m.youtube.com/watch?v=abc').embeddable, 'video links (watch, youtu.be, mobile): VIDEO, embeddable');
  check(k('https://www.youtube.com/@nesoacademy/playlists').linkKind === 'CHANNEL' && !k('https://www.youtube.com/@nesoacademy/playlists').embeddable, 'a channel index is CHANNEL and NOT embeddable (never presented as a playlist)');
  check(k('https://youtu.be/').linkKind === 'CHANNEL' && k('https://www.youtube.com/watch').linkKind === 'CHANNEL', 'a YouTube URL with no id is not embeddable');
  check(k('https://www.geeksforgeeks.org/x').linkKind === 'EXTERNAL' && k('not a url').linkKind === 'EXTERNAL' && !k('https://evil.test/watch?v=1&u=youtube.com').embeddable, 'other sites and garbage: EXTERNAL, not embeddable');
  const NESO = 'https://www.youtube.com/playlist?list=PLBlnK6fEyqRiVhbXDGLXDk_OQAeuVcp2O', GATE = 'https://www.youtube.com/playlist?list=PLxCzCOWd7aiGz9donHRrE9I3Mwn6XdP8p';
  const REG_FILE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'materialLanguages.json'), 'utf8')) as { verified: Record<string, { language?: string; verifiedBy?: string; evidence?: string }> };
  const OS_FILE = Object.values(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'courses', 'os', 'materials.json'), 'utf8')) as Record<string, { type: string; url: string; language?: string }[]>).flat();
  const OS_LANG = new Map(OS_FILE.map((m) => [m.url, R.normalizeLanguage(m.language)] as const));
  const expectLang = (url: string) => OS_LANG.get(url) ?? R.verifiedLanguageFor(url);   // a language written in the course data wins, otherwise a verified registry entry, otherwise none
  const OS_TOTAL = OS_FILE.length, OS_PL = OS_FILE.filter((m) => m.type === 'PLAYLIST').length;   // expected numbers come from the course data itself
  R.setVerifiedLanguageRegistryForTests(null); // the real file on disk
  check(Object.values(REG_FILE.verified).every((e) => !!R.normalizeLanguage(e.language) && !!(e.verifiedBy || '').trim() && !!(e.evidence || '').trim()), 'every entry of the shipped registry has a valid language, a named verifier and the evidence used');
  check(R.verifiedLanguageFor(NESO) === (R.normalizeLanguage(REG_FILE.verified[NESO]?.language) ?? null) && R.verifiedLanguageFor(GATE) === (R.normalizeLanguage(REG_FILE.verified[GATE]?.language) ?? null) && R.verifiedLanguageFor('https://www.youtube.com/watch?v=anything') === null, 'a language comes only from a verified registry entry for that exact URL; nothing is guessed from a channel name');
  R.setVerifiedLanguageRegistryForTests({
    [NESO]: { language: 'EN', verifiedBy: 'TEST FIXTURE', evidence: 'fixture' }, [GATE]: { language: 'HI', verifiedBy: 'TEST FIXTURE', evidence: 'fixture' },
    'u-no-verifier': { language: 'EN', verifiedBy: ' ', evidence: 'x' }, 'u-no-evidence': { language: 'EN', verifiedBy: 'me', evidence: '' }, 'u-bad-lang': { language: 'Klingon', verifiedBy: 'me', evidence: 'x' },
  });
  check(R.verifiedLanguageFor(NESO) === 'EN' && R.verifiedLanguageFor(GATE) === 'HI', 'a verified entry (language + verifier + evidence) is applied');
  check(R.verifiedLanguageFor('u-no-verifier') === null && R.verifiedLanguageFor('u-no-evidence') === null && R.verifiedLanguageFor('u-bad-lang') === null && R.verifiedLanguageFor('not-listed') === null, 'an entry with no verifier, no evidence or an invalid language is ignored; unlisted URLs stay NULL');

  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const user = await prisma.user.create({ data: { name: 'Mat', studentId: 'MAT-1', email: 'mat@example.test', passwordHash: 'x' } });
  const token = signToken({ userId: user.id, email: user.email });

  // ===== a real existing course (OS) seeded from its data folder, then a NEW course with no code change =====
  const osData = loadAllCourses().find((c) => c.meta.code === 'OS')!;
  const os = await seedCourseContent(prisma, osData);
  const all = await api(`/api/courses/${os.courseId}/materials`, token);
  check(all.status === 200 && all.json.flat.length === OS_TOTAL, 'OS materials load for a course seeded from its folder (every material of its data file)');
  check(all.json.flat.every((m: any) => 'language' in m && 'linkKind' in m && typeof m.embeddable === 'boolean'), 'every material reports language, linkKind and embeddable');
  const osVid = all.json.flat.filter((m: any) => m.type === 'PLAYLIST');
  check(osVid.length === OS_PL && osVid.every((m: any) => m.linkKind === 'PLAYLIST' && m.embeddable), 'every OS playlist is a real playlist and embeddable');
  const neso = osVid.filter((m: any) => m.language === 'EN'), gate = osVid.filter((m: any) => m.language === 'HI'), bangla = osVid.filter((m: any) => m.language === 'BN');
  check(osVid.every((m: any) => m.language === expectLang(m.url)), 'every playlist carries exactly the language written in the course data or given by a verified registry entry (or none); never guessed from the channel');
  check(all.json.flat.filter((m: any) => m.type === 'ARTICLE').every((m: any) => m.language === null), 'articles keep language null');

  const hi = await api(`/api/courses/${os.courseId}/materials?language=HI`, token);
  const en = await api(`/api/courses/${os.courseId}/materials?language=english`, token);
  const bn = await api(`/api/courses/${os.courseId}/materials?language=BN`, token);
  check(hi.json.flat.length === gate.length && hi.json.flat.every((m: any) => m.language === 'HI'), 'Hindi filter returns only Hindi resources');
  check(en.json.flat.length === neso.length && en.json.flat.every((m: any) => m.language === 'EN'), 'English filter (given as a word) returns only English resources');
  check(bn.status === 200 && bn.json.flat.length === bangla.length && bn.json.flat.every((m: any) => m.language === 'BN') && (bangla.length > 0 || bn.json.topics.length === 0), 'Bangla filter returns only the verified Bangla resources (an empty list when there are none: no fake playlists)');
  check((await api(`/api/courses/${os.courseId}/materials?language=klingon`, token)).status === 400, 'an unknown language is rejected (400)');
  check((await api(`/api/courses/${os.courseId}/materials`, null)).status === 401, 'unauthenticated: 401');

  // a brand-new course: added purely through data, no code, mixed languages incl. Bangla and a channel fallback
  const nc = await prisma.course.create({ data: { code: 'NEWC', name: 'Brand New Course' }, select: { id: true } });
  const nt = await prisma.topic.create({ data: { courseId: nc.id, name: 'First Topic' }, select: { id: true } });
  const mk = (title: string, type: string, url: string, language: string | null, sortOrder: number) =>
    prisma.learningMaterial.create({ data: { courseId: nc.id, topicId: nt.id, title, type, url, provider: 'YouTube', language, sortOrder }, select: { id: true } });
  await mk('Bangla playlist', 'PLAYLIST', 'https://www.youtube.com/playlist?list=PLbn', 'BN', 0);
  await mk('Hindi video', 'VIDEO', 'https://www.youtube.com/watch?v=hindi1', 'HI', 1);
  await mk('English playlist', 'PLAYLIST', 'https://www.youtube.com/playlist?list=PLen', 'EN', 2);
  await mk('Explore channel', 'PLAYLIST', 'https://www.youtube.com/@somechannel/playlists', null, 3);
  const nw = await api(`/api/courses/${nc.id}/materials`, token);
  check(nw.status === 200 && nw.json.flat.length === 4 && nw.json.topics.length === 1, 'a brand-new course is served by the same endpoint with no code change');
  const byTitle = Object.fromEntries(nw.json.flat.map((m: any) => [m.title, m]));
  check(byTitle['Explore channel'].linkKind === 'CHANNEL' && byTitle['Explore channel'].embeddable === false && byTitle['Explore channel'].language === null, 'the channel fallback is flagged CHANNEL, not embeddable, language unknown');
  check((await api(`/api/courses/${nc.id}/materials?language=BN`, token)).json.flat.map((m: any) => m.title).join() === 'Bangla playlist', 'new course: Bangla filter returns the Bangla playlist only');
  check((await api(`/api/courses/${nc.id}/materials?language=HI`, token)).json.flat.map((m: any) => m.title).join() === 'Hindi video', 'new course: Hindi filter returns the Hindi video only');
  const tp = await api(`/api/topics/${nt.id}/materials`, token);
  check(tp.status === 200 && tp.json.length === 4 && tp.json.every((m: any) => 'language' in m), 'the per-topic endpoint also reports language');

  // ===== stale-link update script =====
  const ccode = loadAllCourses().find((c) => c.meta.code === 'OS')!;
  // rebuild OS as a database seeded BEFORE the link fix: channel-index links in every video slot
  const osTopics = await prisma.topic.findMany({ where: { courseId: os.courseId }, select: { id: true, name: true } });
  const chan = (provider: string) => (/Neso/.test(provider) ? 'https://www.youtube.com/@nesoacademy/playlists' : 'https://www.youtube.com/@GateSmashers/playlists');
  const vids = await prisma.learningMaterial.findMany({ where: { courseId: os.courseId, type: 'PLAYLIST' }, select: { id: true, provider: true } });
  for (const v of vids) await prisma.learningMaterial.update({ where: { id: v.id }, data: { url: chan(v.provider || ''), title: 'old title', language: null }, select: { id: true } });
  const spare = await prisma.learningMaterial.create({ data: { courseId: os.courseId, topicId: osTopics[0].id, title: 'Hand-added valid video', type: 'VIDEO', url: 'https://www.youtube.com/watch?v=keepme', provider: 'YouTube (Neso Academy)', sortOrder: 99 }, select: { id: true } });
  const doneRow = await prisma.materialCompletion.create({ data: { userId: user.id, materialId: vids[0].id }, select: { id: true } });
  const beforeCount = await prisma.learningMaterial.count({ where: { courseId: os.courseId } });
  const beforeNonVideo = JSON.stringify(await prisma.learningMaterial.findMany({ where: { courseId: os.courseId, NOT: { type: { in: ['PLAYLIST', 'VIDEO'] } } }, orderBy: { id: 'asc' }, select: { id: true, title: true, url: true, language: true } }));

  const plan = await U.planChanges(prisma, true, ['OS']);
  const updates = plan.filter((c) => c.kind === 'UPDATE');
  check(updates.length === vids.length && plan.filter((c) => c.kind === 'INSERT').length === 0, 'dry run plans one in-place update per stale OS playlist slot and no inserts');
  const afterDry = await prisma.learningMaterial.count({ where: { courseId: os.courseId, url: { contains: 'playlist?list=' } } });
  check(afterDry === 0, 'a dry run writes nothing');
  check(!plan.some((c) => c.kind !== 'LANGUAGE' && (c as { id?: string }).id === spare.id), 'a valid hand-added link is never replaced (at most its empty language is filled)');

  await U.applyChanges(prisma, plan, true);
  const fixed = await prisma.learningMaterial.findMany({ where: { courseId: os.courseId, type: 'PLAYLIST' }, select: { id: true, url: true, language: true, provider: true } });
  check(fixed.length === vids.length && fixed.every((m) => R.classifyMaterialUrl(m.url).embeddable), 'after applying, every OS playlist is an embeddable playlist');
  check(fixed.every((m) => m.language === expectLang(m.url)), 'and carry their verified language (course data or registry)');
  check(new Set(fixed.map((m) => m.id)).size === vids.length && vids.every((v) => fixed.some((f) => f.id === v.id)), 'rows were updated in place (same ids)');
  check((await prisma.learningMaterial.count({ where: { courseId: os.courseId } })) === beforeCount, 'no row was added or removed (no duplicates)');
  check((await prisma.materialCompletion.count({ where: { id: doneRow.id } })) === 1, "a student's completion stays attached");
  check(JSON.stringify(await prisma.learningMaterial.findMany({ where: { courseId: os.courseId, NOT: { type: { in: ['PLAYLIST', 'VIDEO'] } } }, orderBy: { id: 'asc' }, select: { id: true, title: true, url: true, language: true } })) === beforeNonVideo, 'articles / practice / documents are byte-identical');
  const spareAfter = await prisma.learningMaterial.findUniqueOrThrow({ where: { id: spare.id }, select: { url: true, title: true } });
  check(spareAfter.url === 'https://www.youtube.com/watch?v=keepme' && spareAfter.title === 'Hand-added valid video', 'the hand-added link and title are unchanged after applying');
  const again = await U.planChanges(prisma, true, ['OS']);
  check(again.length === 0, 'running it again plans nothing (idempotent)');
  await U.applyChanges(prisma, again, true);
  check((await prisma.learningMaterial.count({ where: { courseId: os.courseId } })) === beforeCount, 'a second run changes nothing');
  void ccode;

  // CA keeps its unverified channel slots as clearly-flagged fallbacks
  const caData = loadAllCourses().find((c) => c.meta.code === 'CA')!;
  R.setVerifiedLanguageRegistryForTests(null); // real (empty) registry again
  const ca = await seedCourseContent(prisma, caData);
  const caAll = (await api(`/api/courses/${ca.courseId}/materials`, token)).json.flat;
  const caChannels = caAll.filter((m: any) => m.linkKind === 'CHANNEL');
  check(caAll.every((m: any) => m.language === R.verifiedLanguageFor(m.url)), 'CA seeded with the real registry: no resource received a language that is not a verified entry (nothing guessed)');
  check(caChannels.length === 8 && caChannels.every((m: any) => !m.embeddable && (m.type === 'PLAYLIST' || m.type === 'VIDEO')), 'CA: the 8 unverified slots stay available as CHANNEL fallbacks (not embeddable, not presented as playlists)');
  check((await U.planChanges(prisma, true, ['CA'])).length === 0, 'CA seeded fresh from its folder has nothing stale');

  // ===== a database WITHOUT the language column keeps working exactly as before =====
  await prisma.$executeRawUnsafe(dropColumn);
  R.resetMaterialLanguageSupportCache();
  check(!(await R.materialLanguageSupported()), 'column removed: support check reports false');
  const legacy = await api(`/api/courses/${nc.id}/materials`, token);
  check(legacy.status === 200 && legacy.json.flat.length === 4 && legacy.json.flat.every((m: any) => m.language === null), 'no language column: materials still load, language is null');
  check((await api(`/api/courses/${nc.id}/materials?language=BN`, token)).status === 200, 'no language column: the language filter degrades gracefully instead of failing');
  const done = await api(`/api/topics/${nt.id}/materials`, token);
  check(done.status === 200 && done.json.length === 4, 'no language column: per-topic endpoint works');
  const post = await fetch(`${base}/api/materials/${byTitle['Hindi video'].id}/complete`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  check(post.status === 200, 'no language column: marking a material complete works');
  check((await fetch(`${base}/api/profile/activity`, { headers: { Authorization: `Bearer ${token}` } })).status === 200, 'no language column: the profile activity endpoint does not break');
  const plan2 = await U.planChanges(prisma, false, ['OS']);
  check(Array.isArray(plan2), 'no language column: the update script still plans without language changes');
  await prisma.$executeRawUnsafe(addColumn);
  R.resetMaterialLanguageSupportCache();
  check(await R.materialLanguageSupported(), 'column restored');

  say(`\n${passed} passed, ${failed} failed (learning resources: language, filter, fallback links, update script)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
