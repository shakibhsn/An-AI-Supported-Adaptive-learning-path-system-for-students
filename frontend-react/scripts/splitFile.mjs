// One-off refactor helper: splits a source file into several files by line ranges. Each new file gets the original import header (unused imports
// are removed afterwards by pruneImports.mjs from the TypeScript diagnostics) plus optional extra lines. Usage: node scripts/splitFile.mjs spec.json
// spec: { "source": "src/...", "headerTo": 6, "parts": [{ "file": "src/...", "from": 11, "to": 46, "extra": ["import ..."] }], "removeSource": true }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const lines = fs.readFileSync(path.join(ROOT, spec.source), 'utf8').split('\n');
const header = lines.slice(0, spec.headerTo);
const used = new Set();
for (const p of spec.parts) {
  for (let i = p.from; i <= p.to; i++) { if (used.has(i)) throw new Error(`line ${i} assigned twice`); used.add(i); }
  const body = lines.slice(p.from - 1, p.to);
  const out = [...header, ...(p.extra || []), '', ...body].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  const target = path.join(ROOT, p.file);
  if (fs.existsSync(target)) throw new Error('target exists: ' + p.file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out);
}
const leftover = lines.map((l, i) => [i + 1, l]).filter(([n, l]) => n > spec.headerTo && !used.has(n) && l.trim() !== '');
if (leftover.length) { console.error('UNASSIGNED LINES:', leftover.map(([n]) => n).join(',')); process.exit(1); }
if (spec.removeSource) fs.rmSync(path.join(ROOT, spec.source));
console.log(`split ${spec.source} into ${spec.parts.length} files`);
