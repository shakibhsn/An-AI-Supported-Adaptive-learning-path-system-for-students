import { CodeExecutionProvider, RunResult } from './provider';

/** The default. Nothing is configured, nothing pretends to run. */
export const noneProvider: CodeExecutionProvider = {
  name: 'none',
  isConfigured: () => false,
  languages: () => [],
  async run(): Promise<RunResult> {
    return { status: 'PROVIDER_ERROR', stdout: '', stderr: 'Code execution is not available.', exitCode: null, timeMs: 0 };
  },
};
