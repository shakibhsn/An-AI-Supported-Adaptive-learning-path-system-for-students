// One-off refactor helper: moves source files and rewrites EVERY import that points at them (static, `export ... from`, dynamic `import()` and
// `vi.mock()`), resolving each specifier against the importing file's ORIGINAL location. Usage: node scripts/moveModules.mjs <mapping.json>
// mapping.json: { "old/path.tsx": "new/path.tsx", ... } relative to src/. Prints every rewritten specifier count. Refuses to overwrite a file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const mapping = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const norm = (p) => p.split(path.sep).join('/');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(tsx?)$/.test(e.name)) files.push(p); } })(SRC);
const exts = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
const resolveFrom = (fromAbs, spec) => {
  let base;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2)); else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromAbs), spec); else return null;
  for (const e of exts) { const c = base + e; if (fs.existsSync(c) && fs.statSync(c).isFile()) return c; }
  return null;
};
for (const [o, n] of Object.entries(mapping)) {
  if (!fs.existsSync(path.join(SRC, o))) throw new Error('missing source: ' + o);
  if (fs.existsSync(path.join(SRC, n)) && o !== n) throw new Error('target exists: ' + n);
}
const moved = new Map(Object.entries(mapping).map(([o, n]) => [path.join(SRC, o), path.join(SRC, n)]));
const aliasOf = (abs) => '@/' + norm(path.relative(SRC, abs)).replace(/\.(tsx?)$/, '').replace(/\/index$/, '');
let rewrites = 0;
const pending = [];
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const out = text.replace(/(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\bvi\.mock\(\s*)(['"])([^'"]+)\2/g, (all, pre, q, spec) => {
    if (!(spec.startsWith('@/') || spec.startsWith('.'))) return all;
    const target = resolveFrom(f, spec);
    if (!target) return all;
    const finalTarget = moved.get(target) || target;
    const fileMoves = moved.has(f);
    if (finalTarget === target && !fileMoves && spec.startsWith('@/')) return all;              // nothing changed for this specifier
    if (finalTarget === target && !fileMoves && spec.startsWith('.')) return all;               // relative import between two unmoved files
    rewrites++;
    return `${pre}${q}${aliasOf(finalTarget)}${q}`;
  });
  pending.push([f, out]);
}
for (const [f, out] of pending) fs.writeFileSync(f, out);
for (const [o, n] of moved) { fs.mkdirSync(path.dirname(n), { recursive: true }); fs.renameSync(o, n); }
// remove directories left empty
(function prune(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) prune(path.join(d, e.name)); if (d !== SRC && fs.readdirSync(d).length === 0) fs.rmdirSync(d); })(SRC);
console.log(`moved ${moved.size} files, rewrote ${rewrites} import specifiers`);
