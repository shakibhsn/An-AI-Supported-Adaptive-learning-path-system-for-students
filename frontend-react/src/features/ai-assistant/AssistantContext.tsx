import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * What the assistant is "about" right now (the course the student is studying and the topic) and whether its panel is open.
 * Screens publish the target; the header chip and the floating button open and close the panel.
 */
export interface AssistantTarget { courseCode: string | null; topic: string | null }
interface Value {
  target: AssistantTarget;
  setTarget: (t: Partial<AssistantTarget>) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** true while a screen must not offer the assistant (a diagnostic in progress): set through useHideAssistant() */
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
}

const Ctx = createContext<Value | null>(null);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [target, setState] = useState<AssistantTarget>({ courseCode: null, topic: null });
  const [open, setOpen] = useState(false);
  const [hidden, setHiddenState] = useState(false);
  const setHidden = useCallback((h: boolean) => { setHiddenState(h); if (h) setOpen(false); }, []);
  const setTarget = useCallback((t: Partial<AssistantTarget>) => setState((s) => (
    (t.courseCode === undefined || t.courseCode === s.courseCode) && (t.topic === undefined || t.topic === s.topic) ? s : { ...s, ...t }
  )), []);
  const value = useMemo(() => ({ target, setTarget, open, setOpen, hidden, setHidden }), [target, setTarget, open, hidden, setHidden]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** A screen that must not offer the assistant while `active` (the classic app never shows it during a diagnostic, practice quiz, assessment or the Final Test). */
export function useHideAssistant(active: boolean): void {
  const { setHidden } = useAssistantTarget();
  useEffect(() => { setHidden(active); return () => setHidden(false); }, [active, setHidden]);
}

export function useAssistantTarget(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAssistantTarget must be used inside <AssistantProvider>');
  return v;
}
