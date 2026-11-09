/**
 * Read-only audit of every course's syllabus.json against its course.json and question banks.
 *
 *   npx tsx scripts/validateSyllabus.ts            # validate + coverage report, exit 1 on any violation
 *
 * It never touches a database and never writes. It enforces the rules agreed for the UIU syllabus work:
 *  - CORE = named in the weekly outline (evidence + weeks required); only CORE is active and counted in paths/averages,
 *    except the one deliberate visible extension (Hashing).
 *  - OPTIONAL / EXTENSION are hidden by default and excluded from paths and averages.
 *  - nothing may claim instructor approval; no personal contact details may be stored.
 *  - display order (sortOrder) follows the weekly sequence.
 *  - every existing topic is accounted for (nothing silently dropped), planned topics are not yet in course.json.
 */

import fs from 'fs';
import path from 'path';

const COURSES_DIR = process.env.SYLLABUS_COURSES_DIR || path.join(__dirname, '../src/data/courses'); // override is used by the negative tests
const TIERS = new Set(['CORE', 'OPTIONAL', 'EXTENSION', 'UNVERIFIED']);
const problems: string[] = [];
const bad = (course: string, msg: string) => problems.push(`[${course}] ${msg}`);

interface ManifestTopic {
  name: string; status: 'existing' | 'planned'; tier: string; isActive: boolean; visibleExtension?: boolean;
  sortOrder: number; unit: string; weeks: number[]; primaryWeek?: number; evidence: string[];
  pathRules: { includeInAdaptivePaths: boolean; includeInCourseAverage: boolean };
  needsSubtopics?: string[]; subtopicsFromOutline?: string[]; pendingVerification?: string[];
  exam?: { eligible?: unknown; reason?: unknown };
}

const rows: Record<string, string | number>[] = [];

for (const folder of fs.readdirSync(COURSES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  const dir = path.join(COURSES_DIR, folder);
  const manifestPath = path.join(dir, 'syllabus.json');
  if (!fs.existsSync(manifestPath)) { bad(folder, 'syllabus.json is missing (a course must be checked against its official outline before students use it)'); continue; }
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { syllabusId: string; verification: { instructorConfirmed: boolean }; course: { platformCode: string }; topics: ManifestTopic[]; optionalFromUgc: { name: string; planned: boolean; isActive: boolean }[]; pendingVerification: string[] };
  const course = JSON.parse(fs.readFileSync(path.join(dir, 'course.json'), 'utf8')) as { code: string; topics: { name: string }[] };
  const assessment = fs.existsSync(path.join(dir, 'assessment.json')) ? (JSON.parse(fs.readFileSync(path.join(dir, 'assessment.json'), 'utf8')) as { topic: string }[]) : [];
  const text = fs.readFileSync(manifestPath, 'utf8');

  if (m.course.platformCode !== course.code) bad(folder, `platformCode ${m.course.platformCode} does not match course.json code ${course.code}`);
  if (m.verification.instructorConfirmed !== false) bad(folder, 'verification.instructorConfirmed must stay false until a real confirmation exists');
  if (/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(text) || /\b01[3-9]\d{8}\b/.test(text)) bad(folder, 'manifest contains an e-mail address or phone number (personal contact details are not stored)');

  const names = m.topics.map((t) => t.name);
  names.filter((n, i) => names.indexOf(n) !== i).forEach((n) => bad(folder, `duplicate topic "${n}"`));
  const orders = m.topics.map((t) => t.sortOrder);
  if (orders.some((o) => !Number.isInteger(o))) bad(folder, 'every topic needs an integer sortOrder');
  orders.filter((o, i) => orders.indexOf(o) !== i).forEach((o) => bad(folder, `duplicate sortOrder ${o}`));

  const courseTopics = new Set(course.topics.map((t) => t.name));
  for (const t of course.topics) if (!m.topics.some((x) => x.name === t.name)) bad(folder, `existing topic "${t.name}" is not accounted for in the manifest (nothing may be dropped silently)`);
  for (const t of m.topics) {
    if (!TIERS.has(t.tier)) bad(folder, `"${t.name}": invalid tier ${t.tier}`);
    if (t.status === 'existing' && !courseTopics.has(t.name)) bad(folder, `"${t.name}" is marked existing but is not in course.json`);
    if (t.status === 'planned' && courseTopics.has(t.name)) bad(folder, `"${t.name}" is marked planned but already exists in course.json`);
    // Full Topic Exam: every topic that exists today must state its eligibility LITERALLY, and the statement must agree with its own facts
    if (t.status === 'existing' && !t.exam) bad(folder, `existing topic "${t.name}" has no explicit exam.eligible decision`);
    if (t.exam) {
      if (typeof t.exam.eligible !== 'boolean') bad(folder, `"${t.name}": exam.eligible must be true or false`);
      if (typeof t.exam.reason !== 'string' || !t.exam.reason.trim()) bad(folder, `"${t.name}": exam.reason is required`);
      if (t.exam.eligible === true && !(t.tier === 'CORE' && t.isActive && t.pathRules.includeInAdaptivePaths)) bad(folder, `"${t.name}": exam.eligible=true contradicts its tier/isActive/path facts`);
    }
    if (t.tier === 'CORE') {
      if (!t.isActive) bad(folder, `CORE topic "${t.name}" must be active`);
      if (!t.evidence?.length) bad(folder, `CORE topic "${t.name}" has no outline evidence`);
      if (!t.weeks?.length || t.weeks.some((w) => !Number.isInteger(w) || w < 1 || w > 24)) bad(folder, `CORE topic "${t.name}" needs weeks within 1-24`);
      if (!t.pathRules.includeInAdaptivePaths || !t.pathRules.includeInCourseAverage) bad(folder, `CORE topic "${t.name}" must count in paths and averages`);
      if (t.sortOrder >= 900) bad(folder, `CORE topic "${t.name}" has a hidden-range sortOrder`);
    } else {
      if (t.pathRules.includeInAdaptivePaths || t.pathRules.includeInCourseAverage) bad(folder, `non-CORE topic "${t.name}" must be excluded from paths and averages`);
      if (t.isActive && !(t.tier === 'EXTENSION' && t.visibleExtension)) bad(folder, `non-CORE topic "${t.name}" must be hidden by default (only a flagged visible extension may be active)`);
      if (t.tier === 'UNVERIFIED') bad(folder, `"${t.name}" is UNVERIFIED and must not be left as a topic - resolve or list it under pendingVerification`);
    }
  }
  // display order follows the weekly sequence
  const core = m.topics.filter((t) => t.tier === 'CORE').sort((a, b) => a.sortOrder - b.sortOrder);
  let last = 0;
  for (const t of core) {
    const w = t.primaryWeek ?? Math.min(...t.weeks);
    if (w < last) bad(folder, `sortOrder breaks the weekly sequence at "${t.name}" (week ${w} after week ${last})`);
    last = Math.max(last, w);
  }
  for (const o of m.optionalFromUgc) if (o.isActive || o.planned) bad(folder, `UGC-only item "${o.name}" must be inactive and not yet planned`);
  const unknown = [...new Set(assessment.map((a) => a.topic))].filter((n) => !m.topics.some((t) => t.name === n));
  if (unknown.length) bad(folder, `assessment questions reference topics missing from the manifest: ${unknown.join(', ')}`);

  const planned = m.topics.filter((t) => t.status === 'planned' && t.tier === 'CORE');
  const extend = m.topics.filter((t) => t.status === 'existing' && t.needsSubtopics?.length);
  const hidden = m.topics.filter((t) => !t.isActive);
  rows.push({
    course: m.course.platformCode,
    'core (existing)': m.topics.filter((t) => t.tier === 'CORE' && t.status === 'existing').length,
    'core (to author)': planned.length,
    'existing to extend': extend.length,
    'hidden by default': hidden.length,
    'visible extension': m.topics.filter((t) => t.tier === 'EXTENSION' && t.isActive).length,
    'UGC-only (not created)': m.optionalFromUgc.length,
    'pending verification notes': m.topics.reduce((n, t) => n + (t.pendingVerification?.length ?? 0), 0) + m.pendingVerification.length,
  });
}

console.table(rows);
const totals = rows.reduce((a, r) => a + Number(r['core (to author)']), 0);
console.log(`New CORE topics still to author across all courses: ${totals}`);
if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  problems.forEach((p) => console.log(`  - ${p}`));
  process.exit(1);
}
console.log('Syllabus manifests are consistent with the course data and the agreed rules.');
