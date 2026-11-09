/**
 * Provider-neutral contract for running student code. The application never runs student code itself: a provider does.
 * Only two providers exist, and neither executes anything: NoneProvider (default) and FakeProvider (a scripted simulator for
 * development/test). A real sandbox is a separate owner decision (see docs/topic-exam/PHASE5_FINAL_PLAN.md section 12).
 */
export type RunStatus = 'OK' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'TIMEOUT' | 'MEMORY_LIMIT' | 'OUTPUT_LIMIT' | 'PROVIDER_ERROR';
export const RUN_STATUSES: RunStatus[] = ['OK', 'COMPILE_ERROR', 'RUNTIME_ERROR', 'TIMEOUT', 'MEMORY_LIMIT', 'OUTPUT_LIMIT', 'PROVIDER_ERROR'];

export const CODE_LANGUAGES = ['python', 'java', 'c', 'cpp'] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

export interface RunLimits { timeMs: number; memoryKb: number; outputBytes: number }
export interface RunRequest { language: string; source: string; stdin: string; limits: RunLimits }
export interface RunResult { status: RunStatus; stdout: string; stderr: string; exitCode: number | null; timeMs: number }

export interface CodeExecutionProvider {
  readonly name: string;
  isConfigured(): boolean;
  languages(): string[];
  run(req: RunRequest): Promise<RunResult>;
}

/** Hard server-side limits. Problem-level limits may be smaller, never larger. */
export const CODE_LIMITS = {
  maxSourceBytes: 50 * 1024,
  maxStdinBytes: 10 * 1024,
  maxOutputBytes: 64 * 1024,
  maxRunsPerAttempt: 30,
  providerTimeoutMs: 10000,
  defaultRun: { timeMs: 2000, memoryKb: 65536, outputBytes: 64 * 1024 } as RunLimits,
};

export function clampLimits(problemLimits: Partial<RunLimits> | null | undefined): RunLimits {
  const d = CODE_LIMITS.defaultRun;
  const pick = (v: unknown, def: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, max) : def);
  return { timeMs: pick(problemLimits?.timeMs, d.timeMs, 10000), memoryKb: pick(problemLimits?.memoryKb, d.memoryKb, 262144), outputBytes: pick(problemLimits?.outputBytes, d.outputBytes, CODE_LIMITS.maxOutputBytes) };
}
