// Preloaded into the load-test SERVER process (NODE_OPTIONS=--require): the server can reach only this machine.
// Open Library (the tutor's book lookup, not an AI provider) is answered locally; any other outside host is refused, so no real Groq / Gemini / internet request is possible.
const real = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  const url = String(input && input.url ? input.url : input);
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(url)) return real(input, init);
  if (url.startsWith('https://openlibrary.org/')) return new Response(JSON.stringify({ docs: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  globalThis.__blockedOutbound = (globalThis.__blockedOutbound || 0) + 1;
  console.error(JSON.stringify({ level: 'warn', event: 'load_test.outbound_blocked', host: new URL(url).host }));
  throw new TypeError('outbound network blocked in the load test: ' + new URL(url).host);
};
