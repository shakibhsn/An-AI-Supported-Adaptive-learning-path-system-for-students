// One-off refactor helper: centralises the student-facing HTTP calls. From ONE route table it generates typed service modules, then rewrites every
// `apiFetch(...)` / `apiFetchRaw(...)` call site (parsed with the TypeScript compiler API, so generics, bodies and options are kept exactly) into a
// call of the matching service function. The HTTP method and URL then live only in the service. The admin console keeps its own adapter.
// Usage: node scripts/apiServices.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const DRY = process.argv.includes('--dry');

// [module file (from src), exported object, route pattern, HTTP method, function name, description]
const ROUTES = [
  ['services/api/learnerApi.ts', 'learnerApi', '/courses', 'GET', 'getCourses', 'every course in the catalogue'],
  ['services/api/learnerApi.ts', 'learnerApi', '/courses/:courseId/topics', 'GET', 'getTopics', "a course's topics"],
  ['services/api/learnerApi.ts', 'learnerApi', '/courses/:courseId/gaps', 'GET', 'getGaps', "the student's ranked learning gaps for a course"],
  ['services/api/learnerApi.ts', 'learnerApi', '/courses/:courseId/mastery-map', 'GET', 'getMasteryMap', 'per-topic mastery of a course'],
  ['services/api/learnerApi.ts', 'learnerApi', '/courses/:courseId/path-history', 'GET', 'getPathHistory', 'how the learning path changed'],
  ['services/api/learnerApi.ts', 'learnerApi', '/progress', 'GET', 'getProgress', 'progress of every course'],
  ['services/api/learnerApi.ts', 'learnerApi', '/progress/:courseId', 'GET', 'getCourseProgress', 'detailed progress of one course'],
  ['services/api/learnerApi.ts', 'learnerApi', '/profile/focus', 'GET', 'getFocus', 'current learning target per course'],
  ['services/api/learnerApi.ts', 'learnerApi', '/profile/summary', 'GET', 'getSummary', 'learning summary numbers'],
  ['services/api/learnerApi.ts', 'learnerApi', '/profile/activity?limit=:limit', 'GET', 'getActivity', 'recent learning activity'],
  ['services/api/learnerApi.ts', 'learnerApi', '/profile/insights', 'GET', 'getInsights', 'data-only insights across courses'],
  ['services/api/learnerApi.ts', 'learnerApi', '/profile/insights?courseId=:courseId', 'GET', 'getCourseInsights', 'data-only insights for one course'],
  ['services/api/learnerApi.ts', 'learnerApi', '/profile/assessment-improvement', 'GET', 'getAssessmentImprovement', 'first vs latest assessment per topic'],
  ['services/api/learnerApi.ts', 'learnerApi', '/learning-profile?courseId=:courseId', 'GET', 'getLearningProfile', 'strong / developing topics and time'],
  ['services/api/learnerApi.ts', 'learnerApi', '/learning-path/:courseId', 'GET', 'getLearningPath', 'the current learning path of a course'],
  ['services/api/learnerApi.ts', 'learnerApi', '/learning-path/generate', 'POST', 'generateLearningPath', 'build or refresh the learning path'],

  ['features/auth/services/authApi.ts', 'authApi', '/auth/login', 'POST', 'login', 'sign in'],
  ['features/auth/services/authApi.ts', 'authApi', '/auth/logout', 'POST', 'logout', 'sign out (server-side token revocation)'],
  ['features/auth/services/authApi.ts', 'authApi', '/auth/me', 'GET', 'me', 'the signed-in account'],
  ['features/auth/services/authApi.ts', 'authApi', '/auth/register', 'POST', 'register', 'create a student account'],
  ['features/auth/services/authApi.ts', 'authApi', '/auth/change-password', 'POST', 'changePassword', 'change the password'],
  ['features/auth/services/authApi.ts', 'authApi', '/auth/profile', 'POST', 'updateProfile', 'update the account name / student id'],

  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/topics/:topicId/exam/state', 'GET', 'getState', "a topic's Final Test card state"],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/topics/:topicId/exam/start', 'POST', 'start', 'start (or resume) an attempt'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId', 'GET', 'getAttempt', 'the running attempt (questions, server time)'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId/answer', 'PUT', 'saveAnswer', 'autosave one answer (revisioned)'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId/visibility', 'POST', 'reportVisibility', 'tab hidden / visible event'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId/tab-warning', 'POST', 'answerTabWarning', 'continue / submit after the first tab leave'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId/submit', 'POST', 'submit', 'submit the attempt'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId/result', 'GET', 'getResult', 'the graded result'],
  ['features/final-test/services/finalTestApi.ts', 'finalTestApi', '/exam-attempts/:attemptId/review', 'GET', 'getReview', 'answers and solutions (when review is allowed)'],

  ['features/assessments/services/assessmentApi.ts', 'assessmentApi', '/topics/:topicId/assessment/state', 'GET', 'getState', 'Easy / Medium / Hard state of a topic'],
  ['features/assessments/services/assessmentApi.ts', 'assessmentApi', '/topics/:topicId/assessment/start', 'POST', 'start', 'start a level'],
  ['features/assessments/services/assessmentApi.ts', 'assessmentApi', '/assessment-attempts/:attemptId/submit', 'POST', 'submit', 'submit a level'],
  ['features/assessments/services/assessmentApi.ts', 'assessmentApi', '/assessment-attempts/:attemptId/review', 'GET', 'getReview', 'review of a submitted level'],

  ['features/practice/services/practiceApi.ts', 'practiceApi', '/topics/:topicId/practice/next?count=:count', 'GET', 'next', 'next adaptive practice questions'],
  ['features/practice/services/practiceApi.ts', 'practiceApi', '/practice/submit', 'POST', 'submit', 'record practice answers'],
  ['features/practice/services/practiceApi.ts', 'practiceApi', '/courses/:courseId/follow-up', 'GET', 'getFollowUp', 'follow-up verification questions'],
  ['features/practice/services/practiceApi.ts', 'practiceApi', '/follow-up/submit', 'POST', 'submitFollowUp', 'submit the follow-up'],

  ['features/diagnostic/services/diagnosticApi.ts', 'diagnosticApi', '/courses/:courseId/diagnostic', 'GET', 'getQuestions', "a course's diagnostic"],
  ['features/diagnostic/services/diagnosticApi.ts', 'diagnosticApi', '/diagnostic/submit', 'POST', 'submit', 'submit the diagnostic'],

  ['features/materials/services/materialsApi.ts', 'materialsApi', '/courses/:courseId/materials', 'GET', 'list', "a course's materials grouped by topic"],
  ['features/materials/services/materialsApi.ts', 'materialsApi', '/materials/:materialId/complete', 'POST', 'complete', 'mark a material complete'],
  ['features/materials/services/materialsApi.ts', 'materialsApi', '/topics/:topicId/books', 'GET', 'books', 'recommended books (Open Library, via the server)'],

  ['features/ai-assistant/services/assistantApi.ts', 'assistantApi', '/ai/chat', 'POST', 'chat', 'one tutor chat message (Groq, server-side)'],
  ['features/adaptive-learning/services/adaptiveApi.ts', 'adaptiveApi', '/ai/advisor', 'POST', 'advisor', 'adaptive recommendations for a course'],
  ['features/study-plan/services/studyPlanApi.ts', 'studyPlanApi', '/ai/personalize', 'POST', 'personalize', 'AI study plan'],
  ['features/progress/services/progressApi.ts', 'progressApi', '/ai/analyze-progress', 'POST', 'analyze', 'AI progress insight'],

  ['features/testing/services/testingApi.ts', 'testingApi', '/testing-sessions', 'GET', 'sessions', 'Developer-granted testing sessions of the student'],
  ['features/testing/services/testingApi.ts', 'testingApi', '/testing-final-tests/:overrideId/start', 'POST', 'startFinalTest', 'start a testing Final Test'],
  ['features/testing/services/testingApi.ts', 'testingApi', '/testing-assessments/:overrideId/start', 'POST', 'startAssessment', 'start a testing level'],
  ['features/testing/services/testingApi.ts', 'testingApi', '/testing-assessment-attempts/:attemptId/submit', 'POST', 'submitAssessment', 'submit a testing level'],
  ['features/testing/services/testingApi.ts', 'testingApi', '/testing-assessment-attempts/:attemptId/result', 'GET', 'getAssessmentResult', 'result of a testing level'],
];

const params = (p) => [...p.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1]);
const toRegex = (p) => new RegExp('^' + p.replace(/[.?+*()[\]{}|^$\\]/g, (c) => '\\' + c).replace(/:[A-Za-z]+/g, '(\\u0000\\d+\\u0000|[^/?&\\u0000]+)') + '$');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) files.push(p); } })(SRC);
const used = new Map();           // key module|fn|raw -> route
const unmatched = [];
const edits = new Map();          // file -> [{start,end,text,module}]
for (const f of files) {
  if (/[\\/]features[\\/]admin[\\/]/.test(f) || /[\\/]services[\\/](api|studyguard)[\\/]/.test(f)) continue;
  const text = fs.readFileSync(f, 'utf8');
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && (n.expression.text === 'apiFetch' || n.expression.text === 'apiFetchRaw')) {
      const raw = n.expression.text === 'apiFetchRaw';
      const a0 = n.arguments[0];
      let pattern = ''; const exprs = [];
      const unwrap = (e) => (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'encodeURIComponent' ? e.arguments[0] : e).getText(sf);
      if (ts.isStringLiteral(a0) || ts.isNoSubstitutionTemplateLiteral(a0)) pattern = a0.text;
      else if (ts.isTemplateExpression(a0)) { pattern = a0.head.text; a0.templateSpans.forEach((s, i) => { exprs.push(unwrap(s.expression)); pattern += `\u0000${i}\u0000` + s.literal.text; }); }
      else { unmatched.push(`${path.relative(SRC, f)}: non-literal path ${a0.getText(sf)}`); return ts.forEachChild(n, visit); }
      let method = 'GET'; let rest = null;
      const a1 = n.arguments[1];
      if (a1) {
        if (!ts.isObjectLiteralExpression(a1)) { unmatched.push(`${path.relative(SRC, f)}: options not a literal for ${pattern}`); return ts.forEachChild(n, visit); }
        const keep = [];
        for (const pr of a1.properties) {
          if (ts.isPropertyAssignment(pr) && pr.name.getText(sf) === 'method') method = pr.initializer.getText(sf).replace(/['"]/g, '');
          else keep.push(pr.getText(sf));
        }
        rest = keep.length ? `{ ${keep.join(', ')} }` : null;
      }
      const route = ROUTES.find((r) => r[3] === method && toRegex(r[2]).test(pattern));
      if (!route) { unmatched.push(`${path.relative(SRC, f)}: ${method} ${pattern.replace(/\u0000\d+\u0000/g, '${…}')}`); return ts.forEachChild(n, visit); }
      const m = pattern.match(toRegex(route[2]));
      const args = m.slice(1).map((v) => { const ph = v.match(/^\u0000(\d+)\u0000$/); return ph ? exprs[+ph[1]] : /^\d+$/.test(v) ? v : JSON.stringify(v); });
      if (rest) args.push(rest);
      const fn = route[4] + (raw ? 'Raw' : '');
      used.set(`${route[0]}|${fn}`, { route, raw, fn });
      const typeArgs = n.typeArguments ? `<${n.typeArguments.map((t) => t.getText(sf)).join(', ')}>` : '';
      const list = edits.get(f) || []; list.push({ start: n.getStart(sf), end: n.getEnd(), text: `${route[1]}.${fn}${typeArgs}(${args.join(', ')})`, module: route[0], obj: route[1] }); edits.set(f, list);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
if (unmatched.length) { console.log('UNMATCHED (left unchanged):\n  ' + unmatched.join('\n  ')); }
// generate service modules (only functions that are actually used)
const byModule = new Map();
for (const v of used.values()) byModule.set(v.route[0], [...(byModule.get(v.route[0]) || []), v]);
for (const [mod, fns] of byModule) {
  const obj = fns[0].route[1];
  const needRaw = fns.some((f) => f.raw), needFetch = fns.some((f) => !f.raw);
  const imp = [needFetch && 'apiFetch', needRaw && 'apiFetchRaw', needFetch && 'type ApiOptions', needRaw && 'type RawOptions'].filter(Boolean).join(', ');
  const enc = (p) => p.replace(/:([A-Za-z]+)/g, (_, n) => `\${encodeURIComponent(String(${n}))}`);
  const body = fns.sort((a, b) => a.fn.localeCompare(b.fn)).map(({ route, raw, fn }) => {
    const ps = params(route[2]).map((p) => `${p}: ${/^(limit|count)$/.test(p) ? 'number | string' : 'string'}`);
    const opt = raw ? 'RawOptions' : 'ApiOptions';
    return `  /** ${route[3]} ${route[2]} - ${route[5]}. */\n  ${fn}: <T = unknown>(${[...ps, `options: Omit<${opt}, 'method'> = {}`].join(', ')}) => ${raw ? 'apiFetchRaw' : 'apiFetch'}<T>(\`${enc(route[2])}\`, { ...options, method: '${route[3]}' }),`;
  }).join('\n');
  const doc = mod.startsWith('services/') ? 'Learner data read by several features (courses, topics, gaps, progress, profile, learning path). Shared, so it lives outside the features.' : `HTTP endpoints of the ${mod.split('/')[1]} feature.`;
  const out = `/**\n * ${doc}\n * The ONLY place these URLs and methods are written; components call these functions. Token, headers, 401 handling and interrupted responses are\n * handled once by the shared client (services/api/client.ts). Generated from the route table in scripts/apiServices.mjs, then maintained by hand.\n */\nimport { ${imp} } from '@/services/api/client';\n\nexport const ${obj} = {\n${body}\n};\n`;
  if (!DRY) { fs.mkdirSync(path.dirname(path.join(SRC, mod)), { recursive: true }); fs.writeFileSync(path.join(SRC, mod), out); }
}
// apply call-site edits (back to front) and add the imports
let calls = 0;
for (const [f, list] of edits) {
  let text = fs.readFileSync(f, 'utf8');
  for (const e of list.sort((a, b) => b.start - a.start)) { text = text.slice(0, e.start) + e.text + text.slice(e.end); calls++; }
  const mods = [...new Map(list.map((e) => [e.module, e.obj])).entries()];
  const imports = mods.map(([mod, obj]) => `import { ${obj} } from '@/${mod.replace(/\.ts$/, '')}';`).join('\n');
  const lines = text.split('\n'); let last = -1; lines.forEach((l, i) => { if (/^import\s/.test(l)) last = i; });
  lines.splice(last + 1, 0, imports);
  if (!DRY) fs.writeFileSync(f, lines.join('\n'));
}
console.log(`${DRY ? '[dry] ' : ''}rewrote ${calls} call sites in ${edits.size} files; generated ${byModule.size} service modules with ${used.size} functions`);
