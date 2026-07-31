'use client';

import Link from 'next/link';
import { Mic, Clock, Sparkles, CheckCircle2, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { cn, formatDuration, youtubeThumbnail } from '@/lib/utils';
import type { VideoListItem } from '@/lib/types';

export function VideoCard({
  video,
  totalFormats,
}: {
  video: VideoListItem;
  totalFormats: number;
}) {
  const thumb = video.thumbnail || youtubeThumbnail(video.youtube_video_id);
  const ready = video.pieces_ready;
  const pct = totalFormats > 0 ? (ready / totalFormats) * 100 : 0;
  const done = ready >= totalFormats && totalFormats > 0;
  const generating = video.pieces_generating > 0;

  return (
    <Link href={`/videos/${video.id}`} className="group">
      <Card className="flex h-full flex-col overflow-hidden transition-colors hover:border-primary/50">
        <div className="relative aspect-video w-full overflow-hidden bg-muted">
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumb}
              alt=""
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <Sparkles className="h-8 w-8" />
            </div>
          )}
          {video.duration ? (
            <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white">
              <Clock className="h-3 w-3" /> {formatDuration(video.duration)}
            </span>
          ) : null}
          {done && (
            <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-success px-2 py-0.5 text-xs font-semibold text-success-foreground">
              <CheckCircle2 className="h-3 w-3" /> Complete
            </span>
          )}
          {generating && !done && (
            <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-warning px-2 py-0.5 text-xs font-semibold text-warning-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> Generating
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-2 p-4">
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug">
            {video.video_title}
          </h3>
          {video.speaker && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Mic className="h-3 w-3" /> {video.speaker}
            </p>
          )}

          <div className="mt-auto space-y-1.5 pt-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {ready} / {totalFormats} formats
              </span>
              {video.pieces_failed > 0 && (
                <span className="text-destructive">{video.pieces_failed} failed</span>
              )}
            </div>
            <Progress
              value={pct}
              indicatorClassName={cn(done && 'bg-success')}
            />
          </div>
        </div>
      </Card>
    </Link>
  );
}
