/**
 * Reads the instructor's reference marks (tests/gradingEval/HUMAN_REFERENCE_MARKS.csv) and attaches them to the gold-set cases as `humanMark`.
 * Only rows with a HUMAN MARK, a REVIEWER and a mark inside 0..max are used; everything else stays AI-drafted (and is reported as such).
 * Pure file parsing: no network, no database.
 */
import fs from 'fs';
import type { EvalCase, EvalQuestion } from './metrics';

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF, BOM). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); if (row.some((x) => x !== '')) rows.push(row); }
  return rows;
}

export interface HumanMarksReport { filled: number; rejected: { caseId: string; why: string }[]; total: number }

export function attachHumanMarks(cases: EvalCase[], questions: EvalQuestion[], csvText: string | null): { cases: EvalCase[]; report: HumanMarksReport } {
  const report: HumanMarksReport = { filled: 0, rejected: [], total: cases.length };
  if (!csvText) return { cases, report };
  const rows = parseCsv(csvText); const head = rows.shift() ?? [];
  const col = (n: string) => head.findIndex((h) => h.trim().toUpperCase() === n);
  const iCase = col('CASE'), iMark = col('HUMAN MARK'), iRev = col('REVIEWER');
  if (iCase < 0 || iMark < 0 || iRev < 0) return { cases, report: { ...report, rejected: [{ caseId: '*', why: 'sheet is missing the CASE / HUMAN MARK / REVIEWER columns' }] } };
  const Q = new Map(questions.map((q) => [q.id, q])), marks = new Map<string, number>();
  for (const r of rows) {
    const id = (r[iCase] ?? '').trim(), m = (r[iMark] ?? '').trim(), who = (r[iRev] ?? '').trim();
    if (!id || !m) continue;
    const c = cases.find((x) => x.id === id);
    if (!c) { report.rejected.push({ caseId: id, why: 'unknown case' }); continue; }
    if (!who) { report.rejected.push({ caseId: id, why: 'no reviewer named' }); continue; }
    const n = Number(m), max = Q.get(c.question)!.marks;
    if (!Number.isFinite(n) || n < 0 || n > max) { report.rejected.push({ caseId: id, why: `mark "${m}" is not between 0 and ${max}` }); continue; }
    marks.set(id, n);
  }
  report.filled = marks.size;
  return { cases: cases.map((c) => (marks.has(c.id) ? { ...c, humanMark: marks.get(c.id)! } : c)), report };
}

export const readSheet = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
