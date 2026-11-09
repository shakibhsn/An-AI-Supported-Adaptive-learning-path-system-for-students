// Offline only: builds prisma/proposed/v2/schema.v2.prisma (copy of schema.prisma + v2 models) and the generated SQL diff.
// Never connects to a database (dummy DATABASE_URL); never edits schema.prisma. Run from backend/.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const dir = path.join(__dirname, '..', 'prisma'), out = path.join(dir, 'proposed', 'v2');
let base = fs.readFileSync(path.join(dir, 'schema.prisma'), 'utf8');
const NL = String.fromCharCode(10);
const add = (model, lines) => {
  const start = base.indexOf('model ' + model + ' {');
  if (start < 0) throw new Error('no model ' + model);
  const m = /\r?\n\}/.exec(base.slice(start));
  const end = start + m.index;
  base = base.slice(0, end) + NL + lines.map((l) => '  ' + l).join(NL) + base.slice(end);
};
add('User', ['courseExamAttempts CourseExamAttempt[]', 'courseExamResults CourseExamResult[]', 'testingOverridesReceived TestingOverride[]', 'testingExamAttempts TestingExamAttempt[]']);
add('Course', ['examQuestions ExamQuestion[]', 'courseExamConfig CourseExamConfig?', 'courseExamTopics CourseExamTopic[]', 'courseExamAttempts CourseExamAttempt[]', 'courseExamResults CourseExamResult[]']);
add('Topic', ['examQuestions ExamQuestion[]', 'courseExamTopics CourseExamTopic[]']);
fs.writeFileSync(path.join(out, 'schema.v2.prisma'), base + '\n' + fs.readFileSync(path.join(out, 'models.v2.prisma'), 'utf8'));
const env = { ...process.env, DATABASE_URL: 'postgresql://127.0.0.1:1/offline' };
const run = (a) => cp.execSync('npx prisma ' + a, { cwd: path.join(__dirname, '..'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
console.log(run('validate --schema prisma/proposed/v2/schema.v2.prisma').trim());
const sql = run('migrate diff --from-schema-datamodel prisma/schema.prisma --to-schema-datamodel prisma/proposed/v2/schema.v2.prisma --script');
fs.writeFileSync(path.join(out, 'generated.sql'), sql);
console.log('generated.sql bytes', sql.length);
