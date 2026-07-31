'use client';

import * as React from 'react';
import {
  X,
  Send,
  CalendarClock,
  Loader2,
  AlertTriangle,
  Globe,
  Linkedin,
  Twitter,
  Instagram,
  Facebook,
  Youtube,
  ExternalLink,
  ImagePlus,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { apiErrorMessage, uploadMedia } from '@/lib/api';
import { useSocialAccounts, usePublishPiece } from '@/lib/queries';
import {
  buildPosterSvg,
  svgDataUrl,
  svgToPngBlob,
  type PosterItem,
  type PosterMeta,
} from '@/lib/poster';
import { cn } from '@/lib/utils';

const PLATFORM_ICONS: Record<string, LucideIcon> = {
  linkedin: Linkedin,
  twitter: Twitter,
  x: Twitter,
  instagram: Instagram,
  facebook: Facebook,
  youtube: Youtube,
};

function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  const Icon = PLATFORM_ICONS[platform.toLowerCase()] ?? Globe;
  return <Icon className={className} />;
}

export interface PublishVariant {
  label: string;
  text: string;
}

export function PublishModal({
  open,
  onClose,
  pieceId,
  formatLabel,
  variants,
  posterItems,
  posterMeta,
  initialImageFile,
}: {
  open: boolean;
  onClose: () => void;
  pieceId: number;
  formatLabel: string;
  variants: PublishVariant[];
  posterItems?: PosterItem[];
  posterMeta?: PosterMeta;
  /** A ready image handed over from the Poster Studio's "Publish this". */
  initialImageFile?: File | null;
}) {
  const { toast } = useToast();
  const accountsQuery = useSocialAccounts(open);
  const publish = usePublishPiece();

  const [variantIdx, setVariantIdx] = React.useState(0);
  const [content, setContent] = React.useState('');
  const [selected, setSelected] = React.useState<string[]>([]);
  const [scheduleOn, setScheduleOn] = React.useState(false);
  const [scheduleAt, setScheduleAt] = React.useState('');
  const [attachPoster, setAttachPoster] = React.useState(false);
  const [posterIdx, setPosterIdx] = React.useState(0);
  const [customFile, setCustomFile] = React.useState<File | null>(null);
  const [uploading, setUploading] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setVariantIdx(0);
      setContent(variants[0]?.text ?? '');
      setSelected([]);
      setScheduleOn(false);
      setScheduleAt('');
      setAttachPoster(false);
      setPosterIdx(0);
      setCustomFile(initialImageFile ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Preview for an uploaded / studio-provided image file.
  const [customPreview, setCustomPreview] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!customFile) {
      setCustomPreview(null);
      return;
    }
    const url = URL.createObjectURL(customFile);
    setCustomPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [customFile]);

  if (!open) return null;

  const accounts = accountsQuery.data ?? [];
  const chosen = accounts.filter((a) => selected.includes(a.id));
  const needsImage = chosen.some((a) => a.platform.toLowerCase() === 'instagram');
  const hasPoster = !!posterItems && posterItems.length > 0;
  const hasImage = !!customFile || (attachPoster && hasPoster);
  const busy = publish.isPending || uploading;

  function chooseVariant(i: number) {
    setVariantIdx(i);
    setContent(variants[i]?.text ?? '');
  }

  function toggle(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function submit() {
    if (!content.trim()) {
      toast({ variant: 'destructive', title: 'Nothing to publish' });
      return;
    }
    if (selected.length === 0) {
      toast({ variant: 'destructive', title: 'Pick at least one account' });
      return;
    }
    if (needsImage && !hasImage) {
      toast({
        variant: 'destructive',
        title: 'Instagram needs an image',
        description: 'Attach the poster or upload an image.',
      });
      return;
    }

    // Upload the image first (Zernio needs a public URL).
    let mediaUrls: string[] = [];
    try {
      setUploading(true);
      if (customFile) {
        mediaUrls = [(await uploadMedia(customFile, customFile.name)).url];
      } else if (attachPoster && hasPoster) {
        const svg = buildPosterSvg(posterItems![posterIdx], posterMeta ?? {});
        const blob = await svgToPngBlob(svg);
        mediaUrls = [(await uploadMedia(blob, 'poster.png')).url];
      }
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Image upload failed',
        description: apiErrorMessage(err),
      });
      setUploading(false);
      return;
    }
    setUploading(false);

    publish.mutate(
      {
        pieceId,
        body: {
          account_ids: selected,
          content,
          media_urls: mediaUrls,
          scheduled_for: scheduleOn && scheduleAt ? scheduleAt : undefined,
          timezone: scheduleOn
            ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : undefined,
        },
      },
      {
        onSuccess: (res) => {
          // Zernio accepted it, but the network itself may have rejected it.
          if (!res.ok) {
            toast({
              variant: 'destructive',
              title: `${res.platforms.join(', ')} rejected this post`,
              description: res.detail ?? 'Publishing failed.',
              duration: 9000,
            });
            return; // keep the modal open so you can adjust and retry
          }
          toast({
            variant: 'success',
            title: res.scheduled ? 'Scheduled!' : 'Published!',
            description: res.platforms.join(', '),
          });
          onClose();
        },
        onError: (err) =>
          toast({
            variant: 'destructive',
            title: 'Could not publish',
            description: apiErrorMessage(err),
          }),
      }
    );
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="animate-fade-in flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Send className="h-5 w-5 text-primary" />
            <h3 className="text-sm font-semibold">Publish — {formatLabel}</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto scrollbar-thin p-4">
          {/* Which version */}
          {variants.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {variants.map((v, i) => (
                <button
                  key={v.label}
                  onClick={() => chooseVariant(i)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    i === variantIdx
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:bg-accent'
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}

          {/* Text */}
          <div>
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="min-h-[150px] text-sm"
            />
            <p className="mt-1 text-right text-xs text-muted-foreground">
              {content.length} characters
            </p>
          </div>

          {/* Accounts */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Post to
            </p>

            {accountsQuery.isLoading && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading connected accounts…
              </p>
            )}

            {accountsQuery.isError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{apiErrorMessage(accountsQuery.error)}</span>
              </div>
            )}

            {!accountsQuery.isLoading &&
              !accountsQuery.isError &&
              accounts.length === 0 && (
                <div className="space-y-2 rounded-md border border-dashed border-border p-4 text-center">
                  <p className="text-sm text-muted-foreground">
                    No social accounts connected yet.
                  </p>
                  <a
                    href="https://zernio.com/dashboard/connections"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                  >
                    Connect one in Zernio <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

            {accounts.map((a) => (
              <label
                key={a.id}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md border p-2.5 transition-colors',
                  selected.includes(a.id)
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:bg-accent'
                )}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(a.id)}
                  onChange={() => toggle(a.id)}
                  className="h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <PlatformIcon platform={a.platform} className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium capitalize">{a.platform}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {a.username || a.display_name || ''}
                </span>
              </label>
            ))}
          </div>

          {/* Image */}
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <ImagePlus className="h-3.5 w-3.5" /> Image
              {needsImage && (
                <span className="normal-case text-destructive">
                  — required for Instagram
                </span>
              )}
            </p>

            {hasPoster && (
              <label className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-2.5 hover:bg-accent">
                <input
                  type="checkbox"
                  checked={attachPoster}
                  onChange={(e) => {
                    setAttachPoster(e.target.checked);
                    if (e.target.checked) setCustomFile(null);
                  }}
                  className="h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <span className="text-sm">Attach the video image (1080×1350)</span>
              </label>
            )}

            {attachPoster && hasPoster && (
              <div className="space-y-2">
                {posterItems!.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {posterItems!.map((_, i) => (
                      <button
                        key={i}
                        onClick={() => setPosterIdx(i)}
                        className={cn(
                          'h-7 w-7 rounded-md border text-xs font-medium',
                          i === posterIdx
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-muted-foreground hover:bg-accent'
                        )}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={svgDataUrl(buildPosterSvg(posterItems![posterIdx], posterMeta ?? {}))}
                  alt="Poster to attach"
                  className="w-32 rounded-md border border-border"
                />
              </div>
            )}

            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setCustomFile(f);
                if (f) setAttachPoster(false);
              }}
              className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-secondary-foreground"
            />
            {customFile && (
              <div className="flex items-center gap-3">
                {customPreview && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={customPreview}
                    alt="Attached"
                    className="h-20 w-20 rounded-md border border-border object-cover"
                  />
                )}
                <p className="text-xs text-muted-foreground">
                  Attached: {customFile.name}
                </p>
              </div>
            )}

            {needsImage && !hasImage && (
              <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 p-2.5 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Instagram can&apos;t post text on its own — attach the poster or an
                  image.
                </span>
              </div>
            )}
          </div>

          {/* Schedule */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={scheduleOn}
                onChange={(e) => setScheduleOn(e.target.checked)}
                className="h-4 w-4 accent-[hsl(var(--primary))]"
              />
              <CalendarClock className="h-4 w-4 text-muted-foreground" />
              Schedule for later
            </label>
            {scheduleOn && (
              <input
                type="datetime-local"
                value={scheduleAt}
                onChange={(e) => setScheduleAt(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border p-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={submit}
            loading={busy}
            disabled={accounts.length === 0}
          >
            {uploading ? (
              'Uploading image…'
            ) : scheduleOn ? (
              <>
                <CalendarClock className="h-4 w-4" /> Schedule
              </>
            ) : (
              <>
                <Send className="h-4 w-4" /> Post now
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
