/**
 * A SCRIPTED SIMULATOR. It EXECUTES NOTHING: it never compiles, interprets, evals or spawns anything. It looks at the submitted
 * text for markers and answers with a canned RunResult. Its only purpose is to exercise the interface, the grader, the limits and
 * the UI without any real execution service.
 *
 * Markers (anywhere in the source):
 *   FAKE_COMPILE_ERROR  FAKE_RUNTIME_ERROR  FAKE_TIMEOUT  FAKE_MEMORY  FAKE_OUTPUT_LIMIT  FAKE_PROVIDER_ERROR
 *   FAKE_ECHO           stdout = stdin
 *   FAKE_UPPER          stdout = stdin upper-cased
 *   FAKE_STDOUT:<text>  stdout = <text> (\n escapes allowed) - read up to the end of the line
 * No marker => OK with empty output (a "wrong answer" for any problem that expects output).
 * Tests may also install a table that maps stdin to stdout (setFakeScript) to play a "correct solution".
 */
import { CodeExecutionProvider, RunRequest, RunResult } from './provider';

let script: Record<string, string> | null = null;
/** For tests: when set, FAKE_SCRIPTED answers with the stdout recorded for the exact stdin. */
export function setFakeScript(table: Record<string, string> | null) { script = table; }

const result = (status: RunResult['status'], stdout = '', stderr = '', exitCode: number | null = 0, timeMs = 1): RunResult => ({ status, stdout, stderr, exitCode, timeMs });

export const fakeProvider: CodeExecutionProvider = {
  name: 'fake',
  isConfigured: () => true,
  languages: () => ['python', 'java', 'c', 'cpp'],
  async run(req: RunRequest): Promise<RunResult> {
    const src = req.source;
    if (src.includes('FAKE_PROVIDER_ERROR')) return result('PROVIDER_ERROR', '', 'The fake provider is simulating an outage.', null, 0);
    if (src.includes('FAKE_COMPILE_ERROR')) return result('COMPILE_ERROR', '', 'simulated compile error', 1, 0);
    if (src.includes('FAKE_TIMEOUT')) return result('TIMEOUT', '', 'simulated time limit exceeded', null, req.limits.timeMs);
    if (src.includes('FAKE_MEMORY')) return result('MEMORY_LIMIT', '', 'simulated memory limit exceeded', null, 5);
    if (src.includes('FAKE_OUTPUT_LIMIT')) return result('OUTPUT_LIMIT', 'x'.repeat(Math.min(req.limits.outputBytes, 64)), 'simulated output limit exceeded', null, 5);
    if (src.includes('FAKE_RUNTIME_ERROR')) return result('RUNTIME_ERROR', '', 'simulated runtime error', 1, 2);
    let out = '';
    if (src.includes('FAKE_SCRIPTED') && script) out = script[req.stdin] ?? '';
    else if (src.includes('FAKE_ECHO')) out = req.stdin;
    else if (src.includes('FAKE_UPPER')) out = req.stdin.toUpperCase();
    else { const m = /FAKE_STDOUT:([^\r\n]*)/.exec(src); if (m) out = m[1].replace(/\\n/g, '\n'); }
    if (Buffer.byteLength(out) > req.limits.outputBytes) return result('OUTPUT_LIMIT', out.slice(0, req.limits.outputBytes), 'output limit exceeded', null, 5);
    return result('OK', out, '', 0, 3);
  },
};
