'use client';

import * as React from 'react';
import {
  X,
  Download,
  Send,
  Sparkles,
  Wand2,
  Loader2,
  Move,
  Plus,
  Minus,
  Image as ImageIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  generateAiImage,
  designPoster,
  apiErrorMessage,
  type PosterDesignResult,
} from '@/lib/api';
import { useAiImageStatus } from '@/lib/queries';
import { cn } from '@/lib/utils';
import {
  buildPoster,
  svgDataUrl,
  downloadPosterPng,
  svgToPngFile,
  defaultPosterOptions,
  ACCENT_PRESETS,
  ASPECT_LIST,
  TEMPLATE_LIST,
  type EventDetails,
  type EventSpeaker,
  type PosterImage,
  type PosterItem,
  type PosterMeta,
  type PosterOptions,
  type PosterTemplate,
} from '@/lib/poster';

function slugify(s: string): string {
  return (
    s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) ||
    'poster'
  );
}

/** Load an uploaded file, cap it to a sane size, and normalize to a JPEG data
 *  URI (so WebP/HEIC and huge files still embed + rasterize reliably). */
function fileToPosterImage(file: File): Promise<PosterImage> {
  return new Promise((resolve, reject) => {
    const obj = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      URL.revokeObjectURL(obj);
      if (!ctx) {
        reject(new Error('Canvas not supported'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ url: c.toDataURL('image/jpeg', 0.95), width: w, height: h });
    };
    img.onerror = () => {
      URL.revokeObjectURL(obj);
      reject(new Error('Could not read image'));
    };
    img.src = obj;
  });
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      {children}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[hsl(var(--primary))]"
      />
      {label}
    </label>
  );
}

export function PosterStudio({
  open,
  onClose,
  item,
  meta,
  videoTitle,
  onPublish,
}: {
  open: boolean;
  onClose: () => void;
  item: PosterItem;
  meta: PosterMeta;
  videoTitle: string;
  onPublish?: (file: File, previewUrl: string) => void;
}) {
  const { toast } = useToast();
  const [opts, setOpts] = React.useState<PosterOptions>(() =>
    defaultPosterOptions(item, meta, 'spotlight')
  );
  const [usePhoto, setUsePhoto] = React.useState(true);
  const [uploaded, setUploaded] = React.useState<PosterImage | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [grabbing, setGrabbing] = React.useState(false);
  const [aiPrompt, setAiPrompt] = React.useState('');
  const [aiBusy, setAiBusy] = React.useState(false);
  const [brief, setBrief] = React.useState('');
  const [briefBusy, setBriefBusy] = React.useState(false);
  const { data: aiStatus } = useAiImageStatus();
  const dragging = React.useRef(false);
  const lastPt = React.useRef({ x: 0, y: 0 });
  const previewRef = React.useRef<HTMLDivElement>(null);
  const canDragRef = React.useRef(false);

  const hasImage = !!meta.imageDataUrl && meta.imageDataUrl.startsWith('data:');

  React.useEffect(() => {
    if (open) {
      setOpts(defaultPosterOptions(item, meta, hasImage ? 'spotlight' : 'typographic'));
      setUsePhoto(hasImage);
      setUploaded(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Scroll-to-zoom on the preview (native non-passive listener so we can
  // preventDefault and stop the page from scrolling).
  React.useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!canDragRef.current) return;
      e.preventDefault();
      const f = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      setOpts((p) => ({ ...p, zoom: Math.max(1, Math.min(3, (p.zoom || 1) * f)) }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open]);

  // Uploaded image wins over the video thumbnail.
  const activeImage = uploaded ?? (usePhoto ? opts.image : null);
  const hasActiveImage = !!activeImage;

  const effective = React.useMemo<PosterOptions>(
    () => ({ ...opts, image: activeImage }),
    [opts, activeImage]
  );

  const svg = React.useMemo(() => buildPoster(effective), [effective]);
  const previewUrl = React.useMemo(() => svgDataUrl(svg), [svg]);

  if (!open) return null;

  function set<K extends keyof PosterOptions>(key: K, value: PosterOptions[K]) {
    setOpts((p) => ({ ...p, [key]: value }));
  }

  function setEvent<K extends keyof EventDetails>(key: K, value: EventDetails[K]) {
    setOpts((p) => ({ ...p, event: { ...p.event, [key]: value } }));
  }
  function setSpeaker(i: number, patch: Partial<EventSpeaker>) {
    setOpts((p) => {
      const speakers = p.event.speakers.map((s, j) => (j === i ? { ...s, ...patch } : s));
      return { ...p, event: { ...p.event, speakers } };
    });
  }
  function addSpeaker() {
    setOpts((p) =>
      p.event.speakers.length >= 3
        ? p
        : {
            ...p,
            event: {
              ...p.event,
              speakers: [...p.event.speakers, { name: '', role: '', image: null }],
            },
          }
    );
  }
  function removeSpeaker(i: number) {
    setOpts((p) => ({
      ...p,
      event: { ...p.event, speakers: p.event.speakers.filter((_, j) => j !== i) },
    }));
  }
  async function setSpeakerPhoto(i: number, file: File) {
    try {
      const im = await fileToPosterImage(file);
      setSpeaker(i, { image: im });
    } catch {
      toast({ variant: 'destructive', title: 'Could not read that image' });
    }
  }

  async function handleAiGenerate() {
    const prompt = aiPrompt.trim();
    if (!prompt) {
      toast({ variant: 'destructive', title: 'Describe the image first' });
      return;
    }
    const orientation =
      opts.aspect === '1:1' ? 'square' : opts.aspect === '1.91:1' ? 'landscape' : 'portrait';
    setAiBusy(true);
    try {
      const dataUrl = await generateAiImage(prompt, orientation);
      const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
        im.onerror = () => reject(new Error('bad image'));
        im.src = dataUrl;
      });
      setUploaded({ url: dataUrl, width: dims.w, height: dims.h });
      setUsePhoto(true);
      setOpts((p) => ({
        ...p,
        template: p.template === 'typographic' ? 'spotlight' : p.template,
        focusX: 0,
        focusY: 0,
        zoom: 1,
      }));
      toast({ variant: 'success', title: 'AI image ready' });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Generation failed',
        description: apiErrorMessage(err),
        duration: 9000,
      });
    } finally {
      setAiBusy(false);
    }
  }

  function applyDesign(d: PosterDesignResult) {
    const T = ['event', 'spotlight', 'caption', 'sidebar', 'photo', 'typographic'];
    const A = ['1:1', '4:5', '1.91:1', '9:16'];
    setOpts((p) => {
      const next: PosterOptions = { ...p, event: { ...p.event, speakers: [...p.event.speakers] } };
      if (d.template && T.includes(d.template)) next.template = d.template as PosterTemplate;
      if (d.aspect && A.includes(d.aspect)) next.aspect = d.aspect as PosterOptions['aspect'];
      if (d.accent) next.accent = d.accent;
      if (d.headline) next.headline = d.headline;
      if (d.kicker) next.kicker = d.kicker;
      if (d.footer) next.footer = d.footer;
      const e = next.event;
      if (d.subtitle) e.subtitle = d.subtitle;
      if (d.date) e.date = d.date;
      if (d.time) e.time = d.time;
      if (d.venue) e.venue = d.venue;
      if (d.cta) e.cta = d.cta;
      if (d.website) e.website = d.website;
      if (d.speakers && d.speakers.length) {
        e.speakers = d.speakers
          .slice(0, 3)
          .map((s) => ({ name: s.name || '', role: s.role || '', image: null }));
      }
      return next;
    });
  }

  async function handleBrief() {
    const b = brief.trim();
    if (!b) {
      toast({ variant: 'destructive', title: 'Describe your poster first' });
      return;
    }
    setBriefBusy(true);
    try {
      const ctx = [
        videoTitle ? `Video title (possible event name): ${videoTitle}` : '',
        item.author ? `Speaker: ${item.author}` : '',
        item.text ? `Quote/Content: ${item.text}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const d = await designPoster(b, ctx || undefined);
      applyDesign(d);
      toast({
        variant: 'success',
        title: 'Poster designed ✨',
        description: 'Tweak anything you like.',
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Could not design',
        description: apiErrorMessage(err),
        duration: 9000,
      });
    } finally {
      setBriefBusy(false);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      toast({ variant: 'destructive', title: 'Image too large', description: 'Keep it under 12 MB.' });
      return;
    }
    try {
      const im = await fileToPosterImage(file);
      setUploaded(im);
      setUsePhoto(true);
      setOpts((p) => ({
        ...p,
        template: p.template === 'typographic' ? 'spotlight' : p.template,
        focusX: 0,
        focusY: 0,
      }));
      toast({ variant: 'success', title: 'Image added' });
    } catch {
      toast({ variant: 'destructive', title: 'Could not read that image' });
    }
  }

  // Drag-to-reposition the photo (only when a photo is cover-cropped).
  const canDrag =
    hasActiveImage &&
    effective.template !== 'typographic' &&
    effective.template !== 'event' &&
    opts.fit === 'cover';
  canDragRef.current = canDrag;

  function zoomBy(factor: number) {
    setOpts((p) => ({ ...p, zoom: Math.max(1, Math.min(3, (p.zoom || 1) * factor)) }));
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!canDrag) return;
    dragging.current = true;
    setGrabbing(true);
    lastPt.current = { x: e.clientX, y: e.clientY };
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragging.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - lastPt.current.x;
    const dy = e.clientY - lastPt.current.y;
    lastPt.current = { x: e.clientX, y: e.clientY };
    const kx = (2 / (rect.width || 400)) * 1.4;
    const ky = (2 / (rect.height || 500)) * 1.4;
    setOpts((p) => ({
      ...p,
      focusX: Math.max(-1, Math.min(1, p.focusX + dx * kx)),
      focusY: Math.max(-1, Math.min(1, p.focusY + dy * ky)),
    }));
  }
  function onPointerUp() {
    dragging.current = false;
    setGrabbing(false);
  }

  function autoDesign() {
    const imgTemplates: PosterTemplate[] = ['spotlight', 'caption', 'sidebar', 'photo'];
    const pool = usePhoto ? imgTemplates : (['typographic'] as PosterTemplate[]);
    const t = pool[Math.floor(Math.random() * pool.length)];
    const accent = ACCENT_PRESETS[Math.floor(Math.random() * ACCENT_PRESETS.length)].value;
    setOpts((p) => ({
      ...p,
      template: t,
      accent,
      showBadge: usePhoto && Math.random() > 0.5,
      vignette: 0.35 + Math.random() * 0.25,
      grade: true,
    }));
    toast({ title: 'New design ✨', description: 'Tweak anything you like.' });
  }

  async function onDownload() {
    setBusy(true);
    try {
      await downloadPosterPng(svg, `${slugify(videoTitle)}-poster.png`);
      toast({ variant: 'success', title: 'Poster downloaded' });
    } catch {
      toast({ variant: 'destructive', title: 'Download failed' });
    } finally {
      setBusy(false);
    }
  }

  async function onPublishClick() {
    if (!onPublish) return;
    setBusy(true);
    try {
      const file = await svgToPngFile(svg, `${slugify(videoTitle)}-poster.png`);
      onPublish(file, previewUrl);
      onClose();
    } catch {
      toast({ variant: 'destructive', title: 'Could not prepare the image' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-3"
      onClick={onClose}
    >
      <div
        className="animate-fade-in flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <h3 className="text-sm font-semibold">Poster Studio</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={autoDesign}>
              <Wand2 className="h-4 w-4" /> Auto-design
            </Button>
            <button
              onClick={onClose}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body: controls + preview */}
        <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
          {/* Controls */}
          <div className="w-full space-y-5 overflow-y-auto scrollbar-thin border-b border-border p-4 md:w-1/2 md:border-b-0 md:border-r">
            <Section title="Describe your poster (AI)">
              <Textarea
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                className="min-h-[64px] text-sm"
                placeholder="e.g. 'Event poster for our AI in Education summit, 10 July at The Leela Delhi. Speakers: Jagadish Kumar (Chairman, UGC) and Pankaj Mittal (AIU). Blue and red theme, LinkedIn size.'"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] leading-tight text-muted-foreground">
                  AI picks the template, colours &amp; fills the fields · free
                </span>
                <Button size="sm" onClick={handleBrief} loading={briefBusy}>
                  <Wand2 className="h-4 w-4" /> Design it
                </Button>
              </div>
            </Section>

            <Section title="Template">
              <div className="grid grid-cols-3 gap-2">
                {TEMPLATE_LIST.map((t) => {
                  const disabled = t.needsImage && !hasActiveImage;
                  return (
                    <button
                      key={t.key}
                      disabled={disabled}
                      onClick={() => set('template', t.key)}
                      className={cn(
                        'rounded-md border px-2 py-2 text-xs font-medium transition-colors',
                        opts.template === t.key
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:bg-accent',
                        disabled && 'cursor-not-allowed opacity-40'
                      )}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section title="Size">
              <div className="flex gap-2">
                {ASPECT_LIST.map((a) => (
                  <button
                    key={a.key}
                    onClick={() => set('aspect', a.key)}
                    className={cn(
                      'flex-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors',
                      opts.aspect === a.key
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-muted-foreground hover:bg-accent'
                    )}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </Section>

            {aiStatus?.configured && (
              <Section title="Generate with AI">
                <Textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  className="min-h-[64px] text-sm"
                  placeholder="Describe the image — e.g. 'futuristic AI in education, glowing neural-network head, India Gate skyline at night, deep blue and red accents, cinematic'"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] leading-tight text-muted-foreground">
                    Free · may take ~20s · becomes the poster image/background
                  </span>
                  <Button size="sm" onClick={handleAiGenerate} loading={aiBusy}>
                    <Sparkles className="h-4 w-4" /> Generate
                  </Button>
                </div>
              </Section>
            )}

            <Section title="Headline / Quote">
              <Textarea
                value={opts.headline}
                onChange={(e) => set('headline', e.target.value)}
                className="min-h-[70px] text-sm"
                placeholder="The quote or headline…"
              />
            </Section>

            <Section title="Attribution">
              <Input
                value={opts.author}
                onChange={(e) => set('author', e.target.value)}
                placeholder="Speaker name"
                className="mb-2"
              />
              <Input
                value={opts.context}
                onChange={(e) => set('context', e.target.value)}
                placeholder="Context / topic (optional)"
              />
            </Section>

            <Section title="Accent colour">
              <div className="flex flex-wrap gap-2">
                {ACCENT_PRESETS.map((a) => (
                  <button
                    key={a.value}
                    onClick={() => set('accent', a.value)}
                    title={a.name}
                    className={cn(
                      'h-7 w-7 rounded-full border-2 transition-transform',
                      opts.accent === a.value
                        ? 'scale-110 border-foreground'
                        : 'border-transparent'
                    )}
                    style={{ backgroundColor: a.value }}
                  />
                ))}
              </div>
            </Section>

            {opts.template !== 'event' && (
            <Section title="Photo">
              {!uploaded && (
                <Toggle
                  label="Use the video image"
                  checked={usePhoto}
                  onChange={(v) => {
                    setUsePhoto(v);
                    set('template', v ? 'spotlight' : 'typographic');
                  }}
                />
              )}
              {!hasImage && !uploaded && (
                <p className="text-xs text-muted-foreground">
                  No thumbnail available for this video.
                </p>
              )}

              <div className="pt-1">
                <label className="text-xs text-muted-foreground">
                  {uploaded ? 'Replace with another image' : 'Or upload your own image'}
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUpload}
                  className="mt-1 block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-secondary-foreground"
                />
              </div>
              {uploaded && (
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={uploaded.url}
                    alt="Uploaded"
                    className="h-12 w-12 rounded object-cover"
                  />
                  <span className="text-xs text-muted-foreground">Using your image</span>
                  <button
                    onClick={() => setUploaded(null)}
                    className="ml-auto text-xs font-medium text-primary hover:underline"
                  >
                    {hasImage ? 'Use video image' : 'Remove'}
                  </button>
                </div>
              )}

              {hasActiveImage && (
                <div className="space-y-2 pt-1">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => set('fit', 'cover')}
                      className={cn(
                        'flex-1 rounded-md border px-2 py-1.5 text-xs font-medium',
                        opts.fit === 'cover'
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:bg-accent'
                      )}
                    >
                      Fill (crop)
                    </button>
                    <button
                      type="button"
                      onClick={() => set('fit', 'contain')}
                      className={cn(
                        'flex-1 rounded-md border px-2 py-1.5 text-xs font-medium',
                        opts.fit === 'contain'
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:bg-accent'
                      )}
                    >
                      Fit (whole image)
                    </button>
                  </div>
                  {opts.fit === 'contain' && (
                    <p className="text-xs text-muted-foreground">
                      Whole image shown — nothing cropped, padded to the size.
                    </p>
                  )}
                  {opts.fit === 'cover' && (
                    <div className="space-y-2">
                  <Toggle
                    label="Cinematic grade"
                    checked={opts.grade}
                    onChange={(v) => set('grade', v)}
                  />
                  <label className="block text-xs text-muted-foreground">
                    Darken edges (vignette)
                    <input
                      type="range"
                      min={0}
                      max={0.8}
                      step={0.05}
                      value={opts.vignette}
                      onChange={(e) => set('vignette', parseFloat(e.target.value))}
                      className="mt-1 w-full accent-[hsl(var(--primary))]"
                    />
                  </label>
                  <label className="block text-xs text-muted-foreground">
                    <span className="flex items-center justify-between">
                      <span>Zoom</span>
                      <span>{Math.round((opts.zoom || 1) * 100)}%</span>
                    </span>
                    <div className="mt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => zoomBy(1 / 1.15)}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-border hover:bg-accent"
                        aria-label="Zoom out"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="range"
                        min={1}
                        max={3}
                        step={0.05}
                        value={opts.zoom}
                        onChange={(e) => set('zoom', parseFloat(e.target.value))}
                        className="flex-1 accent-[hsl(var(--primary))]"
                      />
                      <button
                        type="button"
                        onClick={() => zoomBy(1.15)}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-border hover:bg-accent"
                        aria-label="Zoom in"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </label>
                    </div>
                  )}
                </div>
              )}
            </Section>
            )}

            {opts.template === 'event' && (
              <Section title="Event details">
                <div className="mb-2 flex items-center justify-between rounded-md border border-border p-2">
                  <Toggle
                    label="Image background"
                    checked={usePhoto}
                    onChange={setUsePhoto}
                  />
                  <span className="text-[11px] text-muted-foreground">
                    off = clean gradient
                  </span>
                </div>
                <Input
                  value={opts.event.subtitle}
                  onChange={(e) => setEvent('subtitle', e.target.value)}
                  placeholder="Subtitle (e.g. Shaping the Future of Learning)"
                  className="mb-2"
                />
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <Input
                    value={opts.event.date}
                    onChange={(e) => setEvent('date', e.target.value)}
                    placeholder="Date"
                  />
                  <Input
                    value={opts.event.time}
                    onChange={(e) => setEvent('time', e.target.value)}
                    placeholder="Time"
                  />
                </div>
                <Input
                  value={opts.event.venue}
                  onChange={(e) => setEvent('venue', e.target.value)}
                  placeholder="Venue"
                  className="mb-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={opts.event.cta}
                    onChange={(e) => setEvent('cta', e.target.value)}
                    placeholder="Button text"
                  />
                  <Input
                    value={opts.event.website}
                    onChange={(e) => setEvent('website', e.target.value)}
                    placeholder="Website"
                  />
                </div>

                <div className="space-y-2 pt-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Speakers ({opts.event.speakers.length}/3)
                  </p>
                  {opts.event.speakers.map((sp, i) => (
                    <div key={i} className="space-y-1.5 rounded-md border border-border p-2">
                      <div className="flex items-center gap-2">
                        <Input
                          value={sp.name}
                          onChange={(e) => setSpeaker(i, { name: e.target.value })}
                          placeholder="Name"
                          className="h-8"
                        />
                        <button
                          onClick={() => removeSpeaker(i)}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                          aria-label="Remove speaker"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <Input
                        value={sp.role}
                        onChange={(e) => setSpeaker(i, { role: e.target.value })}
                        placeholder="Role / title"
                        className="h-8"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) setSpeakerPhoto(i, f);
                          }}
                          className="block w-full text-xs text-muted-foreground file:mr-2 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-xs file:font-medium file:text-secondary-foreground"
                        />
                        {sp.image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={sp.image.url}
                            alt=""
                            className="h-8 w-8 shrink-0 rounded object-cover"
                          />
                        )}
                      </div>
                    </div>
                  ))}
                  {opts.event.speakers.length < 3 && (
                    <Button size="sm" variant="outline" onClick={addSpeaker}>
                      <Plus className="h-4 w-4" /> Add speaker
                    </Button>
                  )}
                </div>
              </Section>
            )}

            <Section title="Elements">
              <div className="grid grid-cols-2 gap-2">
                <Toggle label="elets logo" checked={opts.showLogo} onChange={(v) => set('showLogo', v)} />
                <Toggle
                  label="Video badge"
                  checked={opts.showBadge}
                  onChange={(v) => set('showBadge', v)}
                />
                <Toggle
                  label="YouTube line"
                  checked={opts.showYouTube}
                  onChange={(v) => set('showYouTube', v)}
                />
              </div>
            </Section>
          </div>

          {/* Preview */}
          <div className="flex w-full flex-col items-center justify-center gap-2 bg-[#0b0f17] p-4 md:w-1/2">
            <div
              ref={previewRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              className={cn(
                'relative flex max-h-[56vh] touch-none select-none items-center justify-center',
                canDrag ? (grabbing ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Poster preview"
                draggable={false}
                className="max-h-[56vh] w-auto rounded-lg border border-border shadow-xl"
                style={{ maxWidth: '100%' }}
              />
            </div>
            {canDrag && (
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Move className="h-3.5 w-3.5" /> Drag to move · scroll to zoom
                </span>
                {(opts.focusX !== 0 || opts.focusY !== 0 || (opts.zoom || 1) !== 1) && (
                  <button
                    onClick={() =>
                      setOpts((p) => ({ ...p, focusX: 0, focusY: 0, zoom: 1 }))
                    }
                    className="font-medium text-primary hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 border-t border-border p-3">
          <span className="hidden text-xs text-muted-foreground sm:block">
            <ImageIcon className="mr-1 inline h-3.5 w-3.5" />
            {opts.aspect === '4:5'
              ? '1080×1350'
              : opts.aspect === '1:1'
              ? '1080×1080'
              : '1080×1920'}{' '}
            PNG
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onDownload} loading={busy}>
              <Download className="h-4 w-4" /> Download
            </Button>
            {onPublish && (
              <Button size="sm" onClick={onPublishClick} loading={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Publish this
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
