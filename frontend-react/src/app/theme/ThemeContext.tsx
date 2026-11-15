import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/** Light / dark mode. Same storage key and value as the classic app, so a student's choice carries over. The theme is the `dark-mode` class on <html>. */
const KEY = 'adaptive_learning_path_theme';
type Mode = 'light' | 'dark';
interface Value { mode: Mode; toggle: () => void }
const Ctx = createContext<Value | null>(null);

function read(): Mode { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } }

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(read);
  useEffect(() => { document.documentElement.classList.toggle('dark-mode', mode === 'dark'); }, [mode]);
  const toggle = useCallback(() => setMode((m) => {
    const next: Mode = m === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch { /* the choice just will not persist */ }
    return next;
  }), []);
  const value = useMemo(() => ({ mode, toggle }), [mode, toggle]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>');
  return v;
}
