/**
 * MOCK Groq (OpenAI-compatible /v1/chat/completions) for load tests. Never contacts any real provider.
 * Behaves like the free tier the pilot uses: a requests-per-minute limit (429 + retry-after when exceeded) and realistic latency.
 *   node tests/load/mockGroq.cjs <port> [rpm=30] [minMs=700] [maxMs=2500]
 * GET /stats returns calls, 429s, peak concurrency.
 */
const http = require('http');
const [port, rpm = '30', minMs = '700', maxMs = '2500'] = process.argv.slice(2);
const LIMIT = Number(rpm); const stamps = []; let calls = 0, ok = 0, limited = 0, inflight = 0, peak = 0;
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/stats') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ calls, ok, limited, peakConcurrency: peak })); }
  if (req.method === 'POST' && req.url === '/stats/reset') { calls = ok = limited = peak = 0; stamps.length = 0; res.writeHead(204); return res.end(); }
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    calls++;
    const now = Date.now(); while (stamps.length && now - stamps[0] > 60000) stamps.shift();
    if (stamps.length >= LIMIT) { limited++; res.writeHead(429, { 'content-type': 'application/json', 'retry-after': String(Math.ceil((60000 - (now - stamps[0])) / 1000)) }); return res.end(JSON.stringify({ error: { message: 'Rate limit reached (mock)' } })); }
    stamps.push(now); inflight++; peak = Math.max(peak, inflight);
    let input = {}; try { const j = JSON.parse(body); input = JSON.parse(j.messages[j.messages.length - 1].content); } catch { /* chat request */ }
    const max = Number(input.maxScore) || 5; const concepts = Array.isArray(input.expectedConcepts) ? input.expectedConcepts : [];
    const content = JSON.stringify({ earnedScore: Math.round(max * 0.6 * 10) / 10, matchedConcepts: concepts.slice(0, 1), feedback: 'Mock feedback: partially correct.' });
    const delay = Number(minMs) + Math.random() * (Number(maxMs) - Number(minMs));
    setTimeout(() => { inflight--; ok++; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 350, completion_tokens: 90 } })); }, delay);
  });
});
server.listen(Number(port), '127.0.0.1', () => console.log('mock groq on ' + port + ' rpm=' + LIMIT));
