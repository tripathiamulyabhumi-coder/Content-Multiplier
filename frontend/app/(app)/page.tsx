'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Sparkles, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { VideoCard } from '@/components/content/video-card';
import { useFormats, useVideos } from '@/lib/queries';
import { cn } from '@/lib/utils';
import type { ContentFilter } from '@/lib/types';

const FILTERS: { key: ContentFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'none', label: 'Not started' },
  { key: 'partial', label: 'In progress' },
  { key: 'complete', label: 'Complete' },
];

const PAGE_SIZE = 24;

function LibraryInner() {
  const searchParams = useSearchParams();
  const search = searchParams.get('search') ?? '';

  const [filter, setFilter] = React.useState<ContentFilter>('all');
  const [page, setPage] = React.useState(1);

  // Reset to page 1 when the search term or filter changes.
  React.useEffect(() => setPage(1), [search, filter]);

  const { data: formats } = useFormats();
  const totalFormats = formats?.length ?? 7;

  const { data, isLoading, isFetching } = useVideos({
    search: search || undefined,
    content: filter,
    page,
    page_size: PAGE_SIZE,
  });

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Content Library</h1>
        <p className="text-sm text-muted-foreground">
          {total.toLocaleString()} interviews ready to multiply into blog posts,
          social content, quote cards and more.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              'rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors',
              filter === f.key
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
          >
            {f.label}
          </button>
        ))}
        {search && (
          <span className="ml-auto flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-sm text-muted-foreground">
            <Search className="h-3.5 w-3.5" /> “{search}”
          </span>
        )}
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="aspect-video w-full rounded-xl" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : data && data.items.length > 0 ? (
        <div
          className={cn(
            'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
            isFetching && 'opacity-60 transition-opacity'
          )}
        >
          {data.items.map((v) => (
            <VideoCard key={v.id} video={v} totalFormats={totalFormats} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-20 text-center">
          <Sparkles className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            No interviews match this view.
          </p>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" /> Prev
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <LibraryInner />
    </React.Suspense>
  );
}
