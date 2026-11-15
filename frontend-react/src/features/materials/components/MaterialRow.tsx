import { useState } from 'react';
import { Play } from 'lucide-react';
import { studyGuard } from '@/services/studyguard/activityTracker';
import { parseYouTubeEmbedTarget } from '@/features/materials/utils/youtube';
import YouTubePlayer from '@/features/materials/components/YouTubePlayer';
import { Badge } from '@/components/ui/badge';
import { safeHttpUrl } from '@/lib/safeUrl';
import { cn } from '@/lib/utils';
import type { Material } from '@/types/api';
import { materialsApi } from '@/features/materials/services/materialsApi';
import { LANGUAGE_NAME, TYPE_META, isVideoType } from '@/features/materials/utils/materialTypes';

export interface RowProps { m: Material; courseId: string; highlighted: boolean; aiPick?: boolean; playing: boolean; onPlay: (id: string | null) => void; onToggle: (m: Material, done: boolean) => void }

export function MaterialRow({ m, courseId, highlighted, aiPick, playing, onPlay, onToggle }: RowProps) {
  const meta = TYPE_META[m.type] || TYPE_META.OTHER;
  const isChannel = m.linkKind === 'CHANNEL';     // a YouTube channel link is an "explore" fallback, never presented as a verified playlist
  const embeddable = isVideoType(m) && !isChannel && !!parseYouTubeEmbedTarget(m.url);
  const [saving, setSaving] = useState(false);
  async function toggle(done: boolean) {
    onToggle(m, done);                                           // optimistic: the box changes at once ...
    setSaving(true);
    try { await materialsApi.setCompleted(m.id, done); }
    catch { onToggle(m, !done); }                                // ... and goes back if the server could not save it
    finally { setSaving(false); }
  }
  return (
    <li data-mat-id={m.id} data-adaptive-target={highlighted ? 'true' : undefined} className={cn('rounded-xl border p-3', highlighted ? 'border-brand-500 bg-white ring-2 ring-brand-500' : aiPick ? 'border-brand-300 bg-brand-50/40' : 'border-slate-100 bg-white')}>
      <div className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 h-6 w-6 cursor-pointer accent-brand-500 sm:h-4 sm:w-4" checked={m.completed} disabled={saving} onChange={(e) => void toggle(e.target.checked)} aria-label={`Mark "${m.title}" as completed`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {safeHttpUrl(m.url)
              ? (
                <a href={safeHttpUrl(m.url)!} target="_blank" rel="noopener noreferrer" className="mat-link text-sm font-bold text-slate-900 hover:text-brand-700 hover:underline"
                  onClick={() => studyGuard.logInstant('MATERIAL_VIEW', { courseId, topicId: m.topicId, materialId: m.id, source: 'external' })}>
                  {m.title}<span className="sr-only"> (opens in a new tab)</span>
                </a>
              )
              : <span className="mat-link text-sm font-bold text-slate-900" title="This material has no valid web address">{m.title}</span>}
            {isChannel ? <Badge variant="warning" className="border-dashed">Explore on YouTube</Badge> : <Badge variant={meta.variant} className="rounded px-1.5 text-[10px] font-bold uppercase tracking-wide">{meta.label}</Badge>}
            {aiPick && <Badge variant="solid" title="Recommended by your AI study plan">AI pick</Badge>}
            {m.language && LANGUAGE_NAME[m.language] && isVideoType(m) && <Badge variant="neutral">{LANGUAGE_NAME[m.language]}</Badge>}
          </div>
          {m.description && <p className="mt-1 text-xs leading-relaxed text-slate-600">{m.description}</p>}
          <p className="mt-1 text-[11px] text-slate-600">{[m.provider, m.difficulty && m.difficulty.toLowerCase(), m.durationMinutes ? `${m.durationMinutes} min` : null].filter(Boolean).join(' · ')}</p>
          {embeddable && !playing && (
            <button type="button" onClick={() => onPlay(m.id)} className="mt-2 inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100">
              <Play className="h-3 w-3" aria-hidden="true" /> Play Here<span className="sr-only"> {m.title}</span>
            </button>
          )}
        </div>
      </div>
      {playing && <YouTubePlayer key={m.id} material={m} ctx={{ courseId, topicId: m.topicId, materialId: m.id }} onClose={() => onPlay(null)} />}
    </li>
  );
}
