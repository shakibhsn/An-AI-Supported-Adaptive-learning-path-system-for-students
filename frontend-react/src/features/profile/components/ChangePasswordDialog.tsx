import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { authApi } from '@/features/auth';

function Field({ id, label, value, onChange, autoComplete, inputRef }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string; inputRef?: React.Ref<HTMLInputElement> }) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input id={id} ref={inputRef} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} className="pr-16" />
        <button type="button" onClick={() => setShown((s) => !s)} aria-pressed={shown} className="absolute right-3 top-1/2 -translate-y-1/2 rounded text-[11px] font-bold text-brand-700 hover:underline">{shown ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

/** Change Password (POST /auth/change-password). A wrong current password is shown as a message and never ends the session. */
export default function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState(''); const [next, setNext] = useState(''); const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!current || !next || !confirm) { setMsg({ text: 'All fields are required.', ok: false }); return; }
    if (next !== confirm) { setMsg({ text: 'New passwords do not match.', ok: false }); return; }
    setBusy(true);
    try {
      const r = await authApi.changePassword<{ message?: string }>({ sessionAware: false, body: { currentPassword: current, newPassword: next, confirmNewPassword: confirm } });
      setMsg({ text: r.message || 'Password changed successfully.', ok: true });
      timer.current = setTimeout(onClose, 1500);
    } catch (err) { setMsg({ text: err instanceof Error ? err.message : 'Could not change your password.', ok: false }); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open title="Change Password" onClose={onClose} id="cpDialog" initialFocus="#cpCurrent" className="relative max-w-sm">
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 rounded p-1 text-slate-600 hover:text-slate-900 ls-focus-ring"><X className="h-5 w-5" aria-hidden="true" /></button>
      <form onSubmit={submit} className="space-y-4">
        <Field id="cpCurrent" label="Current Password" value={current} onChange={setCurrent} autoComplete="current-password" inputRef={first} />
        <Field id="cpNew" label="New Password" value={next} onChange={setNext} autoComplete="new-password" />
        <Field id="cpConfirm" label="Confirm New Password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {msg && <p id="cpMessage" role={msg.ok ? 'status' : 'alert'} className={cn('rounded-lg border p-2.5 text-xs font-semibold', msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800')}>{msg.text}</p>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Changing…' : 'Change Password'}</Button>
      </form>
    </Dialog>
  );
}
