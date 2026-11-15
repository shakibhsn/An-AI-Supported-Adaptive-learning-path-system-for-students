/**
 * MOCK Groq for the pre-Day-2 capacity AUDIT. Never contacts any real provider. OpenAI-compatible /v1/chat/completions.
 * It models the limits of the pilot key as documented (docs/ai-stabilization/REPORT.md, .env.example): requests per minute and TOKENS per minute, answering 429 +
 * retry-after when either is exceeded, and it records what the application sent, by task, so request counts and token use are MEASURED from the real prompts.
 *
 *   node tests/load/mockGroqAudit.cjs <port> <rpm=30> <tpm=8000> <tokenMode=actual|reserved>
 *
 * ASSUMPTIONS (printed in /stats): the reply length (output tokens) per task is fixed below, because no real model is called; input tokens are ~4 characters per
 * token of the prompt the app really built from the seeded data (a real student with more history has a larger digest, so input is, if anything, understated).
 * tokenMode "reserved" counts input + max_tokens against the per-minute token limit (a stricter reading of how providers pre-check a request); "actual" counts input + output.
 */
const http = require('http');
const [port, rpmS = '30', tpmS = '8000', mode = 'actual'] = process.argv.slice(2);
const RPM = Number(rpmS), TPM = Number(tpmS);
const OUT = { chat: Number(process.env.MOCK_OUT_CHAT || 700), personalize: Number(process.env.MOCK_OUT_PERSONALIZE || 900), analyze: Number(process.env.MOCK_OUT_ANALYZE || 250), adaptive: Number(process.env.MOCK_OUT_ADAPTIVE || 900), grade: Number(process.env.MOCK_OUT_GRADE || 200), other: 300 };
const TASK_OF = (sys) => (/contextual learning assistant/.test(sys) ? 'chat' : /educational learning assistant/.test(sys) ? 'personalize' : /grading a student's short written answer/.test(sys) ? 'grade' : /analyzing a student's real/.test(sys) ? 'analyze' : /Adaptive Learning Intelligence/.test(sys) ? 'adaptive' : 'other');
let acc = [];           // accepted requests in the last 60 s: { t, tokens }
let s;
const fresh = () => ({ calls: 0, accepted: 0, rejectedRpm: 0, rejectedTpm: 0, inflight: 0, peakInflight: 0, peakRpm: 0, peakTpm: 0, tokensIn: 0, tokensOut: 0, byTask: {}, firstAt: 0, lastAt: 0 });
s = fresh();
const sample = () => { const now = Date.now(); acc = acc.filter((a) => now - a.t <= 60000); };
http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/stats') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ...s, limits: { rpm: RPM, tpm: TPM, tokenMode: mode }, assumptions: { outputTokensByTask: OUT, inputTokens: '~4 characters per token of the real prompt' } })); }
  if (req.method === 'POST' && req.url === '/stats/reset') { s = fresh(); acc = []; res.writeHead(204); return res.end(); }
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const now = Date.now(); s.calls++; if (!s.firstAt) s.firstAt = now; s.lastAt = now;
    let j = {}; try { j = JSON.parse(body); } catch { /* ignore */ }
    const messages = j.messages || []; const sys = String((messages[0] && messages[0].content) || '');
    const task = TASK_OF(sys); const maxTokens = Number(j.max_tokens || j.max_completion_tokens || 1000);
    const inTok = Math.ceil(JSON.stringify(messages).length / 4); const outTok = Math.min(maxTokens, OUT[task] || OUT.other);
    const cost = mode === 'reserved' ? inTok + maxTokens : inTok + outTok;
    sample(); const usedTokens = acc.reduce((a, b) => a + b.tokens, 0);
    const bt = (s.byTask[task] ||= { calls: 0, accepted: 0, rejected: 0, tokensIn: 0, tokensOut: 0 }); bt.calls++;
    const reject = (reason, wait) => { s[reason]++; bt.rejected++; res.writeHead(429, { 'content-type': 'application/json', 'retry-after': String(Math.max(1, wait)), 'x-ratelimit-remaining-tokens': String(Math.max(0, TPM - usedTokens)), 'x-ratelimit-limit-tokens': String(TPM) }); res.end(JSON.stringify({ error: { message: 'Rate limit reached (mock): ' + reason, type: 'rate_limit_exceeded' } })); };
    if (acc.length >= RPM) return reject('rejectedRpm', Math.ceil((60000 - (now - acc[0].t)) / 1000));
    if (usedTokens + cost > TPM) return reject('rejectedTpm', Math.ceil((60000 - (now - (acc[0] ? acc[0].t : now))) / 1000));
    acc.push({ t: now, tokens: cost }); s.accepted++; bt.accepted++; bt.tokensIn += inTok; bt.tokensOut += outTok; s.tokensIn += inTok; s.tokensOut += outTok;
    s.peakRpm = Math.max(s.peakRpm, acc.length); s.peakTpm = Math.max(s.peakTpm, acc.reduce((a, b) => a + b.tokens, 0));
    s.inflight++; s.peakInflight = Math.max(s.peakInflight, s.inflight);
    const content = task === 'grade' ? JSON.stringify({ earnedScore: 1, matchedConcepts: [], feedback: 'Mock feedback.' })
      : task === 'adaptive' ? JSON.stringify({ summary: 'Mock summary of the evidence.', nextStep: { topic: 'Arrays', action: 'revise', reason: 'Mock reason.' }, priorityTopics: ['Arrays'], recommendedMaterials: [], nextGoal: 'Mock goal.', weakTopicRelationships: [], studyPlan: [{ topic: 'Arrays', activity: 'Revise the basics', minutes: 20 }], encouragement: 'Keep going.' })
      : task === 'personalize' ? JSON.stringify({ summary: 'Mock plan.', todaysPlan: [{ activity: 'Study Arrays', minutes: 20 }], topicGuidance: [{ topic: 'Arrays', whyItMatters: 'x', howToApproach: 'y', recommendedMaterialTitles: [] }], encouragement: 'Keep going.' })
      : 'Mock tutor reply. ' + 'This is a stand-in answer. '.repeat(3);
    const delay = 500 + outTok * 3 + Math.random() * 300;      // assumed provider latency: ~0.5 s + 3 ms per output token
    setTimeout(() => { s.inflight--; res.writeHead(200, { 'content-type': 'application/json', 'x-ratelimit-limit-tokens': String(TPM), 'x-ratelimit-remaining-tokens': String(Math.max(0, TPM - acc.reduce((a, b) => a + b.tokens, 0))) });
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: inTok, completion_tokens: outTok, total_tokens: inTok + outTok } })); }, delay);
  });
}).listen(Number(port), '127.0.0.1', () => console.log(`mock groq (audit) on ${port} rpm=${RPM} tpm=${TPM} mode=${mode}`));
