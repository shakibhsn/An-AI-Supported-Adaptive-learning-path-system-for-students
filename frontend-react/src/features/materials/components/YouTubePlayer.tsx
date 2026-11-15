import { useEffect, useRef, useState } from 'react';
import { safeHttpUrl } from '@/lib/safeUrl';
import { Clock, X } from 'lucide-react';
import { getToken } from '@/services/api/client';
import { studyGuard, type ActivityContext } from '@/services/studyguard/activityTracker';
import { fmtClock } from '@/lib/format';
import { loadYouTubeApi, parseYouTubeEmbedTarget, youTubeErrorMessage } from '@/features/materials/utils/youtube';
import { useToast } from '@/components/feedback/ToastContext';
import { cn } from '@/lib/utils';

interface Props { material: { id: string; title: string; url: string }; ctx: ActivityContext; onClose: () => void }

/**
 * Plays an EXISTING curated playlist/video in place and feeds StudyGuard: the study clock starts when playback starts, pauses when playback pauses or
 * the tab is hidden, and ends when the player closes or the student leaves the page. One player at a time (the page owns which one is open). If the
 * YouTube API or the video cannot load, the original link is offered as the fallback, exactly as in the classic app.
 */
export default function YouTubePlayer({ material, ctx, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState({ seconds: 0, running: false });
  const titleRef = useRef(material.title); titleRef.current = material.title;

  useEffect(() => {
    const target = parseYouTubeEmbedTarget(material.url);
    if (!target || !host.current) return;
    let cancelled = false; let player: { destroy(): void } | null = null; let tick: ReturnType<typeof setInterval> | null = null; let playbackActive = false;
    const holder = host.current;
    const slot = document.createElement('div'); slot.className = 'absolute inset-0'; holder.appendChild(slot);
    const refresh = () => { const s = studyGuard.getState(); setClock({ seconds: s ? s.accumulatedSeconds : 0, running: !!(s && s.running) }); };
    const eligible = () => !cancelled && !!getToken() && holder.isConnected;

    loadYouTubeApi().then(() => {
      if (cancelled || !window.YT) return;
      const YT = window.YT;
      const opts: Record<string, unknown> = {
        // fill the 16:9 box: without these the IFrame API makes a fixed 640 x 390 iframe (tiny on a wide screen, cut off on a phone)
        width: '100%', height: '100%',
        playerVars: target.type === 'playlist' ? { listType: 'playlist', list: target.id, rel: 0, modestbranding: 1 } : { rel: 0, modestbranding: 1 },
        events: {
          onReady: () => { if (!eligible()) return; tick = setInterval(refresh, 1000); refresh(); },
          onStateChange: (e: { data: number }) => {
            if (!eligible()) return;
            if (e.data === YT.PlayerState.PLAYING) {
              playbackActive = true;
              void studyGuard.start('MATERIAL_VIEW', ctx, { paused: true }).then(() => { if (playbackActive && eligible()) studyGuard.resumePlayback(); });
            } else { playbackActive = false; studyGuard.pausePlayback(); }
            refresh();
          },
          onError: (e: { data?: number }) => {
            if (cancelled) return;
            setError(youTubeErrorMessage(e?.data));
            try { player?.destroy(); } catch { /* already gone */ } player = null;
            if (tick) { clearInterval(tick); tick = null; }
            void studyGuard.end();
          },
        },
      };
      if (target.type === 'video') opts.videoId = target.id;          // a playlist embed must omit the key entirely
      try { player = new YT.Player(slot, opts); } catch (e) { console.error('YouTube embed failed to initialize:', e); setError("Couldn't start the embedded player."); }
    }).catch(() => { if (!cancelled) setError("Couldn't load the YouTube player right now."); });

    let wasHidden = document.hidden;
    const onVisibility = () => {
      if (!document.hidden && wasHidden) { const s = studyGuard.getState(); const mins = s ? Math.floor(s.accumulatedSeconds / 60) : 0; toast(`Welcome back! Your ${titleRef.current || 'learning'} session has resumed — ${mins} minute${mins === 1 ? '' : 's'} tracked.`); }
      wasHidden = document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true; playbackActive = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (tick) clearInterval(tick);
      try { player?.destroy(); } catch { /* already gone */ }
      slot.remove();
      void studyGuard.end();                                        // a video can never keep a study span open after leaving
    };
    // the player belongs to this material: a different material mounts a new component (keyed by id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [material.id, material.url]);

  if (error) {
    return (
      <div role="alert" className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        <p className="mb-2 font-semibold">{error}</p>
        <div className="flex items-center gap-4">
          {safeHttpUrl(material.url) && <a href={safeHttpUrl(material.url)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-brand-700 hover:underline">Open on YouTube →<span className="sr-only"> (opens in a new tab)</span></a>}
          <button type="button" onClick={onClose} className="font-bold text-slate-700 hover:underline">Close</button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2" data-testid="yt-player">
      <div className="relative w-full overflow-hidden rounded-xl bg-black" style={{ paddingTop: '56.25%' }}><div ref={host} className="absolute inset-0 [&>iframe]:absolute [&>iframe]:inset-0 [&>iframe]:h-full [&>iframe]:w-full" /></div>
      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-2.5">
        <div className="flex items-center gap-1 text-xs">
          <Clock className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
          <span className="text-slate-600">Active Learning Time:</span>
          <span className="yt-embed-time ml-1 font-mono font-bold text-slate-800">{fmtClock(clock.seconds)}</span>
          <span className={cn('yt-embed-status ml-2 text-xs font-bold', clock.running ? 'text-emerald-700' : 'text-amber-700')}>{clock.running ? 'Learning' : 'Paused'}</span>
        </div>
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 rounded text-xs font-bold text-slate-700 hover:text-red-700"><X className="h-3.5 w-3.5" aria-hidden="true" /> Close</button>
      </div>
    </div>
  );
}
