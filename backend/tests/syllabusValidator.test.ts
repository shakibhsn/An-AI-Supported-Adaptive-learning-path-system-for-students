/**
 * Negative tests: the syllabus validator must REJECT corrupted manifests. Each case copies the real
 * course data to a temp folder, applies one deliberate corruption, and expects exit code 1 plus a message.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}

const SRC = path.join(__dirname, '../src/data/courses');
const SCRIPT = path.join(__dirname, '../scripts/validateSyllabus.ts');
const TSX = path.join(__dirname, '../node_modules/tsx/dist/cli.mjs');

function run(dir: string) {
  const r = spawnSync(process.execPath, [TSX, SCRIPT], { env: { ...process.env, SYLLABUS_COURSES_DIR: dir }, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
function scratch(mutate: (dir: string) => void): ReturnType<typeof run> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syl-'));
  for (const c of fs.readdirSync(SRC)) {
    fs.mkdirSync(path.join(dir, c));
    for (const f of ['course.json', 'syllabus.json', 'assessment.json']) if (fs.existsSync(path.join(SRC, c, f))) fs.copyFileSync(path.join(SRC, c, f), path.join(dir, c, f));
  }
  mutate(dir);
  const res = run(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  return res;
}
const edit = (dir: string, course: string, fn: (m: any) => void) => {
  const p = path.join(dir, course, 'syllabus.json');
  const m = JSON.parse(fs.readFileSync(p, 'utf8'));
  fn(m);
  fs.writeFileSync(p, JSON.stringify(m, null, 2));
};

const base = run(SRC);
check(base.code === 0, 'the real manifests pass validation', base.out.slice(-300));

let r = scratch((d) => edit(d, 'dsa', (m) => { m.verification.instructorConfirmed = true; }));
check(r.code === 1 && /instructorConfirmed must stay false/.test(r.out), 'claiming instructor confirmation is rejected');

r = scratch((d) => edit(d, 'oop', (m) => { m.topics.find((t: any) => t.name === 'Threads').evidence = []; }));
check(r.code === 1 && /has no outline evidence/.test(r.out), 'a CORE topic without outline evidence is rejected');

r = scratch((d) => edit(d, 'os', (m) => { m.topics.find((t: any) => t.name === 'Linux Commands').status = 'existing'; }));
check(r.code === 1 && /marked existing but is not in course.json/.test(r.out), 'a planned topic mislabelled as existing is rejected');

r = scratch((d) => edit(d, 'spl', (m) => { m.topics.find((t: any) => t.name === 'Dynamic Memory').isActive = true; }));
check(r.code === 1 && /must be hidden by default/.test(r.out), 'an extension topic that is visible without the explicit flag is rejected');

r = scratch((d) => edit(d, 'ca', (m) => { m.pendingVerification.push('contact someone@cse.uiu.ac.bd'); }));
check(r.code === 1 && /e-mail address or phone number/.test(r.out), 'personal contact details in a manifest are rejected');

r = scratch((d) => edit(d, 'dbms', (m) => { m.topics.find((t: any) => t.name === 'Indexing').sortOrder = 5; }));
check(r.code === 1 && /breaks the weekly sequence/.test(r.out), 'a sortOrder that breaks the weekly sequence is rejected');

r = scratch((d) => { const p = path.join(d, 'dsa', 'course.json'); const c = JSON.parse(fs.readFileSync(p, 'utf8')); c.topics.push({ name: 'Brand New Topic', prerequisite: null }); fs.writeFileSync(p, JSON.stringify(c)); });
check(r.code === 1 && /not accounted for in the manifest/.test(r.out), 'a topic added to course.json without a manifest entry is rejected (nothing is silently unclassified)');

r = scratch((d) => edit(d, 'dsa', (m) => { m.topics = m.topics.filter((t: any) => t.name !== 'Hashing'); }));
check(r.code === 1 && /not accounted for in the manifest/.test(r.out), 'dropping an existing topic (Hashing) from the manifest is rejected');

// Full Topic Exam: the literal eligibility decision
r = scratch((d) => edit(d, 'dsa', (m) => { delete m.topics.find((t: any) => t.name === 'Arrays').exam; }));
check(r.code === 1 && /has no explicit exam.eligible decision/.test(r.out), 'an existing topic without a literal exam.eligible decision is rejected');

r = scratch((d) => edit(d, 'dsa', (m) => { m.topics.find((t: any) => t.name === 'Hashing').exam.eligible = true; }));
check(r.code === 1 && /exam.eligible=true contradicts/.test(r.out), 'marking the excluded visible extension (Hashing) eligible contradicts its own facts and is rejected');

r = scratch((d) => edit(d, 'oop', (m) => { m.topics.find((t: any) => t.name === 'Inheritance').exam.eligible = 'yes'; }));
check(r.code === 1 && /exam.eligible must be true or false/.test(r.out), 'a non-boolean exam.eligible is rejected');

r = scratch((d) => edit(d, 'os', (m) => { m.topics.find((t: any) => t.name === 'Deadlocks').exam.reason = ''; }));
check(r.code === 1 && /exam.reason is required/.test(r.out), 'an exam decision without a reason is rejected');

r = scratch((d) => edit(d, 'spl', (m) => { m.topics.find((t: any) => t.name === 'Dynamic Memory').exam.eligible = true; }));
check(r.code === 1 && /exam.eligible=true contradicts/.test(r.out), 'an inactive extension cannot be marked eligible');

console.log(`\n${passed} passed, ${failed} failed (syllabus validator negative tests)`);
process.exit(failed > 0 ? 1 : 0);
