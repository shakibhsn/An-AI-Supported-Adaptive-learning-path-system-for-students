import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { DBTN, Field, INPUT, Table, useSay, utc } from '@/features/admin/shared/devUi';
import { dev, errOf } from '@/features/admin/services/adminApi';
import type { AuditEntry } from '@/features/admin/types';

const AUDIT_TYPES: [string, string][] = [['', 'All records'], ['ExamQuestionVersion', 'Question versions'], ['ExamQuestion', 'Questions'], ['CourseExamConfig', 'Exam configuration'], ['TestingOverride', 'Testing overrides'], ['CourseExamAttempt', 'Course exam attempts'], ['TestingExamAttempt', 'Testing attempts']];
/** Audit trail, filterable by record type. */
export function Audit() {
  const say = useSay();
  const [type, setType] = useState('');
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const load = useCallback(async (t: string) => { const r = await dev(`/audit?limit=100${t ? `&entityType=${encodeURIComponent(t)}` : ''}`); if (!r.ok) { say(errOf(r), true); setRows([]); return; } setRows(r.data.entries); }, [say]);
  useEffect(() => { void load(''); }, [load]);
  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Record type"><select id="cxAuditType" className={INPUT} value={type} onChange={(e) => setType(e.target.value)}>{AUDIT_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
        <button type="button" className={DBTN} id="cxAuditGo" onClick={() => void load(type)}>Show</button>
      </div>
      {!rows ? <LoadingState label="Loading…" /> : <Table id="cxAuditOut" cols={['When (UTC)', 'Who', 'Role', 'Action', 'Record', 'Reason']} rows={rows.map((e) => [String(e.at).replace('T', ' ').slice(0, 19), String(e.actorId).slice(0, 8), e.actorRole, e.action, `${e.entityType} ${String(e.entityId).slice(0, 8)}`, e.reason || ''])} />}
    </>
  );
}

export { utc };
