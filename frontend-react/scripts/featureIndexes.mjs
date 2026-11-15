// One-off refactor helper: makes every feature's public API explicit. For each import from OUTSIDE a feature that reaches INSIDE it
// (`@/features/<f>/...`), the imported names are added to `features/<f>/index.ts` and the import is rewritten to `@/features/<f>`.
// Exceptions (left as deep imports on purpose): dynamic `import()` (route-level code splitting) and imports from the app router.
// Types are re-exported with `export type` (isolatedModules). Run: node scripts/featureIndexes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const norm = (p) => p.split(path.sep).join('/');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name)) files.push(p); } })(SRC);
const featureOf = (abs) => { const m = norm(path.relative(SRC, abs)).match(/^features\/([^/]+)\//); return m ? m[1] : null; };
const resolve = (spec) => { const base = path.join(SRC, spec.slice(2)); for (const e of ['.ts', '.tsx', '', '/index.ts']) { const c = base + e; if (fs.existsSync(c) && fs.statSync(c).isFile()) return c; } return null; };
const isTypeExport = (abs, name) => new RegExp(`export\\s+(interface|type)\\s+${name}\\b`).test(fs.readFileSync(abs, 'utf8'));
const exportsByFeature = new Map();   // feature -> Map(key -> line)
const addExport = (feature, line) => { const m = exportsByFeature.get(feature) || new Map(); m.set(line, line); exportsByFeature.set(feature, m); };
let rewritten = 0;
for (const f of files) {
  const own = featureOf(f);
  const isRouter = /[\\/]app[\\/](router|App)\.tsx$/.test(f);
  const text = fs.readFileSync(f, 'utf8');
  const out = text.replace(/^import\s+(type\s+)?([^;]*?)\s+from\s+'(@\/features\/([^/']+)\/[^']+)';/gm, (all, typeKw, clause, spec, feat) => {
    if (feat === own || isRouter) return all;
    if (/\/index$/.test(spec)) return all;
    const target = resolve(spec); if (!target) return all;
    const rel = './' + norm(path.relative(path.join(SRC, 'features', feat), target)).replace(/\.tsx?$/, '');
    const names = [];
    const def = clause.match(/^([A-Za-z_$][\w$]*)\s*(,|$)/);
    if (def) { names.push({ local: def[1], exported: def[1], isDefault: true, type: !!typeKw }); }
    const brace = clause.match(/\{([^}]*)\}/);
    if (brace) for (const raw of brace[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const t = !!typeKw || raw.startsWith('type ');
      const [orig, alias] = raw.replace(/^type\s+/, '').split(/\s+as\s+/).map((s) => s.trim());
      names.push({ local: alias || orig, exported: orig, isDefault: false, type: t || isTypeExport(target, orig) });
    }
    if (!names.length) return all;
    for (const n of names) {
      if (n.isDefault) addExport(feat, `export { default as ${n.local} } from '${rel}';`);
      else addExport(feat, `export ${n.type ? 'type ' : ''}{ ${n.exported} } from '${rel}';`);
    }
    const parts = names.map((n) => `${n.type && !typeKw ? 'type ' : ''}${n.isDefault ? n.local : n.exported === n.local ? n.exported : `${n.exported} as ${n.local}`}`);
    rewritten++;
    return `import ${typeKw ? 'type ' : ''}{ ${parts.join(', ')} } from '@/features/${feat}';`;
  });
  if (out !== text) fs.writeFileSync(f, out);
}
for (const [feat, lines] of exportsByFeature) {
  const file = path.join(SRC, 'features', feat, 'index.ts');
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('export')) : [];
  const all = [...new Set([...existing, ...lines.keys()])].sort();
  fs.writeFileSync(file, `/** Public API of the ${feat} feature: other features and shared code import from here, never from files inside the folder. */\n${all.join('\n')}\n`);
}
console.log(`rewrote ${rewritten} imports; public APIs written for: ${[...exportsByFeature.keys()].sort().join(', ')}`);
