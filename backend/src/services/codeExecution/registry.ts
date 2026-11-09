import { CodeExecutionProvider } from './provider';
import { noneProvider } from './noneProvider';
import { fakeProvider } from './fakeProvider';

/**
 * The provider is chosen by SERVER configuration only (CODE_EXEC_PROVIDER); a request can never select or influence it.
 * Only 'none' (default) and 'fake' are accepted. 'fake' is honoured only when NODE_ENV is development or test; anything else
 * (unknown value, production, unset NODE_ENV) falls back to 'none'. No paid or external provider can be selected.
 */
export function providerName(env: NodeJS.ProcessEnv = process.env): 'none' | 'fake' {
  const wanted = (env.CODE_EXEC_PROVIDER || 'none').trim().toLowerCase();
  if (wanted === 'fake' && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test')) return 'fake';
  return 'none';
}

export function getProvider(env: NodeJS.ProcessEnv = process.env): CodeExecutionProvider {
  return providerName(env) === 'fake' ? fakeProvider : noneProvider;
}

export const codeExecutionAvailable = (env: NodeJS.ProcessEnv = process.env) => getProvider(env).isConfigured();
