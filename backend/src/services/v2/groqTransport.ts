/**
 * The real grading transport: the existing Groq/xAI call (shared concurrency gate, circuit breaker, key handling, redacted logs) behind the
 * Transport contract. It reads the API key only inside llm.service (process.env) and never sees, logs or returns it.
 */
import { callLlm, TOKEN_BUDGETS } from '../llm.service';
import { AiCallError } from '../aiReliability';
import { ProviderError, Transport, transportProvider } from './gradingProvider';

/** Maps the shared AI error kinds to the queue's provider error kinds. */
export function mapAiError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  if (e instanceof AiCallError) {
    switch (e.kind) {
      case 'rate_limited': return new ProviderError('rate_limit', e.message, e.retryAfterMs ?? 0);
      case 'busy': return new ProviderError('busy', 'the shared AI gate is busy', 5000);          // interactive features are using the slots: wait, do not penalise the budget
      case 'timeout': return new ProviderError('timeout', e.message);
      case 'not_configured': case 'invalid_key': return new ProviderError('not_configured', 'the AI provider is not configured or the key was rejected');
      case 'bad_response': case 'truncated_json': return new ProviderError('bad_output', e.message);
      default: return new ProviderError('unavailable', e.message);
    }
  }
  return new ProviderError('unavailable', e instanceof Error ? e.message : String(e));
}

export const groqTransport: Transport = async (system, user, maxOutputTokens) => {
  try {
    const r = await callLlm({ task: 'rubric_grade', system, user, maxTokens: Math.max(maxOutputTokens, TOKEN_BUDGETS.shortAnswerEval), jsonMode: true });
    const inT = r.usage?.inputTokens, outT = r.usage?.outputTokens;
    const tokens = (inT ?? 0) + (outT ?? 0);
    // usage is reported only when the provider sent it; a missing value is left undefined (never turned into 0)
    return { text: r.text, tokens: tokens || undefined, usage: r.usage ? { inputTokens: inT, outputTokens: outT, totalTokens: tokens || undefined } : undefined, headers: r.rateHeaders, provider: r.provider };
  } catch (e) { throw mapAiError(e); }
};

export const groqGradingProvider = transportProvider('groq', groqTransport, 700);
