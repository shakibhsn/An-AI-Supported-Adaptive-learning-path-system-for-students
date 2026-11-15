import { useCallback, useEffect, useRef, useState } from 'react';

export interface ApiData<T> { data: T | null; error: string | null; loading: boolean; reload: () => void }

/** Loads data once (and again on reload() or when `deps` change). Stale responses from an older request are ignored. */
export function useApiData<T>(loader: () => Promise<T>, deps: readonly unknown[]): ApiData<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [nonce, setNonce] = useState(0);
  const latest = useRef(0);
  const run = useRef(loader);
  run.current = loader;

  useEffect(() => {
    const id = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    run.current().then(
      (data) => { if (id === latest.current) setState({ data, error: null, loading: false }); },
      (e: unknown) => { if (id === latest.current) setState({ data: null, error: e instanceof Error ? e.message : 'Something went wrong.', loading: false }); },
    );
    return () => { latest.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload };
}
