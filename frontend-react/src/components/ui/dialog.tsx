import { useRef, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';

/**
 * A modal dialog built on the shadcn/ui primitive (Radix Dialog): role dialog (or alertdialog), labelled by its title, focus moved in on open and trapped,
 * focus returned on close, page behind it inert, open / close animation. `onClose` undefined = cannot be dismissed (the Final Test's tab-switch question
 * must be answered); otherwise Escape and a click outside close it. Same API as before, so every dialog of the app gets this behaviour.
 */
export function Dialog({ open, title, children, onClose, alert = false, className, id, initialFocus }: {
  open: boolean; title: string; children: ReactNode; onClose?: () => void; alert?: boolean; className?: string; id?: string; initialFocus?: string;
}) {
  const block = (e: Event) => { if (!onClose) e.preventDefault(); };
  // Radix returns focus only to a <DialogTrigger>; this app opens dialogs from ordinary buttons, so the element that had focus when the dialog opened is
  // remembered here and gets focus back when the dialog closes (WCAG 2.4.3: focus order after a modal).
  const opener = useRef<HTMLElement | null>(null); const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== 'undefined') opener.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next && onClose) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[80] bg-slate-900/60 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <div className="pointer-events-none fixed inset-0 z-[81] overflow-y-auto p-4">
          <div className="flex min-h-full items-center justify-center">
            <DialogPrimitive.Content
              id={id}
              role={alert ? 'alertdialog' : 'dialog'}
              aria-modal="true"
              aria-describedby={undefined}
              onCloseAutoFocus={(e) => { e.preventDefault(); const el = opener.current; opener.current = null; if (el && document.contains(el)) el.focus(); }}
              onEscapeKeyDown={block}
              onPointerDownOutside={block}
              onInteractOutside={block}
              onOpenAutoFocus={(e) => {
                if (!initialFocus) return;
                const el = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(initialFocus);
                if (el) { e.preventDefault(); el.focus(); }
              }}
              className={cn(
                'hub-card pointer-events-auto w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-pop outline-none',
                'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
                className,
              )}
            >
              <DialogPrimitive.Title className="text-lg font-bold text-slate-900">{title}</DialogPrimitive.Title>
              {children}
            </DialogPrimitive.Content>
          </div>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
