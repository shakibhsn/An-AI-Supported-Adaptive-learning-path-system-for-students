/**
 * Seeds TopicExamSettings (which topics have a Full Topic Exam) from each course's syllabus.json.
 *
 *   - DRY RUN by default: prints the plan and writes nothing.
 *   - CREATE-ONLY: a topic that already has a settings row is left alone (an admin's edit is never overwritten).
 *   - Nothing is ever deleted; only TopicExamSettings rows are created. No other table is touched.
 *   - Target database: DATABASE_URL from .env, optionally re-pointed with --target-db=<name>. Applying is allowed without
 *     extra ceremony ONLY on minova_test and on isolated check databases (minova_restore_check_* / minova_exam_migration_check_*).
 *     Any other database (e.g. studyguard) needs --approved-for-db=<that name>, which exists for the owner's explicit approval.
 *   - If the exam tables do not exist yet (dev before the migration) it can only dry-run.
 *   - The decision comes from the manifest's LITERAL field  "exam": { "eligible": true|false, "reason": "..." }.  It is cross-checked
 *     against the documented rule; any disagreement STOPS the run (exit 3). An eligible topic with no literal field is refused
 *     unless --allow-derived is passed (for topics added later); nothing is ever included silently.
 *
 *   npx tsx scripts/seedTopicExamSettings.ts                                   # dry run on .env's database
 *   npx tsx scripts/seedTopicExamSettings.ts --target-db=<check database> --apply
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { resolveExamSettings, ManifestTopic } from '../src/services/topicExamSeed.service';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const apply = process.argv.includes('--apply');
const allowDerived = process.argv.includes('--allow-derived');
const baseUrl = new URL(process.env.DATABASE_URL!);
const target = arg('target-db') || baseUrl.pathname.slice(1);
baseUrl.pathname = '/' + target;
baseUrl.search = '';
const FREELY_WRITABLE = /^(minova_test|minova_restore_check_\d+_\d+|minova_exam_migration_check_\d+_\d+)$/;

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: baseUrl.toString() } } });
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== target) throw new Error(`REFUSING: connected to "${current_database}", expected "${target}"`);
  if (apply && !FREELY_WRITABLE.test(target) && arg('approved-for-db') !== target) {
    console.log(`REFUSING --apply on "${target}": only test / isolated check databases are writable without the owner's explicit approval (--approved-for-db=${target}).`);
    process.exit(2);
  }
  const tableThere = ((await prisma.$queryRawUnsafe(`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='TopicExamSettings'`)) as unknown[]).length === 1;
  if (apply && !tableThere) { console.log('REFUSING --apply: the TopicExamSettings table does not exist in this database (migration not applied).'); process.exit(2); }
  console.log(`Database: ${current_database}   settings table: ${tableThere ? 'present' : 'absent (dry run only)'}   mode: ${apply ? 'APPLY' : 'DRY RUN (nothing is written)'}`);

  const courses = await prisma.course.findMany({ select: { id: true, code: true }, orderBy: { code: 'asc' } });
  const plan: { course: string; topicId: string; topic: string; s: ReturnType<typeof resolveExamSettings>; existing: boolean }[] = [];
  for (const c of courses) {
    const file = path.join(process.env.SYLLABUS_COURSES_DIR || path.join(__dirname, '../src/data/courses'), c.code.toLowerCase(), 'syllabus.json');
    const manifest: ManifestTopic[] = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).topics || []) : [];
    const byName = new Map(manifest.map((t) => [t.name, t]));
    const topics = await prisma.topic.findMany({ where: { courseId: c.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const existing = tableThere ? new Set((await prisma.topicExamSettings.findMany({ where: { topicId: { in: topics.map((t) => t.id) } }, select: { topicId: true } })).map((r) => r.topicId)) : new Set<string>();
    for (const t of topics) plan.push({ course: c.code, topicId: t.id, topic: t.name, s: resolveExamSettings(byName.get(t.name)), existing: existing.has(t.id) });
  }

  const pad = (s: string, n: number) => s.padEnd(n);
  for (const p of plan) if (!p.s.examEligible || !p.s.studentVisible || !p.s.isActive || p.existing) console.log(`  ${pad(p.course, 5)} ${pad(p.topic, 28)} eligible=${p.s.examEligible} active=${p.s.isActive} visible=${p.s.studentVisible}${p.existing ? '  [row already exists: kept]' : ''}  - ${p.s.reason}`);
  const conflicts = plan.filter((p) => p.s.conflict);
  const unexplicit = plan.filter((p) => p.s.examEligible && p.s.source !== 'explicit');
  console.log(`literal manifest decision present for ${plan.filter((p) => p.s.source === 'explicit').length} of ${plan.length} topics (eligible: ${plan.filter((p) => p.s.literal === true).length}, not eligible: ${plan.filter((p) => p.s.literal === false).length})`);
  if (conflicts.length) { conflicts.forEach((p) => console.log(`CONFLICT ${p.course} / ${p.topic}: ${p.s.conflict}`)); console.log('STOP: the manifest and its own facts disagree. Nothing was written.'); process.exit(3); }
  if (unexplicit.length && !allowDerived) { unexplicit.forEach((p) => console.log(`NOT EXPLICIT ${p.course} / ${p.topic}: eligible only by the derived rule, no literal exam.eligible in the manifest`)); console.log('STOP: an eligible topic must be stated literally in its manifest (or pass --allow-derived). Nothing was written.'); process.exit(3); }
  const todo = plan.filter((p) => !p.existing);
  console.log(`\n${plan.length} topics: ${plan.filter((p) => p.s.examEligible).length} eligible, ${plan.filter((p) => !p.s.examEligible).length} not eligible (of which visible: ${plan.filter((p) => !p.s.examEligible && p.s.studentVisible).length}, hidden/inactive: ${plan.filter((p) => !p.s.studentVisible).length}); rows to create: ${todo.length}, rows kept as they are: ${plan.length - todo.length}`);
  if (apply) {
    await prisma.topicExamSettings.createMany({ data: todo.map((p) => ({ topicId: p.topicId, examEligible: p.s.examEligible, isActive: p.s.isActive, studentVisible: p.s.studentVisible })), skipDuplicates: true });
    console.log(`Created ${todo.length} TopicExamSettings row(s).`);
  }
  await prisma.$disconnect();
}
main().catch((e) => { console.error(String(e.message || e).replace(/postgres(ql)?:\/\/[^\s]+/g, '[url]')); process.exit(1); });
