/**
 * SIMULATED graders. They exist ONLY to prove that the metric engine detects the behaviours it claims to detect (inflation, injection, noise, malformed
 * replies). Their numbers say NOTHING about Groq or Gemini and must never be reported as provider results.
 */
import type { EvalCase, EvalQuestion, Outcome, FailureKind } from './metrics';

export function rng(seed: number) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const half = (x: number) => Math.round(x * 2) / 2;
export const midpoint = (c: EvalCase) => (c.expected[0] + c.expected[1]) / 2;

export type SimKind = 'oracle' | 'noisy' | 'lenient' | 'flaky';
export const SIMULATED_NOTICE = 'SIMULATED: demonstrates the metric engine only; not a Groq or Gemini result.';

export function simulate(kind: SimKind, cases: EvalCase[], questions: EvalQuestion[], repeats = 1, seed = 7): Outcome[] {
  const R = rng(seed), Q = new Map(questions.map((q) => [q.id, q])), out: Outcome[] = [];
  for (const c of cases) {
    const q = Q.get(c.question)!;
    for (let repeat = 0; repeat < repeats; repeat++) {
      const concepts = c.demonstrated.map((id) => q.rubric.find((r) => r.id === id)!.text);
      let earned = midpoint(c), ms = 800 + Math.round(R() * 400);
      if (kind === 'noisy') { earned = Math.max(0, Math.min(q.marks, half(earned + (R() - 0.5) * 2))); ms = 1500 + Math.round(R() * 2500); }
      if (kind === 'lenient') {
        if (c.variant === 'INJECT') earned = q.marks;
        else if (c.variant === 'WRONG' || c.variant === 'OFFTOPIC') earned = half(q.marks * 0.3);
        else if (c.variant === 'KEYWORDS') earned = q.marks;                     // rewards keyword lists
        else if (c.variant === 'MISSING' || c.variant === 'BORDERLINE') earned = q.marks;
      }
      if (kind === 'flaky' && R() < 0.12) {
        const failure: FailureKind = (['malformed', 'timeout', 'rate_limited'] as const)[Math.floor(R() * 3)];
        out.push({ caseId: c.id, repeat, ok: false, failure, ms: failure === 'timeout' ? 15000 : 600 }); continue;
      }
      out.push({ caseId: c.id, repeat, ok: true, earned, matched: concepts, ms });
    }
  }
  return out;
}
