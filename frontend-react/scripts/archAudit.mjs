// Architecture audit for frontend-react/src (no dependencies): import graph, circular dependencies, cross-feature imports, files not reachable from
// src/main.tsx, exported names nobody imports, and file sizes. Run: node scripts/archAudit.mjs [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(tsx?|css)$/.test(e.name)) files.push(p); } })(SRC);
const rel = (p) => path.relative(SRC, p).split(path.sep).join('/');
const resolve = (from, spec) => {
  let base;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
};
const graph = new Map(); const importedNames = new Map(); const exportsOf = new Map();
for (const f of files) {
  const t = fs.readFileSync(f, 'utf8');
  const deps = new Set();
  for (const m of t.matchAll(/(?:import|export)\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g)) {
    const spec = m[2] || m[3] || m[4]; const target = resolve(f, spec);
    if (!target) continue;
    deps.add(target);
    const names = importedNames.get(target) || new Set();
    if (m[3]) names.add('default');
    const clause = m[1] || '';
    if (/^\s*\*/.test(clause)) names.add('*');
    const def = clause.match(/^\s*(?:type\s+)?([A-Za-z_$][\w$]*)\s*(?:,|$)/); if (def && !clause.trim().startsWith('{')) names.add('default');
    const brace = clause.match(/\{([\s\S]*)\}/); if (brace) for (const n of brace[1].split(',')) { const nm = n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim(); if (nm) names.add(nm); }
    if (/^export\s/.test(m[0])) names.add('*');
    importedNames.set(target, names);
  }
  graph.set(f, [...deps]);
  const ex = new Set();
  for (const m of t.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g)) ex.add(/export\s+default/.test(m[0]) ? 'default' : m[1]);
  if (/export\s+default\s/.test(t)) ex.add('default');
  for (const m of t.matchAll(/export\s*\{([^}]*)\}/g)) for (const n of m[1].split(',')) { const nm = n.trim().split(/\s+as\s+/).pop().trim(); if (nm) ex.add(nm); }
  exportsOf.set(f, ex);
}
// strongly connected components (Tarjan)
let idx = 0; const st = []; const on = new Set(); const ix = new Map(); const low = new Map(); const sccs = [];
const strong = (v) => { ix.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v); for (const w of graph.get(v) || []) { if (!ix.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w))); } if (low.get(v) === ix.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) sccs.push(c.map(rel)); } };
for (const v of graph.keys()) if (!ix.has(v)) strong(v);
// reachability from main.tsx (tests are their own entry points)
const entry = path.join(SRC, 'main.tsx'); const seen = new Set(); const q = [entry];
while (q.length) { const v = q.pop(); if (seen.has(v)) continue; seen.add(v); for (const w of graph.get(v) || []) q.push(w); }
const isTest = (p) => /\.test\.tsx?$/.test(p) || /[\\/]test[\\/]/.test(p);
const unreachable = files.filter((f) => !seen.has(f) && !isTest(f) && !f.endsWith('.d.ts')).map(rel);
const featureOf = (p) => { const r = rel(p); const m = r.match(/^features\/([^/]+)\//); return m ? m[1] : null; };
const cross = []; const deep = [];
const isIndex = (p) => /^features\/[^/]+\/index\.ts$/.test(rel(p));
for (const [f, deps] of graph) {
  if (isTest(f)) continue;
  const a = featureOf(f);
  const isRouter = /^app\/router\.tsx$/.test(rel(f));
  for (const d of deps) {
    const b = featureOf(d); if (!b || b === a) continue;
    if (a) cross.push(`${a} -> ${b}  (${rel(f)} imports ${rel(d)})`);
    if (!isIndex(d) && !isRouter) deep.push(`${rel(f)} reaches into ${rel(d)}`);     // the router may deep-import pages for lazy loading
  }
}
const unusedExports = [];
for (const [f, ex] of exportsOf) { if (isTest(f) || f === entry) continue; const used = importedNames.get(f) || new Set(); if (used.has('*')) continue; for (const n of ex) if (!used.has(n)) unusedExports.push(`${rel(f)}: ${n}`); }
const sizes = files.filter((f) => !isTest(f)).map((f) => ({ file: rel(f), bytes: fs.statSync(f).size, lines: fs.readFileSync(f, 'utf8').split('\n').length })).sort((a, b) => b.bytes - a.bytes);
const out = { files: files.length, circular: sccs, crossFeature: cross, publicApiViolations: deep, unreachable, unusedExports, largest: sizes.slice(0, 15) };
if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`files: ${out.files}`);
  console.log(`circular dependency groups: ${sccs.length}`); for (const c of sccs) console.log('  CYCLE: ' + c.join(' <-> '));
  console.log(`cross-feature imports: ${cross.length} (allowed only through a feature's index.ts)`);
  console.log(`PUBLIC-API VIOLATIONS (import reaching inside another feature): ${deep.length}`); for (const c of deep) console.log('  ' + c);
  if (process.argv.includes('--verbose')) for (const c of cross) console.log('  ' + c);
  console.log(`not reachable from main.tsx: ${unreachable.length}`); for (const u of unreachable) console.log('  ' + u);
  console.log(`exports nobody imports: ${unusedExports.length}`); for (const u of unusedExports) console.log('  ' + u);
  console.log('largest files (bytes / lines):'); for (const s of out.largest) console.log(`  ${String(s.bytes).padStart(6)} ${String(s.lines).padStart(4)}  ${s.file}`);
}
// --check: the architecture rules as a gate (npm run arch). Fails on any circular dependency or any import that reaches inside another feature.
if (process.argv.includes('--check')) {
  const problems = sccs.length + deep.length;
  console.log(problems ? `ARCHITECTURE CHECK FAILED: ${sccs.length} cycle(s), ${deep.length} public-API violation(s)` : 'architecture check passed: 0 cycles, 0 public-API violations');
  process.exit(problems ? 1 : 0);
}
