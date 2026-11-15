import { useApiData } from '@/hooks/useApiData';
import { safeHttpUrl } from '@/lib/safeUrl';
import { LoadingState } from '@/components/ui/state';
import { materialsApi } from '@/features/materials/services/materialsApi';

interface Book { title: string; url: string; authors: string[]; cover?: string | null; firstPublishYear?: number | null }
interface BooksResponse { books?: Book[]; unavailable?: boolean }

/**
 * Open Library "Recommended Books" for one topic. Loaded on its own and never blocking the rest of the page: if Open Library is slow, down or
 * rate-limited, only this list shows a message (the classic app's behaviour).
 */
export default function BooksList({ topicId }: { topicId: string }) {
  const { data, error, loading } = useApiData(() => materialsApi.books<BooksResponse>(topicId), [topicId]);
  if (loading) return <LoadingState label="Loading recommended books…" className="text-xs" />;
  if (error || data?.unavailable) return <p className="text-xs text-slate-600">Additional book recommendations are currently unavailable.</p>;
  if (!data?.books || data.books.length === 0) return <p className="text-xs text-slate-600">No book recommendations found for this topic yet.</p>;
  return (
    <ul className="space-y-2">
      {data.books.map((b) => (
        <li key={b.url} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-white p-3">
          {safeHttpUrl(b.cover)
            ? <img src={safeHttpUrl(b.cover)!} alt="" loading="lazy" className="h-14 w-10 shrink-0 rounded-md border border-slate-100 object-cover" />
            : <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-center text-[9px] font-semibold leading-tight text-slate-600">No cover</div>}
          <div className="min-w-0 flex-1">
            {safeHttpUrl(b.url)
              ? <a href={safeHttpUrl(b.url)!} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-slate-900 hover:text-brand-700 hover:underline">{b.title}<span className="sr-only"> (opens in a new tab)</span></a>
              : <span className="text-sm font-bold text-slate-900">{b.title}</span>}
            <p className="mt-0.5 text-xs text-slate-600">{(b.authors || []).join(', ')}</p>
            <p className="mt-1 text-[11px] text-slate-600">{b.firstPublishYear ? `${b.firstPublishYear} · ` : ''}Open Library</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
