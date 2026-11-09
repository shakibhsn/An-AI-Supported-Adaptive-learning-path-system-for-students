/** Child process for http.minovaTest.ts: with COURSE_EXAM_V2_ENABLED unset, none of the v2 routes exist (404) and the per-topic exam routes still do. */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'false';   // explicit: backend/.env may now set it to true and dotenv would not override a defined value
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

(async () => {
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const token = signToken({ userId: 'nobody', email: 'x@example.test' });
  const code = async (p: string, m = 'GET') => (await fetch(base + p, { method: m, headers: { Authorization: `Bearer ${token}` } })).status;
  const out = {
    state: await code('/api/course-exams/X/state'), start: await code('/api/course-exams/X/attempts', 'POST'), attempt: await code('/api/final-exam-attempts/x'),
    testing: await code('/api/testing-sessions'), bank: await code('/api/dev/question-bank/questions'), grading: await code('/api/dev/grading/stats'),
    perTopic: await code('/api/topics/none/exam/state'), health: await code('/health'),
    // a missing route answers Express's generic 404; the existing per-topic handler answers its own message
    perTopicBody: await (await fetch(base + '/api/topics/none/exam/state', { headers: { Authorization: `Bearer ${token}` } })).text(),
  };
  console.log('RESULT ' + JSON.stringify(out));
  server.close(); process.exit(0);
})();
