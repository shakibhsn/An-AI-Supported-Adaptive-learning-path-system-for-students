/**
 * Unit tests (no database, no network): the provider-neutral code-execution layer.
 *  - provider CONTRACT (every RunStatus, limits, unavailable behaviour)
 *  - configuration: only none|fake, fake never in production
 *  - input limits, output comparison
 *  - STATIC SCAN: the new code contains no process-spawning, eval, dynamic require or network code
 * Run: npx tsx tests/codeExecution.test.ts   (part of `npm test`)
 */
import fs from 'fs';
import path from 'path';
import { noneProvider } from '../src/services/codeExecution/noneProvider';
import { fakeProvider, setFakeScript } from '../src/services/codeExecution/fakeProvider';
import { getProvider, providerName, codeExecutionAvailable } from '../src/services/codeExecution/registry';
import { CODE_LIMITS, RUN_STATUSES, clampLimits, CodeExecutionProvider, RunLimits } from '../src/services/codeExecution/provider';
import { normalizeOutput, outputsMatch, validateCodeInput } from '../src/services/codingService';

let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } }
const L: RunLimits = { timeMs: 2000, memoryKb: 65536, outputBytes: 1024 };

(async () => {
  // ---------- registry / configuration ----------
  check(providerName({ NODE_ENV: 'test' } as never) === 'none', 'default provider is none');
  check(providerName({ NODE_ENV: 'test', CODE_EXEC_PROVIDER: 'fake' } as never) === 'fake' && providerName({ NODE_ENV: 'development', CODE_EXEC_PROVIDER: 'FAKE' } as never) === 'fake', 'fake is accepted in test and development');
  for (const env of [{ NODE_ENV: 'production' }, { NODE_ENV: undefined }, { NODE_ENV: 'staging' }, { NODE_ENV: '' }]) check(providerName({ ...env, CODE_EXEC_PROVIDER: 'fake' } as never) === 'none', `fake is REFUSED when NODE_ENV=${JSON.stringify(env.NODE_ENV)}`);
  for (const v of ['judge0', 'piston', 'docker', 'sphere-engine', 'http://evil.example', 'aws-lambda', '']) check(providerName({ NODE_ENV: 'test', CODE_EXEC_PROVIDER: v } as never) === 'none', `no paid/external provider can be selected: "${v}" => none`);
  check(!getProvider({ NODE_ENV: 'test' } as never).isConfigured() && !codeExecutionAvailable({ NODE_ENV: 'test' } as never), 'none is not configured, so coding questions are not offered');
  check(codeExecutionAvailable({ NODE_ENV: 'test', CODE_EXEC_PROVIDER: 'fake' } as never), 'the fake counts as available in test');

  // ---------- contract (same suite any future provider must pass) ----------
  async function contract(p: CodeExecutionProvider, expectFake: boolean) {
    check(typeof p.name === 'string' && typeof p.isConfigured() === 'boolean' && Array.isArray(p.languages()), `${p.name}: implements name / isConfigured / languages`);
    const r = await p.run({ language: 'python', source: 'x', stdin: '', limits: L });
    check(RUN_STATUSES.includes(r.status) && typeof r.stdout === 'string' && typeof r.stderr === 'string' && typeof r.timeMs === 'number' && 'exitCode' in r, `${p.name}: run() returns a well-formed RunResult`);
    if (!expectFake) return;
    const cases: [string, string][] = [['FAKE_COMPILE_ERROR', 'COMPILE_ERROR'], ['FAKE_RUNTIME_ERROR', 'RUNTIME_ERROR'], ['FAKE_TIMEOUT', 'TIMEOUT'], ['FAKE_MEMORY', 'MEMORY_LIMIT'], ['FAKE_OUTPUT_LIMIT', 'OUTPUT_LIMIT'], ['FAKE_PROVIDER_ERROR', 'PROVIDER_ERROR'], ['print(1)', 'OK']];
    for (const [src, want] of cases) check((await p.run({ language: 'python', source: src, stdin: '', limits: L })).status === want, `${p.name}: ${want} is reproducible (${src.slice(0, 18)})`);
    check((await p.run({ language: 'c', source: 'FAKE_ECHO', stdin: 'abc', limits: L })).stdout === 'abc', `${p.name}: scripted echo`);
    check((await p.run({ language: 'c', source: 'FAKE_UPPER', stdin: 'abc', limits: L })).stdout === 'ABC', `${p.name}: scripted transform`);
    check((await p.run({ language: 'c', source: 'FAKE_STDOUT:a\\nb', stdin: '', limits: L })).stdout === 'a\nb', `${p.name}: scripted stdout with \\n`);
    const big = await p.run({ language: 'c', source: 'FAKE_STDOUT:' + 'z'.repeat(5000), stdin: '', limits: L });
    check(big.status === 'OUTPUT_LIMIT' && big.stdout.length <= L.outputBytes, `${p.name}: output over the limit => OUTPUT_LIMIT and is cut`);
    setFakeScript({ in1: 'out1' });
    check((await p.run({ language: 'c', source: 'FAKE_SCRIPTED', stdin: 'in1', limits: L })).stdout === 'out1' && (await p.run({ language: 'c', source: 'FAKE_SCRIPTED', stdin: 'zz', limits: L })).stdout === '', `${p.name}: a script maps stdin to stdout`);
    setFakeScript(null);
    check(p.languages().every((l) => ['python', 'java', 'c', 'cpp'].includes(l)), `${p.name}: languages are a subset of python|java|c|cpp`);
  }
  await contract(fakeProvider, true);
  await contract(noneProvider, false);
  check((await noneProvider.run({ language: 'python', source: 'x', stdin: '', limits: L })).status === 'PROVIDER_ERROR', 'none: never pretends to run (PROVIDER_ERROR)');

  // ---------- limits ----------
  const lim = clampLimits({ timeMs: 99999999, memoryKb: 9e9, outputBytes: 9e9 });
  check(lim.timeMs <= 10000 && lim.memoryKb <= 262144 && lim.outputBytes <= CODE_LIMITS.maxOutputBytes, 'problem limits can be smaller but never larger than the server maximum');
  check(clampLimits({ timeMs: -1 }).timeMs === CODE_LIMITS.defaultRun.timeMs && clampLimits(null).memoryKb === CODE_LIMITS.defaultRun.memoryKb, 'nonsense or missing limits fall back to the defaults');
  check(CODE_LIMITS.maxSourceBytes === 51200 && CODE_LIMITS.maxStdinBytes === 10240 && CODE_LIMITS.maxOutputBytes === 65536 && CODE_LIMITS.maxRunsPerAttempt === 30, 'limits match the plan: 50 KB source, 10 KB stdin, 64 KB output, 30 runs');
  const ok = validateCodeInput({ language: 'Python', source: 'print(1)' }, ['python', 'c']);
  check(ok.ok && ok.language === 'python', 'language is normalised');
  const rej = (b: Record<string, unknown>, allowed = ['python']) => { const r = validateCodeInput(b, allowed); return r.ok ? 'ok' : r.code; };
  check(rej({ language: 'ruby', source: 'x' }) === 'LANGUAGE_NOT_ALLOWED', 'a language outside the allow-list is refused');
  check(rej({ source: 'x' }) === 'INVALID' && rej({ language: 'python' }) === 'INVALID' && rej({ language: 'python', source: '   ' }) === 'INVALID' && rej({ language: 'python', source: 42 }) === 'INVALID', 'missing / blank / non-text input is refused');
  check(rej({ language: 'python', source: 'a'.repeat(51200) }) === 'ok' && rej({ language: 'python', source: 'a'.repeat(51201) }) === 'SOURCE_TOO_LARGE', 'source: 50 KB is accepted, 50 KB + 1 is refused');
  check(rej({ language: 'python', source: 'x', stdin: 'a'.repeat(10240) }) === 'ok' && rej({ language: 'python', source: 'x', stdin: 'a'.repeat(10241) }) === 'STDIN_TOO_LARGE', 'stdin: 10 KB is accepted, 10 KB + 1 is refused');
  check(rej({ language: 'python', source: 'é'.repeat(30000) }) === 'SOURCE_TOO_LARGE', 'limits are measured in bytes, not characters');
  check(rej({ language: 'python', source: 'x', stdin: 5 }) === 'INVALID', 'non-text stdin is refused');

  // ---------- output comparison ----------
  check(outputsMatch('1 2\r\n3\r\n\r\n', '1 2\n3') && outputsMatch('a  \nb\t', 'a\nb'), 'comparison ignores line endings and trailing whitespace');
  check(!outputsMatch('1 2', '1  2') && !outputsMatch('a\nb', 'a b') && !outputsMatch('A', 'a') && !outputsMatch('', 'x'), 'comparison is otherwise exact');
  check(normalizeOutput(undefined as never) === '' && outputsMatch('', '\n\n'), 'empty output compares equal to blank lines');

  // ---------- static scan: no process, eval, dynamic require or network in the new code ----------
  const files = [...fs.readdirSync(path.join(__dirname, '../src/services/codeExecution')).map((f) => path.join(__dirname, '../src/services/codeExecution', f)), path.join(__dirname, '../src/services/codingService.ts'), path.join(__dirname, '../src/controllers/code.controller.ts')];
  const forbidden: [RegExp, string][] = [
    [/child_process|\bspawn\(|\bexecSync\(|\bexecFile|\bfork\(/, 'process spawning'], [/require\(\s*['"]vm['"]|from\s+['"](node:)?vm['"]|\bnew\s+Function\b|\beval\s*\(/, 'vm / eval / Function'],
    [/require\(\s*[^'")]/, 'dynamic require'], [/worker_threads|cluster/, 'workers'],
    [/from\s+['"](node:)?(http|https|net|tls|dgram|dns|http2)['"]|require\(\s*['"](node:)?(http|https|net|tls|dgram|dns|http2)['"]/, 'network modules'],
    [/\bfetch\s*\(|axios|node-fetch|XMLHttpRequest|WebSocket|got\(|superagent/, 'HTTP clients'],
    [/process\.env\.(?!CODE_EXEC_PROVIDER|NODE_ENV)\w*(KEY|SECRET|TOKEN)/, 'secret access'],
  ];
  // the scan itself must catch what it claims to catch
  const bad = ["import { spawn } from 'child_process';", "const r = require(name);", "eval('1')", "new Function('return 1')", "import https from 'https';", "await fetch('http://x')", "import axios from 'axios';", "const vm = require('vm');", "import { Worker } from 'worker_threads';"];
  check(bad.every((snippet) => forbidden.some(([re]) => re.test(snippet))), 'static scan self-test: it flags spawn, dynamic require, eval, Function, https, fetch, axios, vm and workers');
  check(!forbidden.some(([re]) => re.test("import { prisma } from '../prisma'; const x = await prisma.codingProblem.findMany();")), 'static scan self-test: ordinary code is not flagged');
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const hits = forbidden.filter(([re]) => re.test(src)).map(([, n]) => n);
    check(hits.length === 0, `static scan: ${path.basename(f)} has no ${forbidden.map(([, n]) => n).join(' / ')}`, hits.join(','));
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  check(!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((d) => /judge0|piston|docker|dockerode|sphere|isolate|sandbox|vm2|isolated-vm|codex|runner/i.test(d)), 'no execution/sandbox SDK or library was added to package.json');

  console.log(`\n${passed} passed, ${failed} failed (code execution layer: contract, configuration, limits, static scan)`);
  process.exit(failed ? 1 : 0);
})();
