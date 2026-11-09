/**
 * Unit tests (no database): how a syllabus-manifest topic maps to Full Topic Exam eligibility - the documented rule, the
 * LITERAL manifest field, their cross-check, and guarantees about the real manifests.
 * Run: npx tsx tests/examSeedRules.test.ts   (part of `npm test`)
 */
import fs from 'fs';
import path from 'path';
import { deriveExamSettings, resolveExamSettings, ManifestTopic } from '../src/services/topicExamSeed.service';

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }

// ---- the documented rule --------------------------------------------------------------------------------------------
const core: ManifestTopic = { name: 'A', tier: 'CORE', isActive: true, pathRules: { includeInAdaptivePaths: true, includeInCourseAverage: true } };
let d = deriveExamSettings(core);
check(d.examEligible && d.isActive && d.studentVisible, 'rule: an active CORE topic in adaptive paths is eligible, active, visible');
const visibleExtension: ManifestTopic = { name: 'Visible extension', tier: 'EXTENSION', isActive: true, visibleExtension: true, pathRules: { includeInAdaptivePaths: false, includeInCourseAverage: false } };
d = deriveExamSettings(visibleExtension);
check(!d.examEligible && d.isActive && d.studentVisible, 'rule: a visible extension topic (the Hashing case) is VISIBLE but has no exam');
d = deriveExamSettings({ name: 'Inactive extension', tier: 'EXTENSION', isActive: false, pathRules: { includeInAdaptivePaths: false } });
check(!d.examEligible && !d.isActive && !d.studentVisible, 'rule: an inactive extension topic is hidden, inactive, no exam');
d = deriveExamSettings({ name: 'UGC-only', tier: 'OPTIONAL', isActive: false, pathRules: { includeInAdaptivePaths: false } });
check(!d.examEligible && !d.isActive && !d.studentVisible, 'rule: an optional UGC-only topic is hidden, inactive, no exam');
check(!deriveExamSettings({ name: 'Inactive core', tier: 'CORE', isActive: false }).examEligible, 'rule: an inactive CORE topic has no exam');
check(!deriveExamSettings({ name: 'Core outside paths', tier: 'CORE', isActive: true, pathRules: { includeInAdaptivePaths: false } }).examEligible, 'rule: a CORE topic excluded from adaptive paths has no exam');
check(!deriveExamSettings({ name: 'Optional but active', tier: 'OPTIONAL', isActive: true }).examEligible, 'rule: an active OPTIONAL topic still has no exam (only CORE does)');
check(deriveExamSettings({ name: 'No tier given', isActive: true }).examEligible, 'rule: an entry without a tier is treated as CORE');
d = deriveExamSettings(undefined);
check(d.examEligible && /no manifest entry/.test(d.reason), 'rule: a topic with no manifest entry gets the defaults and says so');
check(JSON.stringify(deriveExamSettings({ ...visibleExtension, name: 'Anything else' })) === JSON.stringify(deriveExamSettings(visibleExtension)), 'no topic name is hard-coded: the result depends only on the manifest fields');

// ---- the literal field and its cross-check ---------------------------------------------------------------------------
let r = resolveExamSettings({ ...core, exam: { eligible: true, reason: 'Stated by the manifest.' } });
check(r.source === 'explicit' && r.literal === true && r.examEligible && r.conflict === null && r.reason === 'Stated by the manifest.', 'literal true on an eligible topic: used, no conflict, the manifest\'s own reason is kept');
r = resolveExamSettings({ ...visibleExtension, exam: { eligible: false, reason: 'Visible extension, no exam.' } });
check(r.source === 'explicit' && r.literal === false && !r.examEligible && r.studentVisible && r.conflict === null, 'literal false on the visible extension: no exam, still visible, no conflict');
r = resolveExamSettings({ ...visibleExtension, exam: { eligible: true, reason: 'oops' } });
check(r.conflict !== null && /exam.eligible=true/.test(r.conflict), 'literal TRUE on an excluded extension conflicts with its own facts and is flagged (never silently included)');
r = resolveExamSettings({ ...core, exam: { eligible: false, reason: 'Owner exclusion.' } });
check(r.conflict !== null && r.examEligible === false && r.literal === false, 'literal FALSE on a topic the rule would include conflicts and is flagged (the seed stops and asks)');
r = resolveExamSettings({ ...core, exam: { eligible: 'yes' as never } });
check(r.conflict !== null && /not true\/false/.test(r.conflict) && r.source === 'derived', 'a non-boolean literal is flagged');
r = resolveExamSettings(core);
check(r.source === 'derived' && r.literal === null && r.conflict === null && r.examEligible, 'no literal field: derived by the rule and marked as derived (the seed refuses to include it without --allow-derived)');

// ---- guarantees about the real manifests -----------------------------------------------------------------------------
const root = path.join(__dirname, '../src/data/courses');
let existing = 0, literalOk = 0, eligible = 0, excluded = 0;
const problems: string[] = [];
for (const c of fs.readdirSync(root)) {
  const f = path.join(root, c, 'syllabus.json');
  if (!fs.existsSync(f)) continue;
  for (const t of (JSON.parse(fs.readFileSync(f, 'utf8')).topics || []) as (ManifestTopic & { status?: string })[]) {
    if (t.status !== 'existing') continue;
    existing++;
    const x = resolveExamSettings(t);
    if (x.source === 'explicit' && x.conflict === null) literalOk++; else problems.push(`${c}/${t.name}: ${x.conflict || 'no literal field'}`);
    if (x.examEligible) eligible++; else excluded++;
    if (typeof t.exam?.reason !== 'string' || !(t.exam.reason as string).trim()) problems.push(`${c}/${t.name}: no reason`);
  }
}
check(existing === 57 && literalOk === 57 && problems.length === 0, `all ${existing} existing topics carry a literal decision that agrees with their facts and has a reason`, problems.join('; ').slice(0, 300));
check(eligible === 48 && excluded === 9, `the literal decisions give exactly 48 eligible and 9 excluded (got ${eligible} / ${excluded})`);

console.log(`\n${passed} passed, ${failed} failed (exam eligibility seeding rules)`);
process.exit(failed ? 1 : 0);
