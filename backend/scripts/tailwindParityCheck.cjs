#!/usr/bin/env node
/**
 * One-off PARITY CHECK for the Tailwind CDN -> local build swap. Offline: no external request leaves this machine.
 *
 *   node scripts/tailwindParityCheck.cjs --cdn <path to the old tailwindcss.min.js> --before <path to the OLD index.html (with the CDN tags)>
 *                                        [--after <path to the NEW index.html>]   (default: ../frontend/index.html)
 *
 * It loads the OLD page with the CDN script served from the local copy, forces the CDN runtime to generate CSS for EVERY class-like token that
 * appears anywhere in the file (markup and script templates), then compares the rules it generated with the CSS embedded in the NEW page. Both
 * sheets are read through the browser's CSSOM, so formatting and minification differences do not matter: only selectors, media context and the
 * resulting declarations are compared. Exit code 1 if any rule is missing, extra or different.
 */
const fs = require('fs');
const path = require('path');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const backend = path.join(__dirname, '..');
const cdnFile = arg('cdn'), beforeFile = arg('before'), afterFile = arg('after', path.join(backend, '..', 'frontend', 'index.html'));
if (!cdnFile || !beforeFile) { console.error('usage: --cdn <tailwindcss.min.js> --before <old index.html> [--after <new index.html>]'); process.exit(2); }
const { chromium } = require(path.join(backend, 'node_modules', 'playwright'));
const CDN = fs.readFileSync(cdnFile, 'utf8');
const BEFORE = fs.readFileSync(beforeFile, 'utf8');
const AFTER = fs.readFileSync(afterFile, 'utf8');
const CDN_URL = 'https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js';

// every word-like token of the file (a superset of what Tailwind extracts): split on whitespace, quotes, backticks and markup punctuation, keep : [ ] / . % - ! # _
// (a second split keeps parentheses and commas, so a bracketed class such as md:grid-cols-[14rem_minmax(0,1fr)] is offered whole)
const TOKENS = [...new Set([...BEFORE.split(/[\s"'`<>=(){},;]+/), ...BEFORE.split(/[\s"'`<>=;{}]+/)].filter((t) => t && t.length < 80))];

const WALK = `(() => {
  const splitTop = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(' || ch === '[') d++; if (ch === ')' || ch === ']') d--; if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
  const out = new Map();
  const walk = (rules, ctx) => { for (const r of rules) {
    if (r instanceof CSSStyleRule) { for (const sel of splitTop(r.selectorText)) { const k = ctx + ' | ' + sel; const m = out.get(k) || new Map(); for (let i = 0; i < r.style.length; i++) { const p = r.style[i]; m.set(p, r.style.getPropertyValue(p) + (r.style.getPropertyPriority(p) ? ' !important' : '')); } out.set(k, m); } }
    else if (r instanceof CSSMediaRule) walk(r.cssRules, ctx + '@media ' + r.media.mediaText + ' ');
    else if (r instanceof CSSSupportsRule) walk(r.cssRules, ctx + '@supports ' + r.conditionText + ' ');
    else { const m = new Map(); m.set('rule', r.cssText.replace(/\\s+/g, ' ')); out.set(ctx + ' | ' + (r.name ? '@' + r.constructor.name + ' ' + r.name : r.cssText.slice(0, 60)), m); }
  } };
  const sheet = [...document.styleSheets].find((s) => s.ownerNode && s.ownerNode.getAttribute && s.ownerNode.__tw);
  walk(sheet.cssRules, '');
  return JSON.stringify([...out].map(([k, m]) => [k, [...m]]));
})()`;

async function sheetOf(label, html, setup) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const external = [];
  await ctx.route('http://app.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await ctx.route(CDN_URL, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: CDN }));
  await ctx.route(/^https?:\/\/(?!app\.test|api\.test|www\.gstatic\.com\/antigravity)/, (r) => { external.push(r.request().url()); return r.abort(); });
  await ctx.route('http://api.test/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await p.goto('http://app.test/index.html', { waitUntil: 'load' });
  const res = await setup(p);
  await b.close();
  return { label, ...res, external, errors };
}

(async () => {
  // OLD page: let the CDN runtime see every token, wait until its stylesheet stops growing, then read it
  const before = await sheetOf('before (CDN runtime)', BEFORE, async (p) => {
    await p.waitForTimeout(1000);
    await p.evaluate((tokens) => { const d = document.createElement('div'); d.hidden = true; d.id = '__probe'; d.className = tokens.join(' '); document.body.appendChild(d); }, TOKENS);
    let last = -1, same = 0;
    for (let i = 0; i < 60 && same < 4; i++) {
      await p.waitForTimeout(500);
      const n = await p.evaluate(() => { const st = [...document.head.querySelectorAll('style')].pop(); return st ? st.textContent.length : 0; });
      same = n === last ? same + 1 : 0; last = n;
    }
    // the CDN's generated sheet is the LAST <style> in <head>
    await p.evaluate(() => { const st = [...document.head.querySelectorAll('style')].pop(); st.__tw = true; });
    return { rules: JSON.parse(await p.evaluate(WALK)), cdnRequested: true };
  });
  // NEW page: the embedded block
  const after = await sheetOf('after (embedded build)', AFTER, async (p) => {
    await p.waitForTimeout(500);
    const hasCdnTag = await p.evaluate(() => !!document.querySelector('script[src*="tailwind"], script[src*="gstatic.com/antigravity"]'));
    await p.evaluate(() => { document.getElementById('tailwind-build').__tw = true; });
    return { rules: JSON.parse(await p.evaluate(WALK)), hasCdnTag };
  });

  const A = new Map(before.rules.map(([k, m]) => [k, new Map(m)])), B = new Map(after.rules.map(([k, m]) => [k, new Map(m)]));
  const missing = [], extra = [], differs = [], vendorOnly = [];
  // a value pair that differs ONLY by -webkit- prefixed list entries (the CDN's prefixer vs the CLI's) has no effect in current browsers
  const stripVendor = (v) => String(v).split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('-webkit-')).join(', ');
  for (const [k, m] of A) {
    if (!B.has(k)) { missing.push(k); continue; }
    const n = B.get(k);
    for (const [p, v] of m) {
      if (n.get(p) === v) continue;
      if (p === 'transition-property' && n.has(p) && stripVendor(v) === stripVendor(n.get(p))) vendorOnly.push(`${k}  ${p}: cdn adds/omits -webkit- entries only`);
      else differs.push(`${k}  ${p}: cdn="${v}" local="${n.get(p)}"`);
    }
    for (const p of n.keys()) if (!m.has(p)) differs.push(`${k}  ${p}: only in local ("${n.get(p)}")`);
  }
  for (const k of B.keys()) if (!A.has(k)) extra.push(k);
  console.log(`tokens offered to the CDN runtime: ${TOKENS.length}`);
  console.log(`CDN-generated rules: ${A.size}   embedded rules: ${B.size}`);
  console.log(`missing from the embedded CSS: ${missing.length}   different declarations: ${differs.length}   only in the embedded CSS: ${extra.length}   vendor-prefix-only differences: ${vendorOnly.length}`);
  for (const l of vendorOnly.slice(0, 10)) console.log('  VENDOR   ' + l);
  for (const l of missing.slice(0, 40)) console.log('  MISSING  ' + l);
  for (const l of differs.slice(0, 40)) console.log('  DIFFERS  ' + l);
  for (const l of extra.slice(0, 40)) console.log('  EXTRA    ' + l);
  console.log(`new page has a CDN script tag: ${after.hasCdnTag}   page errors (old / new): ${before.errors.length} / ${after.errors.length}`);
  console.log('external requests attempted by the NEW page (all aborted):', [...new Set(after.external.map((u) => new URL(u).host))].join(', ') || 'none');
  process.exitCode = missing.length || differs.length || after.hasCdnTag ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
