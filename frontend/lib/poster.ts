// Poster engine — builds branded social posters as SVG and exports them as PNG,
// entirely in the browser. Several designed templates, three sizes, and a set
// of styling controls (the "studio"). The video thumbnail is embedded as a
// data URI, never a remote URL (an SVG in an <img> can't fetch external files).

export interface PosterItem {
  text: string;
  author?: string | null;
  subtitle?: string | null;
}

export interface PosterImage {
  url: string; // data URI
  width: number;
  height: number;
}

export type PosterTemplate =
  | 'spotlight'
  | 'caption'
  | 'sidebar'
  | 'photo'
  | 'typographic'
  | 'event';

export type PosterAspect = '4:5' | '1:1' | '9:16' | '1.91:1' | 'original';

export interface EventSpeaker {
  name: string;
  role: string;
  image: PosterImage | null;
}

export interface EventDetails {
  subtitle: string;
  date: string;
  time: string;
  venue: string;
  cta: string;
  website: string;
  speakers: EventSpeaker[];
}

export interface PosterOptions {
  template: PosterTemplate;
  aspect: PosterAspect;
  headline: string;
  author: string;
  context: string;
  kicker: string;
  footer: string;
  accent: string;
  showLogo: boolean;
  showBadge: boolean;
  showYouTube: boolean;
  grade: boolean;
  vignette: number; // 0..1
  // Photo focal point for drag-to-reposition. 0 = centred, -1..1 pans to edges.
  focusX: number;
  focusY: number;
  // Photo zoom. 1 = fit-to-cover (no gaps), up to 3 = zoomed in.
  zoom: number;
  // 'cover' crops to fill; 'contain' shows the WHOLE image (nothing cropped),
  // padded with a blurred fill — use this for a finished poster you uploaded.
  fit: 'cover' | 'contain';
  event: EventDetails;
  image?: PosterImage | null;
}

/** Legacy shape still used by the publish flow. */
export interface PosterMeta {
  kicker?: string | null;
  footer?: string | null;
  imageDataUrl?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
}

export const TEMPLATE_LIST: { key: PosterTemplate; label: string; needsImage: boolean }[] = [
  { key: 'event', label: 'Event', needsImage: false },
  { key: 'spotlight', label: 'Spotlight', needsImage: true },
  { key: 'caption', label: 'Caption', needsImage: true },
  { key: 'sidebar', label: 'Split', needsImage: true },
  { key: 'photo', label: 'Clean Photo', needsImage: true },
  { key: 'typographic', label: 'Bold Quote', needsImage: false },
];

export const ASPECT_LIST: { key: PosterAspect; label: string }[] = [
  { key: '1:1', label: 'Square' },
  { key: '4:5', label: 'Portrait' },
  { key: '1.91:1', label: 'LinkedIn' },
  { key: '9:16', label: 'Story' },
  { key: 'original', label: 'Match image' },
];

export const ACCENT_PRESETS: { name: string; value: string }[] = [
  { name: 'elets Red', value: '#E5342F' },
  { name: 'Royal Blue', value: '#2563EB' },
  { name: 'Teal', value: '#0D9488' },
  { name: 'Amber', value: '#D97706' },
  { name: 'Violet', value: '#7C3AED' },
  { name: 'Slate', value: '#334155' },
];

const DIMS: Record<PosterAspect, { w: number; h: number }> = {
  '4:5': { w: 1080, h: 1350 },
  '1:1': { w: 1080, h: 1080 },
  '9:16': { w: 1080, h: 1920 },
  '1.91:1': { w: 1200, h: 628 },
  original: { w: 1080, h: 1080 }, // placeholder; computed from the image
};

const DARK = '#0B1220';
const PAD = 84;

// --- helpers ---------------------------------------------------------------
function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanQuote(s: string): string {
  return (s || '').trim().replace(/^["'“”]+|["'“”]+$/g, '');
}

function quoteSize(len: number, scale = 1): number {
  const s = len <= 55 ? 58 : len <= 100 ? 50 : len <= 160 ? 43 : len <= 230 ? 37 : 31;
  return Math.round(s * scale);
}

function wrap(text: string, size: number, maxW: number): string[] {
  const maxChars = Math.max(8, Math.floor(maxW / (size * 0.54)));
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (t.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = t;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function commonDefs(o: PosterOptions): string {
  const grade = o.grade
    ? `<filter id="grade" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="1.16"/><feComponentTransfer><feFuncR type="gamma" amplitude="1.06" exponent="0.94" offset="0"/><feFuncG type="gamma" amplitude="1.04" exponent="0.96" offset="0"/><feFuncB type="gamma" amplitude="1.0" exponent="1.03" offset="0"/></feComponentTransfer></filter>`
    : '';
  const vig = `<radialGradient id="vig" cx="0.5" cy="0.46" r="0.78"><stop offset="52%" stop-color="#000000" stop-opacity="0"/><stop offset="100%" stop-color="#000000" stop-opacity="${o.vignette}"/></radialGradient>`;
  const blur = `<filter id="bgBlur" x="-15%" y="-15%" width="130%" height="130%"><feGaussianBlur stdDeviation="34"/></filter>`;
  return grade + vig + blur;
}

function gradeAttr(o: PosterOptions): string {
  return o.grade ? ' filter="url(#grade)"' : '';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** A photo covering a rect, graded + vignetted, cropped around a focal point
 *  (o.focusX / o.focusY) so it can be repositioned by dragging. */
function photoRect(
  o: PosterOptions,
  x: number,
  y: number,
  w: number,
  h: number,
  clipId: string
): string {
  const img = o.image;
  if (!img?.url) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#13233a"/>`;
  }

  // FIT / contain: show the WHOLE image (no crop), padded with a blurred fill.
  if (o.fit === 'contain') {
    const cover = Math.max(w / img.width, h / img.height);
    const bw = img.width * cover;
    const bh = img.height * cover;
    const fitS = Math.min(w / img.width, h / img.height);
    const fw = img.width * fitS;
    const fh = img.height * fitS;
    const fxp = x + (w - fw) / 2;
    const fyp = y + (h - fh) / 2;
    return `<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>
  <g clip-path="url(#${clipId})">
    <image href="${img.url}" x="${x - (bw - w) / 2}" y="${y - (bh - h) / 2}" width="${bw}" height="${bh}" preserveAspectRatio="none" filter="url(#bgBlur)"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#0B1220" opacity="0.35"/>
    <image href="${img.url}" x="${fxp}" y="${fyp}" width="${fw}" height="${fh}" preserveAspectRatio="none"/>
  </g>`;
  }

  // Cover-fit the image over the rect (× zoom), then shift by the focal point.
  const zoom = Math.max(1, o.zoom ?? 1);
  const scale = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * scale;
  const dh = img.height * scale;
  const overX = dw - w;
  const overY = dh - h;
  const fx = clamp(o.focusX ?? 0, -1, 1);
  const fy = clamp(o.focusY ?? 0, -1, 1);
  const ix = x - overX / 2 + (fx * overX) / 2;
  const iy = y - overY / 2 + (fy * overY) / 2;
  return `<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>
  <g clip-path="url(#${clipId})">
    <image href="${img.url}" x="${ix}" y="${iy}" width="${dw}" height="${dh}" preserveAspectRatio="none"${gradeAttr(o)}/>
    ${o.vignette > 0 ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#vig)"/>` : ''}
  </g>`;
}

function logo(o: PosterOptions, x: number, y: number): string {
  if (!o.showLogo) return '';
  const kick = escapeXml((o.kicker || 'elets').toUpperCase());
  return `<g transform="translate(${x},${y})" filter="url(#logoShadow)">
    <rect width="56" height="56" rx="13" fill="${o.accent}"/>
    <text x="28" y="40" text-anchor="middle" font-family="Georgia, serif" font-size="32" font-weight="700" fill="#FFFFFF">e</text>
    <text x="72" y="27" font-family="Arial, Helvetica, sans-serif" font-size="27" font-weight="700" fill="#FFFFFF">elets</text>
    <text x="73" y="49" font-family="Arial, Helvetica, sans-serif" font-size="13.5" letter-spacing="1.8" fill="#DCE3EB">${kick}</text>
  </g>`;
}

const logoShadowDef = `<filter id="logoShadow" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="6" flood-color="#000000" flood-opacity="0.55"/></filter>`;
const textShadowDef = `<filter id="tshadow" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0" dy="2" stdDeviation="9" flood-color="#000000" flood-opacity="0.85"/></filter>`;

function renderQuote(
  o: PosterOptions,
  x: number,
  topY: number,
  maxW: number,
  scale = 1,
  color = '#FFFFFF',
  shadow = false
): { svg: string; endY: number } {
  const text = cleanQuote(o.headline);
  if (!text) return { svg: '', endY: topY };
  const size = quoteSize(text.length, scale);
  const lh = Math.round(size * 1.3);
  let lines = wrap(text, size, maxW);
  if (lines.length > 9) {
    lines = lines.slice(0, 9);
    lines[8] = lines[8].replace(/[.,;:!?]*$/, '') + '…';
  }
  const inner = lines
    .map(
      (ln, i) =>
        `<text x="${x}" y="${topY + i * lh}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${size}" fill="${color}">${escapeXml(
          ln
        )}</text>`
    )
    .join('');
  const svg = shadow ? `<g filter="url(#tshadow)">${inner}</g>` : inner;
  return { svg, endY: topY + (lines.length - 1) * lh };
}

function attribution(
  o: PosterOptions,
  x: number,
  y: number,
  color = '#FFFFFF',
  subColor = '#C3CBD6',
  shadow = false
): string {
  const author = (o.author || '').trim();
  const ctx = (o.context || '').trim();
  let tx = x;
  let parts = '';
  const useBadge = o.showBadge && !!o.image?.url;
  const baseY = useBadge ? y - 14 : y;

  if (useBadge && o.image) {
    const r = 42;
    const cy = y - 20;
    parts += `<clipPath id="badgeClip"><circle cx="${x + r}" cy="${cy}" r="${r}"/></clipPath>
    <circle cx="${x + r}" cy="${cy}" r="${r + 4}" fill="${o.accent}"/>
    <image href="${o.image.url}" x="${x}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#badgeClip)"${gradeAttr(o)}/>`;
    tx = x + r * 2 + 22;
  }
  if (author)
    parts += `<text x="${tx}" y="${baseY}" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700" fill="${color}">${escapeXml(
      author
    )}</text>`;
  if (ctx)
    parts += `<text x="${tx}" y="${baseY + 32}" font-family="Arial, Helvetica, sans-serif" font-size="23" fill="${subColor}">${escapeXml(
      ctx
    )}</text>`;

  return shadow ? `<g filter="url(#tshadow)">${parts}</g>` : parts;
}

function footer(o: PosterOptions, w: number, h: number, shadow = false): string {
  let s = `<line x1="${PAD}" y1="${h - 104}" x2="${w - PAD}" y2="${h - 104}" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
  <text x="${PAD}" y="${h - 58}" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" fill="${o.accent}">${escapeXml(
    o.footer || 'elets'
  )}</text>`;
  if (o.showYouTube)
    s += `<text x="${w - PAD}" y="${h - 58}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="#C3CBD6">▶ elets on YouTube</text>`;
  return shadow ? `<g filter="url(#tshadow)">${s}</g>` : s;
}

function quoteMark(o: PosterOptions, x: number, y: number, size = 220): string {
  return `<text x="${x}" y="${y}" font-family="Georgia, serif" font-size="${size}" font-weight="700" fill="${o.accent}" opacity="0.30">&#8220;</text>`;
}

function svgWrap(w: number, h: number, defs: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`;
}

// --- templates -------------------------------------------------------------
function tplPhoto(w: number, h: number, o: PosterOptions): string {
  const brand = `<linearGradient id="bw" x1="0" y1="1" x2="0.85" y2="0.15"><stop offset="0%" stop-color="${o.accent}" stop-opacity="0.28"/><stop offset="42%" stop-color="${o.accent}" stop-opacity="0"/></linearGradient>`;
  const body = `<rect width="${w}" height="${h}" fill="${DARK}"/>
  ${photoRect(o, 0, 0, w, h, 'c')}
  <rect width="${w}" height="${h}" fill="url(#bw)"/>
  ${logo(o, PAD, 64)}`;
  return svgWrap(w, h, commonDefs(o) + brand + logoShadowDef, body);
}

function tplCaption(w: number, h: number, o: PosterOptions): string {
  const scrim = `<linearGradient id="scr" x1="0" y1="0" x2="0" y2="1"><stop offset="42%" stop-color="${DARK}" stop-opacity="0"/><stop offset="78%" stop-color="${DARK}" stop-opacity="0.82"/><stop offset="100%" stop-color="${DARK}" stop-opacity="0.97"/></linearGradient>`;
  const maxW = w - PAD * 2;
  const attribY = h - 150;
  const q = renderQuote(o, PAD, attribY - 150, maxW, 0.92, '#FFFFFF', true);
  const body = `<rect width="${w}" height="${h}" fill="${DARK}"/>
  ${photoRect(o, 0, 0, w, h, 'c')}
  <rect width="${w}" height="${h}" fill="url(#scr)"/>
  ${logo(o, PAD, 64)}
  <rect x="${PAD + 2}" y="${attribY - 92}" width="82" height="6" rx="3" fill="${o.accent}"/>
  ${q.svg}
  ${attribution(o, PAD, attribY, '#FFFFFF', '#D6DCE4', true)}`;
  return svgWrap(w, h, commonDefs(o) + scrim + logoShadowDef + textShadowDef, body);
}

function tplSpotlight(w: number, h: number, o: PosterOptions): string {
  const bandH = Math.round(h * 0.54);
  const maxW = w - PAD * 2;
  const q = renderQuote(o, PAD, bandH + 132, maxW, 0.98);
  const dividerY = q.endY + 44;
  const body = `<rect width="${w}" height="${h}" fill="${DARK}"/>
  ${photoRect(o, 0, 0, w, bandH, 'c')}
  <rect x="0" y="${bandH - 6}" width="${w}" height="6" fill="${o.accent}"/>
  ${quoteMark(o, PAD - 6, bandH + 120, 150)}
  ${q.svg}
  <rect x="${PAD + 2}" y="${dividerY}" width="82" height="6" rx="3" fill="${o.accent}"/>
  ${attribution(o, PAD, dividerY + 66, '#FFFFFF', '#C3CBD6')}
  ${logo(o, PAD, 60)}
  ${footer(o, w, h)}`;
  return svgWrap(w, h, commonDefs(o) + logoShadowDef, body);
}

function tplSidebar(w: number, h: number, o: PosterOptions): string {
  const panelW = Math.round(w * 0.48);
  const maxW = panelW - PAD - 40;
  const q = renderQuote(o, PAD, Math.round(h * 0.36), maxW, 0.74);
  const dividerY = q.endY + 40;
  const panel = `<linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0E1726"/><stop offset="100%" stop-color="${DARK}"/></linearGradient>`;
  const body = `<rect width="${w}" height="${h}" fill="${DARK}"/>
  ${photoRect(o, panelW, 0, w - panelW, h, 'c')}
  <rect x="0" y="0" width="${panelW}" height="${h}" fill="url(#pg)"/>
  <rect x="${panelW - 6}" y="0" width="6" height="${h}" fill="${o.accent}"/>
  ${quoteMark(o, PAD - 6, Math.round(h * 0.36) - 12, 130)}
  ${q.svg}
  <rect x="${PAD + 2}" y="${dividerY}" width="72" height="6" rx="3" fill="${o.accent}"/>
  ${attribution(o, PAD, dividerY + 62, '#FFFFFF', '#C3CBD6')}
  ${logo(o, PAD, 68)}
  ${o.showYouTube ? `<text x="${PAD}" y="${h - 74}" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="#8A97A6">▶ elets on YouTube</text>` : ''}` ;
  return svgWrap(w, h, commonDefs(o) + panel + logoShadowDef, body);
}

function tplTypographic(w: number, h: number, o: PosterOptions): string {
  const maxW = w - PAD * 2;
  const q = renderQuote(o, PAD, Math.round(h * 0.32), maxW, 1.05);
  const dividerY = q.endY + 48;
  const glow = `<radialGradient id="gl" cx="0.85" cy="0.9" r="0.7"><stop offset="0%" stop-color="${o.accent}" stop-opacity="0.30"/><stop offset="60%" stop-color="${o.accent}" stop-opacity="0"/></radialGradient>`;
  const body = `<rect width="${w}" height="${h}" fill="${DARK}"/>
  <rect width="${w}" height="${h}" fill="url(#gl)"/>
  <rect x="0" y="0" width="12" height="${h}" fill="${o.accent}"/>
  ${quoteMark(o, PAD - 6, Math.round(h * 0.32) - 14, 200)}
  ${q.svg}
  <rect x="${PAD + 2}" y="${dividerY}" width="82" height="6" rx="3" fill="${o.accent}"/>
  ${attribution(o, PAD, dividerY + 66, '#FFFFFF', '#C3CBD6')}
  ${logo(o, PAD, 70)}
  ${footer(o, w, h)}`;
  return svgWrap(w, h, commonDefs(o) + glow + logoShadowDef, body);
}

function eventBg(o: PosterOptions, w: number, h: number): string {
  const a = o.accent;
  const dots = [
    [0.12, 0.84],
    [0.2, 0.72],
    [0.9, 0.62],
    [0.84, 0.78],
    [0.72, 0.52],
    [0.95, 0.44],
  ]
    .map(
      ([px, py]) =>
        `<circle cx="${Math.round(px * w)}" cy="${Math.round(py * h)}" r="4" fill="#3B82F6" opacity="0.45"/>`
    )
    .join('');
  const defs = `<defs>
    <linearGradient id="eg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0A1730"/><stop offset="55%" stop-color="#0B1220"/><stop offset="100%" stop-color="#080D18"/></linearGradient>
    <radialGradient id="egl" cx="0.82" cy="0.2" r="0.62"><stop offset="0%" stop-color="${a}" stop-opacity="0.34"/><stop offset="70%" stop-color="${a}" stop-opacity="0"/></radialGradient>
    <linearGradient id="evScrim" x1="0.1" y1="0" x2="0.72" y2="1"><stop offset="0%" stop-color="#060B16" stop-opacity="0.42"/><stop offset="48%" stop-color="#060B16" stop-opacity="0.68"/><stop offset="100%" stop-color="#060B16" stop-opacity="0.92"/></linearGradient>
    <filter id="evBlur" x="-12%" y="-12%" width="124%" height="124%"><feGaussianBlur stdDeviation="28"/></filter>
    <filter id="evText" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0" dy="2" stdDeviation="7" flood-color="#000000" flood-opacity="0.9"/></filter>
    ${logoShadowDef}
  </defs>`;

  // An AI/uploaded image becomes a soft blurred backdrop (so its own detail/text
  // doesn't compete), with a strong gradient scrim + brand glow so the crisp
  // event text on top always reads cleanly.
  if (o.image?.url) {
    const sc = Math.max(w / o.image.width, h / o.image.height) * 1.1;
    const dw = o.image.width * sc;
    const dh = o.image.height * sc;
    return `${defs}
  <rect width="${w}" height="${h}" fill="#070C16"/>
  <g filter="url(#evBlur)"><image href="${o.image.url}" x="${(w - dw) / 2}" y="${(h - dh) / 2}" width="${dw}" height="${dh}" preserveAspectRatio="none"/></g>
  <rect width="${w}" height="${h}" fill="url(#evScrim)"/>
  <rect width="${w}" height="${h}" fill="url(#egl)"/>`;
  }

  return `${defs}
  <rect width="${w}" height="${h}" fill="url(#eg)"/>
  <rect width="${w}" height="${h}" fill="url(#egl)"/>${dots}`;
}

function eventSpeaker(
  o: PosterOptions,
  cellX: number,
  top: number,
  cellW: number,
  sp: EventSpeaker,
  id: string
): string {
  const size = Math.min(cellW - 12, 188);
  const px = Math.round(cellX + (cellW - size) / 2);
  let photo: string;
  if (sp.image?.url) {
    const sc = Math.max(size / sp.image.width, size / sp.image.height);
    const dw = sp.image.width * sc;
    const dh = sp.image.height * sc;
    photo = `<clipPath id="${id}"><rect x="${px}" y="${top}" width="${size}" height="${size}" rx="18"/></clipPath>
    <rect x="${px - 4}" y="${top - 4}" width="${size + 8}" height="${size + 8}" rx="22" fill="${o.accent}" filter="url(#evText)"/>
    <g clip-path="url(#${id})"><image href="${sp.image.url}" x="${px + (size - dw) / 2}" y="${top + (size - dh) / 2}" width="${dw}" height="${dh}" preserveAspectRatio="none"/></g>`;
  } else {
    const initials =
      (sp.name || '?')
        .split(/\s+/)
        .map((s) => s[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase() || '?';
    const cxx = px + size / 2;
    const cyy = top + size / 2;
    const r = size / 2;
    photo = `<circle cx="${cxx}" cy="${cyy}" r="${r + 3}" fill="${o.accent}" opacity="0.85" filter="url(#evText)"/>
    <circle cx="${cxx}" cy="${cyy}" r="${r}" fill="#14233c"/>
    <text x="${cxx}" y="${cyy + 18}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="700" fill="#FFFFFF" opacity="0.92">${escapeXml(initials)}</text>`;
  }
  const cx = cellX + cellW / 2;
  const nameY = top + size + 42;
  const name = wrap(sp.name || '', 26, cellW)[0] || '';
  const roleLines = wrap(sp.role || '', 19, cellW).slice(0, 2);
  let txt = `<text x="${cx}" y="${nameY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" fill="#FFFFFF">${escapeXml(name)}</text>`;
  roleLines.forEach((ln, i) => {
    txt += `<text x="${cx}" y="${nameY + 28 + i * 23}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="#B8C6D8">${escapeXml(ln)}</text>`;
  });
  return photo + `<g filter="url(#evText)">${txt}</g>`;
}

function tplEvent(w: number, h: number, o: PosterOptions): string {
  const e = o.event;
  const a = o.accent;
  const wide = w / h >= 1.5;
  const title = cleanQuote(o.headline) || 'Event Title';
  const badge = (o.kicker || '').trim();
  const speakers = (e.speakers || [])
    .slice(0, 3)
    .filter((sp) => (sp.name || '').trim() || sp.image?.url);

  let s = eventBg(o, w, h);
  s += logo(o, PAD, 54);
  if (badge) {
    const bw = Math.min(360, 44 + badge.length * 15);
    s += `<rect x="${w - PAD - bw}" y="54" width="${bw}" height="46" rx="10" fill="${a}"/><text x="${w - PAD - bw / 2}" y="84" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" fill="#FFFFFF">${escapeXml(badge.toUpperCase())}</text>`;
  }

  if (wide) {
    const leftW = Math.round(w * 0.56);
    const tSize = Math.round(w * 0.045);
    const tLines = wrap(title, tSize, leftW - PAD);
    const ty = Math.round(h * 0.3);
    s += '<g filter="url(#evText)">';
    tLines.forEach((ln, i) => {
      s += `<text x="${PAD}" y="${ty + i * Math.round(tSize * 1.12)}" font-family="Arial, Helvetica, sans-serif" font-size="${tSize}" font-weight="800" fill="#FFFFFF">${escapeXml(ln)}</text>`;
    });
    s += '</g>';
    let sy = ty + tLines.length * Math.round(tSize * 1.12) + 8;
    if ((e.subtitle || '').trim()) {
      const ss = Math.round(tSize * 0.62);
      wrap(e.subtitle, ss, leftW - PAD)
        .slice(0, 2)
        .forEach((ln, i) => {
          s += `<text x="${PAD}" y="${sy + i * Math.round(ss * 1.2)}" font-family="Arial, Helvetica, sans-serif" font-size="${ss}" font-weight="700" fill="${a}">${escapeXml(ln)}</text>`;
        });
    }
    if (speakers.length) {
      const cellW = Math.floor((leftW - PAD - (speakers.length - 1) * 18) / speakers.length);
      const top = Math.round(h * 0.6);
      speakers.forEach((sp, i) => {
        s += eventSpeaker(o, PAD + i * (cellW + 18), top, cellW, sp, `ws${i}`);
      });
    }
    const cardX = Math.round(w * 0.62);
    const cardW = w - PAD - cardX;
    const cardY = Math.round(h * 0.26);
    const cardH = Math.round(h * 0.52);
    s += `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="20" fill="#0E1A30" fill-opacity="0.72" stroke="${a}" stroke-opacity="0.35"/>`;
    let iy = cardY + 60;
    for (const [lab, val] of [
      ['DATE', e.date],
      ['TIME', e.time],
      ['VENUE', e.venue],
    ] as const) {
      if ((val || '').trim()) {
        const lines = wrap(val, 25, cardW - 60).slice(0, 2);
        s += `<text x="${cardX + 32}" y="${iy}" font-family="Arial, Helvetica, sans-serif" font-size="17" letter-spacing="2" fill="${a}">${lab}</text>`;
        lines.forEach((ln, i) => {
          s += `<text x="${cardX + 32}" y="${iy + 27 + i * 29}" font-family="Arial, Helvetica, sans-serif" font-size="25" font-weight="700" fill="#EAF0F7">${escapeXml(ln)}</text>`;
        });
        iy += 27 + lines.length * 29 + 20;
      }
    }
    if ((e.cta || '').trim()) {
      const cw = Math.min(cardW - 40, 40 + e.cta.length * 15);
      const cyy = cardY + cardH - 80;
      s += `<rect x="${cardX + 32}" y="${cyy}" width="${cw}" height="56" rx="28" fill="${a}"/><text x="${cardX + 32 + cw / 2}" y="${cyy + 37}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="700" fill="#FFFFFF">${escapeXml(e.cta)}</text>`;
    }
  } else {
    const tSize = Math.round(w * 0.072);
    const tLines = wrap(title, tSize, w - 2 * PAD);
    const ty = Math.round(h * 0.17);
    s += '<g filter="url(#evText)">';
    tLines.forEach((ln, i) => {
      s += `<text x="${PAD}" y="${ty + i * Math.round(tSize * 1.1)}" font-family="Arial, Helvetica, sans-serif" font-size="${tSize}" font-weight="800" fill="#FFFFFF">${escapeXml(ln)}</text>`;
    });
    s += '</g>';
    let sy = ty + tLines.length * Math.round(tSize * 1.1) + 10;
    if ((e.subtitle || '').trim()) {
      const ss = Math.round(tSize * 0.6);
      wrap(e.subtitle, ss, w - 2 * PAD)
        .slice(0, 2)
        .forEach((ln, i) => {
          s += `<text x="${PAD}" y="${sy + i * Math.round(ss * 1.2)}" font-family="Arial, Helvetica, sans-serif" font-size="${ss}" font-weight="700" fill="${a}">${escapeXml(ln)}</text>`;
        });
    }
    if (speakers.length) {
      const rowW = w - 2 * PAD;
      const cellW = Math.floor((rowW - (speakers.length - 1) * 24) / speakers.length);
      const used = speakers.length * cellW + (speakers.length - 1) * 24;
      const startX = PAD + Math.round((rowW - used) / 2);
      const top = Math.round(h * 0.46);
      speakers.forEach((sp, i) => {
        s += eventSpeaker(o, startX + i * (cellW + 24), top, cellW, sp, `ns${i}`);
      });
    }
    const infoItems = ([
      ['DATE', e.date],
      ['TIME', e.time],
      ['VENUE', e.venue],
    ] as const).filter(([, v]) => (v || '').trim());
    if (infoItems.length) {
      const infoY = Math.round(h * 0.79);
      const colW = Math.floor((w - 2 * PAD) / infoItems.length);
      infoItems.forEach(([lab, val], i) => {
        const cx = PAD + i * colW;
        s += `<text x="${cx}" y="${infoY}" font-family="Arial, Helvetica, sans-serif" font-size="16" letter-spacing="2" fill="${a}">${lab}</text>`;
        wrap(val, 23, colW - 14)
          .slice(0, 2)
          .forEach((ln, j) => {
            s += `<text x="${cx}" y="${infoY + 27 + j * 25}" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="700" fill="#EAF0F7">${escapeXml(ln)}</text>`;
          });
      });
    }
    if ((e.cta || '').trim()) {
      const cw = Math.min(w - 2 * PAD, 44 + e.cta.length * 16);
      const cx = (w - cw) / 2;
      const cyy = h - 150;
      s += `<rect x="${cx}" y="${cyy}" width="${cw}" height="58" rx="29" fill="${a}"/><text x="${w / 2}" y="${cyy + 38}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="25" font-weight="700" fill="#FFFFFF">${escapeXml(e.cta)}</text>`;
    }
  }

  const website = (e.website || '').trim();
  const foot = (o.footer || '').trim();
  s += `<rect x="0" y="${h - 66}" width="${w}" height="66" fill="${a}" fill-opacity="0.16"/>`;
  if (foot)
    s += `<text x="${PAD}" y="${h - 25}" font-family="Arial, Helvetica, sans-serif" font-size="24" font-weight="700" fill="${a}">${escapeXml(foot)}</text>`;
  if (website)
    s += `<text x="${w - PAD}" y="${h - 25}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#C3CBD6">${escapeXml(website)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
}

const TEMPLATES: Record<PosterTemplate, (w: number, h: number, o: PosterOptions) => string> = {
  photo: tplPhoto,
  caption: tplCaption,
  spotlight: tplSpotlight,
  sidebar: tplSidebar,
  typographic: tplTypographic,
  event: tplEvent,
};

// --- public API ------------------------------------------------------------
export function buildPoster(o: PosterOptions): string {
  let { w, h } = DIMS[o.aspect] ?? DIMS['4:5'];
  // "Match image": make the poster the exact shape of the image, so it fits
  // perfectly with no cropping and no blurred bars.
  if (o.aspect === 'original' && o.image?.url) {
    const scale = 1440 / Math.max(o.image.width, o.image.height);
    w = Math.max(240, Math.round(o.image.width * scale));
    h = Math.max(240, Math.round(o.image.height * scale));
  }
  const hasImg = !!o.image?.url;
  // These templates don't need the video photo to look right.
  const noImageOk = o.template === 'typographic' || o.template === 'event';
  const tpl = !hasImg && !noImageOk ? TEMPLATES.typographic : TEMPLATES[o.template];
  return (tpl ?? TEMPLATES.photo)(w, h, o);
}

export function defaultPosterOptions(
  item: PosterItem,
  meta: PosterMeta = {},
  template: PosterTemplate = 'photo'
): PosterOptions {
  const image =
    meta.imageDataUrl && meta.imageDataUrl.startsWith('data:')
      ? {
          url: meta.imageDataUrl,
          width: meta.imageWidth || 1280,
          height: meta.imageHeight || 720,
        }
      : null;
  return {
    template: image ? template : 'typographic',
    aspect: '4:5',
    headline: (item.text || '').trim(),
    author: (item.author || '').trim(),
    context: (item.subtitle || '').trim(),
    kicker: (meta.kicker || 'elets interviews').trim(),
    footer: (meta.footer || 'elets').trim(),
    accent: '#E5342F',
    showLogo: true,
    showBadge: false,
    showYouTube: true,
    grade: true,
    vignette: 0.45,
    focusX: 0,
    focusY: 0,
    zoom: 1,
    fit: 'cover',
    event: {
      subtitle: (item.subtitle || '').trim(),
      date: '',
      time: '',
      venue: '',
      cta: '',
      website: '',
      speakers: (item.author || '').trim()
        ? [{ name: (item.author || '').trim(), role: '', image: null }]
        : [],
    },
    image,
  };
}

/** Back-compat: a clean full-bleed photo poster (or typographic if no image). */
export function buildPosterSvg(item: PosterItem, meta: PosterMeta = {}): string {
  return buildPoster(defaultPosterOptions(item, meta, 'photo'));
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function svgDims(svg: string): { w: number; h: number } {
  const m = svg.match(/width="(\d+)" height="(\d+)"/);
  return m ? { w: parseInt(m[1], 10), h: parseInt(m[2], 10) } : { w: 1080, h: 1350 };
}

export function svgToPngBlob(svg: string): Promise<Blob> {
  const { w, h } = svgDims(svg);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas not supported'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))),
        'image/png'
      );
    };
    img.onerror = () => reject(new Error('Could not render poster'));
    img.src = svgDataUrl(svg);
  });
}

export async function svgToPngFile(svg: string, filename: string): Promise<File> {
  const blob = await svgToPngBlob(svg);
  return new File([blob], filename, { type: 'image/png' });
}

export async function downloadPosterPng(svg: string, filename: string): Promise<void> {
  const blob = await svgToPngBlob(svg);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
