import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui/state';
import { Table, useSay } from '@/features/admin/shared/devUi';
import { dev, errOf, type R } from '@/features/admin/services/adminApi';
import { topicName, type SectionProps } from '@/features/admin/shared/sectionProps';
import type { CoverageRow } from '@/features/admin/types';

/** Coverage and readiness: the per-topic 5 theory + 5 problem-solving minimum and the course-wide gate. */
export function Readiness({ code, topics }: SectionProps) {
  const say = useSay();
  const [r, setR] = useState<R | null>(null);
  useEffect(() => { void dev(`/question-bank/coverage?course=${code}`).then((x) => { setR(x); if (!x.ok) say(errOf(x), true); }); }, [code, say]);
  if (!r) return <LoadingState label="Loading coverage…" />;
  if (!r.ok) return null;
  const g = r.data.gate; const byKey: Record<string, CoverageRow> = {}; ((r.data.rows || []) as CoverageRow[]).forEach((x) => { byKey[`${x.topicId}|${x.questionType}`] = x; });
  const mx = topics.map((t) => { const sa = byKey[`${t.id}|SHORT_ANSWER`] || {}, ps = byKey[`${t.id}|PROBLEM_SOLVING`] || {}; const miss = Math.max(0, 5 - (sa.published || 0)) + Math.max(0, 5 - (ps.published || 0));
    return [t.name, String(sa.published || 0), String(ps.published || 0), miss ? `${miss} missing` : 'meets 5 + 5', String((sa.verifiedNotPublished || 0) + (ps.verifiedNotPublished || 0)), String((sa.unverified || 0) + (ps.unverified || 0))]; });
  return (
    <>
      <p className="text-xs font-bold text-slate-800">Topic Final Test minimum: 5 theory + 5 problem-solving per topic (verified and published; students also need the outline marked IN).</p>
      <Table id="cxTopicMatrix" cols={['Topic', 'Theory published', 'Problem solving published', 'Minimum', 'Verified, not published', 'Unverified']} rows={mx} />
      <p className="text-xs text-slate-700">Published and verified: problem solving {g.problemSolvingPublished} (need {g.problemSolvingNeeded}), short theory {g.shortAnswerPublished} (need {g.shortAnswerNeeded}).</p>
      <p id="cxReadyState" className={`text-sm font-bold ${g.contentReady ? 'text-emerald-800' : 'text-amber-800'}`}>{g.contentReady ? 'CONTENT_READY: the question pool meets the exam requirement.' : 'NOT content-ready: not enough VERIFIED and PUBLISHED questions yet.'}</p>
      <Table cols={['Topic', 'Type', 'Published', 'Verified, not published', 'Unverified']} rows={(r.data.rows as CoverageRow[]).map((x) => [topicName(topics, x.topicId), x.questionType === 'SHORT_ANSWER' ? 'Short theory' : 'Problem solving', x.published, x.verifiedNotPublished, x.unverified])} />
    </>
  );
}
