import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import ChangePasswordDialog from '@/features/profile/components/ChangePasswordDialog';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { authApi } from '@/features/auth';
import { SectionCard } from '@/components/shared/SectionCard';

export function AccountSection() {
  const { user, updateUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);

  function start() { setName(user?.name || ''); setError(''); setEditing(true); }
  async function save(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) { setError('Name is required.'); return; }
    setBusy(true); setError('');
    try { const u = await authApi.updateProfile<{ name: string }>({ body: { name: n } }); updateUser({ name: u.name }); setEditing(false); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not update your profile.'); }
    finally { setBusy(false); }
  }
  const field = (label: string, value: string, id: string) => <div><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-600">{label}</dt><dd id={id} className="mt-1 text-sm font-semibold text-slate-900">{value}</dd></div>;
  return (
    <SectionCard spacerWhenNoSub title="Account Information" action={!editing && <Button variant="secondary" size="sm" id="profileEditToggleBtn" onClick={start}>Edit Profile</Button>}>
      {!editing ? (
        <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {field('Name', user?.name || '—', 'profileFieldName')}
          {field('Student ID', user?.studentId || '—', 'profileFieldStudentId')}
          {field('Email', user?.email || '—', 'profileFieldEmail')}
          <div><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Password</dt><dd className="mt-1 flex items-center gap-3"><span className="text-sm font-semibold tracking-widest text-slate-900" aria-hidden="true">••••••••••••</span><button type="button" onClick={() => setDialog(true)} className="text-xs font-bold text-brand-700 hover:underline">Change Password</button></dd></div>
        </dl>
      ) : (
        <form onSubmit={save} className="grid grid-cols-1 gap-4">
          <div><Label htmlFor="profileEditName">Name</Label><Input id="profileEditName" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus /></div>
          {error && <p id="profileEditError" role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700">{error}</p>}
          <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</Button><Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button></div>
        </form>
      )}
      {dialog && <ChangePasswordDialog onClose={() => setDialog(false)} />}
    </SectionCard>
  );
}
