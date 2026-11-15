/**
 * Proves the v2 tests can fail: applies one deliberate defect at a time to a v2 source file, runs the relevant test, expects it to FAIL,
 * and ALWAYS restores the original file (byte-for-byte, verified by hash). Run from backend/ with PGLITE_DIR set.
 */
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const mutations = [
  ['unlock ignores the Medium threshold', 'src/services/v2/courseExam.service.ts', "if (med === null || med < UNLOCK_THRESHOLDS.medium) need.push", "if (false) need.push", 'tests/v2/courseExam.db.test.ts'],
  ['official result written before review is settled', 'src/services/v2/courseExam.service.ts', "if (!prog.ready) { await tx.query(`UPDATE \"CourseExamAttempt\" SET status='review_pending'", "if (false) { await tx.query(`UPDATE \"CourseExamAttempt\" SET status='review_pending'", 'tests/v2/courseExam.db.test.ts'],
  ['cooldown not enforced', 'src/services/v2/courseExam.service.ts', "else if (cooldownUntil) lockReason = 'COOLDOWN'", "else if (false) lockReason = 'COOLDOWN'", 'tests/v2/courseExam.db.test.ts'],
  ['author may verify their own question', 'src/services/v2/questionBank.service.ts', "if (v.authorId === actor.id) fail('SELF_REVIEW'", "if (false) fail('SELF_REVIEW'", 'tests/v2/questionBank.db.test.ts'],
  ['publishing skips the outline check', 'src/services/v2/questionBank.service.ts', "if (v.outlineStatus !== 'IN_OUTLINE') fail(", "if (false) fail(", 'tests/v2/questionBank.db.test.ts'],
  ['testing code touches an official table', 'src/services/v2/testingExam.service.ts', "UPDATE \"TestingExamAttempt\" SET status='completed'", "UPDATE \"TestingExamAttempt\" SET status='completed' /* \"CourseExamResult\" */", 'tests/v2/testing.db.test.ts'],
  ['unverified questions allowed without the explicit policy', 'src/services/v2/testingExam.service.ts', "if (vs.some((v) => v.verificationStatus !== 'VERIFIED') && policy !== 'LISTED_ONLY')", "if (false)", 'tests/v2/testing.db.test.ts'],
  ['model marks accepted without evidence', 'src/services/v2/rubric.ts', "evidenceOk = ev.length >= 3 && textNorm.includes(ev);", "evidenceOk = true;", 'tests/v2/pure.test.ts'],
  ['worker concurrency not clamped to the shared gate', 'src/services/v2/gradingBudget.ts', "Math.min(wanted, shared - 2)", "wanted", 'tests/v2/pure.test.ts'],
  ['selection ignores the unseen-first rule and balance', 'src/services/v2/courseExamSelection.ts', "const order = shuffle(topicIds.filter((t) => (byTopic.get(t) ?? []).length > 0), rand);", "const order = topicIds.slice(0, 1);", 'tests/v2/pure2.test.ts'],
  ['a second tab leave does not submit the exam', 'src/services/v2/tabIntegrity.ts', "if (next.action === 'SUBMIT') {", "if (false) {", 'tests/v2/tabIntegrity.db.test.ts'],
  ['saving is allowed while the tab confirmation is open', 'src/services/v2/courseExam.service.ts', "if (savesBlocked(a)) return", "if (false) return", 'tests/v2/tabIntegrity.db.test.ts'],
  // (2026-11-08) the former mutant "exam saves fall back into the shared per-IP rate bucket" was retired: the general API limit is now keyed per
  // signed-in student, so that fallback is no longer harmful. These three mutants guard the replacement protections instead:
  ['the general API limit is shared by every student behind one address', 'src/app.ts', "? Number(process.env.API_PER_USER_PER_MIN) || 300 : 200),\n  keyGenerator: aiRateKey,", "? Number(process.env.API_PER_USER_PER_MIN) || 300 : 200),", 'tests/stabilityHardening.test.ts'],
  ['the login limit is per address instead of per account', 'src/app.ts', "  keyGenerator: authAccountKey,\n", "", 'tests/stabilityHardening.test.ts'],
  ['grading ignores the provider request budget', 'src/services/llm.service.ts', "if (!groqRpm.tryTake(isGrading ? gradingReserve() : 0)) throw new AiCallError('busy', 'AI request budget for this minute is used up');\n    const response", "if (!groqRpm.tryTake(0) && false) throw new AiCallError('busy', 'AI request budget for this minute is used up');\n    const response", 'tests/stabilityHardening.test.ts'],
  ['a testing assessment writes an official table', 'src/services/v2/testingAssessment.service.ts', "UPDATE \"TestingAssessmentAttempt\" SET status='completed'", "UPDATE \"TestingAssessmentAttempt\" SET status='completed' /* \"TopicMastery\" */", 'tests/v2/testingAssessment.db.test.ts'],
  ['a revoked grant can start a new testing assessment', 'src/services/v2/testingAssessment.service.ts', "if (ov.status === 'REVOKED') fail(", "if (false) fail(", 'tests/v2/testingAssessment.db.test.ts'],
  ['an expired grant can start a testing assessment', 'src/services/v2/testingAssessment.service.ts', "if (new Date(ov.expiresAt).getTime() <= clock().getTime()) fail(", "if (false) fail(", 'tests/v2/testingAssessment.db.test.ts'],
  ['a developer can grant a testing session to themselves', 'src/services/v2/testingExam.service.ts', "if (g.studentId === actor.id) fail(", "if (false) fail(", 'tests/v2/testingAssessment.db.test.ts'],
  ['a testing attempt can be graded twice', 'src/services/v2/testingAssessment.service.ts', "AND status='in_progress' AND answers IS NULL RETURNING", "AND status='in_progress' RETURNING", 'tests/v2/testingAssessment.db.test.ts'],
  ['a student can start a grant that belongs to someone else', 'src/services/v2/testingAssessment.service.ts', "if (!ov || ov.studentId !== studentId) fail('NOT_FOUND', 'No such testing session for this student.', 404);\n    if (ov.scopeType !== 'TOPIC_ASSESSMENT')", "if (!ov) fail('NOT_FOUND', 'No such testing session for this student.', 404);\n    if (ov.scopeType !== 'TOPIC_ASSESSMENT')", 'tests/v2/testingAssessment.db.test.ts'],
  ['a student can reach the content routes', 'src/middleware/v2.middleware.ts', "if (!isPrivileged(role)) return deny('not_privileged');", "if (false) return deny('not_privileged');", 'tests/v2/http.minovaTest.ts'],
  ['a locked exam can be started by a direct API call', 'src/services/v2/courseExam.service.ts', "if (!st.canStart) fail(", "if (false) fail(", 'tests/v2/http.minovaTest.ts'],
];
let ok = 0, bad = 0;
for (const [name, file, from, to, test] of mutations) {
  const p = path.join(root, file), before = sha(p), orig = fs.readFileSync(p, 'utf8');
  if (!orig.includes(from)) { console.log('SETUP ERROR (pattern not found): ' + name); bad++; continue; }
  let exit = 0;
  try {
    fs.writeFileSync(p, orig.replace(from, to));
    try { cp.execSync('npx tsx ' + test, { cwd: root, stdio: 'pipe', env: process.env, timeout: 280000 }); } catch (e) { exit = e.status || 1; }
  } finally { fs.writeFileSync(p, orig); }
  const restored = sha(p) === before;
  const caught = exit !== 0;
  console.log((caught && restored ? 'CAUGHT   ' : 'NOT CAUGHT ') + name + '  [' + test.split('/').pop() + ']' + (restored ? '' : '  !! FILE NOT RESTORED'));
  if (caught && restored) ok++; else bad++;
}
console.log(`\n${ok} of ${mutations.length} deliberate defects were caught by the tests; ${bad} problems`);
process.exit(bad ? 1 : 0);
