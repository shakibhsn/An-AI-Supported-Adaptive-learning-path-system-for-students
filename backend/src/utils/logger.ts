import crypto from 'crypto';

/**
 * Structured (JSON-lines) logging for operational events.
 *
 * Privacy rules enforced here, not left to callers:
 *  - fields that commonly carry student text or credentials are dropped,
 *  - long strings are truncated,
 *  - any configured secret value is redacted from every string,
 *  - student identity is logged only as a short one-way hash.
 */

const DROP_KEYS = /^(message|text|prompt|reply|content|answer|answertext|userMessage|aiResponse|system|history|authorization|password|token|apiKey|api_key|body|email|name)$/i;
const SECRET_ENV = ['XAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'JWT_SECRET', 'DATABASE_URL'];

export function hashId(id: string | undefined | null): string | undefined {
  return id ? crypto.createHash('sha256').update(id).digest('hex').slice(0, 10) : undefined;
}

function redact(value: string): string {
  let out = value;
  for (const k of SECRET_ENV) {
    const secret = process.env[k];
    if (secret && secret.length >= 6) out = out.split(secret).join('[REDACTED]');
  }
  return out.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

function clean(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (DROP_KEYS.test(k) || v === undefined) continue;
    out[k] = typeof v === 'string' ? redact(v).slice(0, 300) : v;
  }
  return out;
}

export function logEvent(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown> = {}): void {
  if (process.env.NODE_ENV === 'test' && process.env.LOG_IN_TESTS !== 'true') return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...clean(fields) });
  if (level === 'error') console.error(line);
  else console.log(line);
}
