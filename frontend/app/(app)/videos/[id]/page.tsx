'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Sparkles,
  RefreshCw,
  Mic,
  Clock,
  Type,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Progress } from '@/components/ui/progress';
import { ContentPieceCard } from '@/components/content/content-piece-card';
import { useFormats, useVideoDetail, useGenerate } from '@/lib/queries';
import { useToast } from '@/hooks/use-toast';
import {
  formatDuration,
  formatNumber,
  youtubeThumbnail,
  youtubeUrl,
} from '@/lib/utils';

export default function VideoDetailPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const { toast } = useToast();
  const { data: formats } = useFormats();
  const { data: video, isLoading } = useVideoDetail(id);
  const generate = useGenerate(id);

  const pieceByType = React.useMemo(() => {
    const map = new Map<string, NonNullable<typeof video>['content_pieces'][number]>();
    video?.content_pieces.forEach((p) => map.set(p.content_type, p));
    return map;
  }, [video]);

  const totalFormats = formats?.length ?? 0;
  const readyCount = video?.content_pieces.filter((p) => p.status === 'ready').length ?? 0;
  const busy = !!video?.content_pieces.some(
    (p) => p.status === 'pending' || p.status === 'generating'
  );

  function generateAll(regenerate = false) {
    generate.mutate(
      { regenerate },
      {
        onSuccess: (res) =>
          toast({
            title: regenerate ? 'Regenerating all formats…' : 'Generating content…',
            description: `${res.queued.length} format${res.queued.length === 1 ? '' : 's'} queued.`,
          }),
        onError: () => toast({ variant: 'destructive', title: 'Could not start generation' }),
      }
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <Skeleton className="h-40 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-56 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!video) {
    return (
      <div className="mx-auto max-w-2xl py-20 text-center text-sm text-muted-foreground">
        Video not found.{' '}
        <Link href="/" className="text-primary hover:underline">
          Back to library
        </Link>
      </div>
    );
  }

  const thumb = video.thumbnail || youtubeThumbnail(video.youtube_video_id);
  const canGenerate = video.has_transcript;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Content Library
      </Link>

      {/* Header */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 md:flex-row">
          {thumb && (
            <div className="relative w-full shrink-0 overflow-hidden rounded-lg bg-muted md:w-72">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumb} alt="" className="aspect-video w-full object-cover" />
            </div>
          )}
          <div className="flex flex-1 flex-col gap-3">
            <h1 className="text-xl font-bold leading-snug">{video.video_title}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {video.speaker && (
                <span className="flex items-center gap-1.5">
                  <Mic className="h-4 w-4" /> {video.speaker}
                </span>
              )}
              {video.duration ? (
                <span className="flex items-center gap-1.5">
                  <Clock className="h-4 w-4" /> {formatDuration(video.duration)}
                </span>
              ) : null}
              <span className="flex items-center gap-1.5">
                <Type className="h-4 w-4" /> {formatNumber(video.word_count)} words
              </span>
              {youtubeUrl(video.youtube_video_id) && (
                <a
                  href={youtubeUrl(video.youtube_video_id)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-primary hover:underline"
                >
                  <ExternalLink className="h-4 w-4" /> Watch on YouTube
                </a>
              )}
            </div>

            {video.summary && (
              <p className="line-clamp-3 text-sm text-muted-foreground">{video.summary}</p>
            )}

            {/* Generate controls */}
            <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
              <Button
                onClick={() => generateAll(false)}
                loading={generate.isPending || busy}
                disabled={!canGenerate}
              >
                <Sparkles className="h-4 w-4" />
                {readyCount === 0 ? `Generate all ${totalFormats}` : 'Generate remaining'}
              </Button>
              {readyCount > 0 && (
                <Button
                  variant="outline"
                  onClick={() => generateAll(true)}
                  loading={generate.isPending}
                  disabled={busy}
                >
                  <RefreshCw className="h-4 w-4" /> Regenerate all
                </Button>
              )}
              <div className="flex min-w-[160px] flex-1 items-center gap-3">
                <Progress
                  value={totalFormats ? (readyCount / totalFormats) * 100 : 0}
                  className="flex-1"
                />
                <span className="whitespace-nowrap text-sm text-muted-foreground">
                  {readyCount} / {totalFormats}
                </span>
              </div>
            </div>

            {!canGenerate && (
              <p className="flex items-center gap-1.5 text-sm text-warning">
                <AlertTriangle className="h-4 w-4" /> This video has no transcript to
                work from.
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Format cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {formats?.map((format) => (
          <ContentPieceCard
            key={format.key}
            videoId={video.id}
            videoTitle={video.video_title}
            format={format}
            piece={pieceByType.get(format.key)}
            speaker={video.speaker}
            channel={video.channel_name}
          />
        ))}
      </div>
    </div>
  );
}
