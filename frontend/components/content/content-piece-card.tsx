'use client';

import * as React from 'react';
import {
  Copy,
  Check,
  Download,
  RefreshCw,
  Pencil,
  Sparkles,
  AlertTriangle,
  Images,
  Send,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { FormatIcon } from './format-icon';
import { StatusPill } from './status-pill';
import { useToast } from '@/hooks/use-toast';
import { downloadPiece } from '@/lib/api';
import { copyText, cn } from '@/lib/utils';
import {
  useGenerate,
  usePublishStatus,
  useRegeneratePiece,
  useThumbnailAsset,
  useUpdatePiece,
} from '@/lib/queries';
import { PosterStudio } from './poster-studio';
import { PublishModal, type PublishVariant } from './publish-modal';
import type { PosterItem } from '@/lib/poster';
import type { ContentPiece, FormatInfo } from '@/lib/types';

/** Split a piece into the individual texts you might actually post. */
function buildPublishVariants(
  formatKey: string,
  piece: ContentPiece | undefined
): PublishVariant[] {
  const data = (piece?.data ?? {}) as Record<string, unknown>;
  const body = piece?.body ?? '';

  if (formatKey === 'linkedin_posts' && Array.isArray(data.posts)) {
    const list = (data.posts as Record<string, unknown>[])
      .map((p, i) => ({ label: `Post ${i + 1}`, text: String(p?.text ?? '').trim() }))
      .filter((v) => v.text);
    if (list.length) return list;
  }
  if (formatKey === 'twitter_thread' && Array.isArray(data.tweets)) {
    const tweets = (data.tweets as unknown[]).map((t) => String(t).trim()).filter(Boolean);
    if (tweets.length) {
      return [
        { label: 'Full thread', text: tweets.join('\n\n') },
        ...tweets.map((t, i) => ({ label: `Tweet ${i + 1}`, text: t })),
      ];
    }
  }
  if (formatKey === 'quote_cards' && Array.isArray(data.cards)) {
    const list = (data.cards as Record<string, unknown>[])
      .map((c, i) => {
        const quote = String(c?.quote ?? '').trim();
        const author = String(c?.author ?? '').trim();
        return {
          label: `Quote ${i + 1}`,
          text: quote ? `“${quote}”${author ? `\n— ${author}` : ''}` : '',
        };
      })
      .filter((v) => v.text);
    if (list.length) return list;
  }
  return [{ label: 'Full text', text: body }];
}

/** Build poster items from a piece's structured AI output. */
function buildPosterItems(
  formatKey: string,
  piece: ContentPiece | undefined,
  speaker?: string | null
): PosterItem[] {
  const data = (piece?.data ?? {}) as Record<string, unknown>;
  if (formatKey === 'quote_cards' && Array.isArray(data.cards)) {
    return (data.cards as Record<string, unknown>[])
      .map((c) => ({
        text: String(c?.quote ?? '').trim(),
        author: (String(c?.author ?? '').trim() || speaker) ?? '',
        subtitle: String(c?.context ?? '').trim(),
      }))
      .filter((x) => x.text);
  }
  if (formatKey === 'linkedin_posts' && Array.isArray(data.posts)) {
    return (data.posts as Record<string, unknown>[])
      .map((p) => {
        const hook =
          String(p?.hook ?? '').trim() ||
          String(p?.text ?? '').split('. ')[0].trim();
        return { text: hook, author: speaker ?? '', subtitle: '' };
      })
      .filter((x) => x.text);
  }
  // Fallback so ANY format can still attach an image when publishing
  // (Instagram refuses text-only posts): use the title or the opening line.
  const fallback = (piece?.title || (piece?.body ?? '').split('\n')[0] || '').trim();
  if (fallback) {
    return [{ text: fallback.slice(0, 220), author: speaker ?? '', subtitle: '' }];
  }
  return [];
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'content'
  );
}

export function ContentPieceCard({
  videoId,
  videoTitle,
  format,
  piece,
  speaker,
  channel,
}: {
  videoId: number;
  videoTitle: string;
  format: FormatInfo;
  piece?: ContentPiece;
  speaker?: string | null;
  channel?: string | null;
}) {
  const { toast } = useToast();
  const generate = useGenerate(videoId);
  const regenerate = useRegeneratePiece(videoId);
  const update = useUpdatePiece(videoId);

  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [copied, setCopied] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [studioOpen, setStudioOpen] = React.useState(false);
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [publishPresetFile, setPublishPresetFile] = React.useState<File | null>(null);

  const { data: publishStatus } = usePublishStatus();
  const { data: thumb } = useThumbnailAsset(videoId);

  // Shared by the poster + publish modals: brand labels and the video image.
  const posterMeta = React.useMemo(
    () => ({
      kicker: 'elets interviews',
      footer: channel || 'elets',
      imageDataUrl: thumb?.url ?? null,
      imageWidth: thumb?.width ?? null,
      imageHeight: thumb?.height ?? null,
    }),
    [channel, thumb]
  );

  const posterItems = React.useMemo(
    () => buildPosterItems(format.key, piece, speaker),
    [format.key, piece, speaker]
  );
  const publishVariants = React.useMemo(
    () => buildPublishVariants(format.key, piece),
    [format.key, piece]
  );
  // The first quote/hook drives the studio's initial headline.
  const studioItem = React.useMemo<PosterItem>(
    () =>
      posterItems[0] ?? {
        text: (piece?.title || piece?.body || '').slice(0, 180),
        author: speaker ?? '',
        subtitle: '',
      },
    [posterItems, piece, speaker]
  );

  const status = piece?.status;
  const busy = status === 'pending' || status === 'generating';
  const ready = status === 'ready';
  const canStudio = ready;
  const canPublish = ready && !!publishStatus?.configured;

  async function onCopy() {
    if (!piece) return;
    const ok = await copyText(piece.body);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 1500);
    toast(
      ok
        ? { variant: 'success', title: `${format.label} copied` }
        : { variant: 'destructive', title: 'Copy failed' }
    );
  }

  function onDownload() {
    if (!piece) return;
    downloadPiece(piece.id, 'md', `${slugify(videoTitle)}-${format.key}.md`).catch(() =>
      toast({ variant: 'destructive', title: 'Download failed' })
    );
  }

  function onGenerate() {
    generate.mutate(
      { contentTypes: [format.key] },
      {
        onSuccess: () =>
          toast({ title: `${format.label} queued`, description: 'Generating…' }),
        onError: () => toast({ variant: 'destructive', title: 'Could not start' }),
      }
    );
  }

  function onRegenerate() {
    if (!piece) return;
    regenerate.mutate(piece.id, {
      onSuccess: () => toast({ title: `Regenerating ${format.label}…` }),
    });
  }

  function startEdit() {
    setDraft(piece?.body ?? '');
    setEditing(true);
  }

  function saveEdit() {
    if (!piece) return;
    update.mutate(
      { pieceId: piece.id, payload: { body: draft } },
      {
        onSuccess: () => {
          setEditing(false);
          toast({ variant: 'success', title: `${format.label} saved` });
        },
      }
    );
  }

  const bodyIsLong = (piece?.body?.length ?? 0) > 600;

  return (
    <>
    <Card className="flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <FormatIcon name={format.icon} className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">{format.label}</h3>
              {piece?.edited && (
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  edited
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{format.description}</p>
          </div>
        </div>
        {status && <StatusPill status={status} />}
      </div>

      {/* Body */}
      <div className="flex-1 p-4">
        {!piece && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">Not generated yet.</p>
            <Button size="sm" onClick={onGenerate} loading={generate.isPending}>
              <Sparkles className="h-4 w-4" /> Generate
            </Button>
          </div>
        )}

        {busy && (
          <div className="space-y-2 py-2">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Sparkles className="h-4 w-4 animate-pulse text-primary" />
              {status === 'pending' ? 'Queued…' : 'Writing…'}
            </div>
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        )}

        {status === 'failed' && (
          <div className="space-y-3 py-2">
            <div className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="line-clamp-3">
                {piece?.error_message || 'Generation failed.'}
              </span>
            </div>
            <Button size="sm" variant="outline" onClick={onRegenerate} loading={regenerate.isPending}>
              <RefreshCw className="h-4 w-4" /> Try again
            </Button>
          </div>
        )}

        {ready && !editing && (
          <div
            className={cn(
              'whitespace-pre-wrap text-sm leading-relaxed text-foreground/90',
              !expanded && bodyIsLong && 'max-h-64 overflow-hidden'
            )}
          >
            {piece?.title && (
              <p className="mb-2 text-base font-semibold text-foreground">
                {piece.title}
              </p>
            )}
            {piece?.body}
          </div>
        )}

        {ready && editing && (
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-h-[220px] font-mono text-xs"
          />
        )}

        {ready && bodyIsLong && !editing && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="mt-2 text-xs font-medium text-primary hover:underline"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>

      {/* Actions */}
      {ready && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border p-3">
          {!editing ? (
            <>
              <Button size="sm" variant="secondary" onClick={onCopy}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button size="sm" variant="outline" onClick={onDownload}>
                <Download className="h-4 w-4" /> .md
              </Button>
              <Button size="sm" variant="ghost" onClick={startEdit}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              {canStudio && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-primary"
                  onClick={() => setStudioOpen(true)}
                >
                  <Images className="h-4 w-4" /> Poster Studio
                </Button>
              )}
              {canPublish && (
                <Button
                  size="sm"
                  onClick={() => {
                    setPublishPresetFile(null);
                    setPublishOpen(true);
                  }}
                >
                  <Send className="h-4 w-4" /> Publish
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={onRegenerate}
                loading={regenerate.isPending}
              >
                <RefreshCw className="h-4 w-4" /> Regenerate
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={saveEdit} loading={update.isPending}>
                <Check className="h-4 w-4" /> Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
    {piece && (
      <PosterStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        item={studioItem}
        meta={posterMeta}
        videoTitle={videoTitle}
        onPublish={
          canPublish
            ? (file) => {
                setPublishPresetFile(file);
                setPublishOpen(true);
              }
            : undefined
        }
      />
    )}
    {piece && (
      <PublishModal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        pieceId={piece.id}
        formatLabel={format.label}
        variants={publishVariants}
        posterItems={[studioItem]}
        posterMeta={posterMeta}
        initialImageFile={publishPresetFile}
      />
    )}
    </>
  );
}
