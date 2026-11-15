// One-off refactor helper: removes imported names that TypeScript reports as unused (TS6133 / TS6192 / TS6196) in the files given on the command
// line (or every file reported), then re-runs until stable. Only import lines are touched. Usage: node scripts/pruneImports.mjs [src/file.tsx ...]
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const only = new Set(process.argv.slice(2).map((f) => path.resolve(ROOT, f)));
for (let round = 0; round < 5; round++) {
  let out = '';
  try { execSync('npx tsc --noEmit', { cwd: ROOT, stdio: 'pipe' }); } catch (e) { out = String(e.stdout); }
  const diags = [...out.matchAll(/^(.+?)\((\d+),(\d+)\): error TS(6133|6192|6196): (.*)$/gm)].map((m) => ({ file: path.resolve(ROOT, m[1]), line: +m[2], code: m[4], msg: m[5] }));
  const todo = diags.filter((d) => !only.size || only.has(d.file));
  if (!todo.length) { console.log(`pruneImports: clean after ${round} round(s)`); process.exit(0); }
  const byFile = new Map();
  for (const d of todo) byFile.set(d.file, [...(byFile.get(d.file) || []), d]);
  let changed = 0;
  for (const [file, ds] of byFile) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const d of ds) {
      const i = d.line - 1; const l = lines[i];
      if (!/^\s*import\b/.test(l)) continue;                                           // only imports are pruned automatically
      if (d.code === '6192') { lines[i] = ''; changed++; continue; }
      const name = (d.msg.match(/'([^']+)'/) || [])[1]; if (!name) continue;
      let nl = l.replace(new RegExp(`(,\\s*)?\\b(type\\s+)?${name}\\b(\\s+as\\s+\\w+)?(\\s*,)?`), (all, pre, _t, _a, post) => (pre && post ? ',' : ''));
      nl = nl.replace(/\{\s*,/, '{').replace(/,\s*\}/, ' }').replace(/\{\s*\}/, '{}');
      if (/import\s+(type\s+)?\{\s*\}\s+from/.test(nl) || /^import\s+from\s/.test(nl.trim())) nl = '';   // nothing left to import
      if (/^import\s+,/.test(nl)) nl = nl.replace(/^import\s+,\s*/, 'import ');
      nl = nl.replace(/^import\s+(\w+),\s*\{\s*\}\s+from/, 'import $1 from');
      if (nl !== l) { lines[i] = nl; changed++; }
    }
    fs.writeFileSync(file, lines.filter((l, i) => !(l === '' && /^\s*import\b/.test(fs.readFileSync(file, 'utf8').split('\n')[i] || ''))).join('\n'));
  }
  if (!changed) { console.log('pruneImports: nothing more it can remove; remaining diagnostics:\n' + todo.map((d) => `${path.relative(ROOT, d.file)}:${d.line} ${d.msg}`).join('\n')); process.exit(1); }
}
