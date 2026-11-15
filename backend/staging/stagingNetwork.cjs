// Preloaded into the STAGING server process (node --require): the server may reach this machine and Open Library only.
// Open Library (public, keyless book search used by "Recommended Books"; not an AI provider) is allowed so books work in staging.
// Every other outside host is REFUSED and logged as "outbound_blocked" - so no Groq, Gemini, Anthropic or any other real service can be called.
const real = globalThis.fetch;
const ALLOWED = [/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/, /^https:\/\/(openlibrary\.org|covers\.openlibrary\.org)\//];
globalThis.fetch = async function (input, init) {
  const url = String(input && input.url ? input.url : input);
  if (ALLOWED.some((re) => re.test(url))) return real(input, init);
  globalThis.__blockedOutbound = (globalThis.__blockedOutbound || 0) + 1;
  console.error(JSON.stringify({ level: 'warn', event: 'staging.outbound_blocked', host: new URL(url).host }));
  throw new TypeError('outbound network blocked in staging: ' + new URL(url).host);
};
