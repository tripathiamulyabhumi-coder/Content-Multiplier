import axios, { AxiosError, type AxiosInstance } from 'axios';
import type {
  AuthResponse,
  ContentPiece,
  FormatInfo,
  GenerateResponse,
  PaginatedVideos,
  PublishBody,
  PublishResponse,
  PublishStatus,
  SocialAccount,
  VideoDetail,
  VideoQueryParams,
} from './types';

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8100/api/v1';

// Same key the dashboard uses — a token issued by either app is accepted by
// both backends (shared SECRET_KEY + users table).
export const TOKEN_KEY = 'elets_yt_token';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
}

export const api: AxiosInstance = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      clearToken();
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export function apiErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { detail?: unknown; message?: unknown } | undefined;
    const detail = data?.detail ?? data?.message;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail.length && typeof detail[0] === 'object') {
      const first = detail[0] as { msg?: string };
      if (first.msg) return first.msg;
    }
    if (error.message) return error.message;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

// ---- Auth ----
export async function login(email: string, password: string): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>('/auth/login', { email, password });
  return data;
}

// ---- Formats ----
export async function getFormats(): Promise<FormatInfo[]> {
  const { data } = await api.get<FormatInfo[]>('/content/formats');
  return data;
}

// ---- Videos ----
export async function getVideos(params: VideoQueryParams = {}): Promise<PaginatedVideos> {
  const { data } = await api.get<PaginatedVideos>('/videos', { params });
  return data;
}

export async function getVideoDetail(id: number | string): Promise<VideoDetail> {
  const { data } = await api.get<VideoDetail>(`/videos/${id}`);
  return data;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.readAsDataURL(blob);
  });
}

/** Thumbnail via our API, inlined as a data URI (SVG posters can't use remote URLs).
 *
 * JPEG/PNG are passed through byte-for-byte — re-encoding them would add a
 * second lossy pass and visibly soften the picture. Only WebP (which some
 * SVG→canvas paths won't decode) is converted, and then at near-max quality.
 */
export interface ThumbnailAsset {
  url: string;
  width: number;
  height: number;
}

export async function getThumbnailAsset(videoId: number): Promise<ThumbnailAsset> {
  const res = await api.get(`/videos/${videoId}/thumbnail`, { responseType: 'blob' });
  const blob = res.data as Blob;
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not load thumbnail'));
      i.src = objectUrl;
    });
    const width = img.naturalWidth || 1280;
    const height = img.naturalHeight || 720;

    if (blob.type === 'image/jpeg' || blob.type === 'image/png') {
      // Lossless passthrough — full original quality, no second compression.
      return { url: await blobToDataUrl(blob), width, height };
    }

    // WebP: convert at full resolution and near-max quality.
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.drawImage(img, 0, 0);
    return { url: canvas.toDataURL('image/jpeg', 0.96), width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// ---- AI image generation ----
export interface AiImageStatus {
  configured: boolean;
  model: string | null;
}

export async function getAiImageStatus(): Promise<AiImageStatus> {
  const { data } = await api.get<AiImageStatus>('/content/ai-image/status');
  return data;
}

/** Generate an image from a prompt; returns a data:image/png;base64 URL. */
export async function generateAiImage(
  prompt: string,
  orientation: 'square' | 'portrait' | 'landscape'
): Promise<string> {
  const { data } = await api.post<{ image: string }>('/content/ai-image', {
    prompt,
    orientation,
  });
  return data.image;
}

// ---- AI poster design assistant ----
export interface PosterDesignResult {
  template?: string | null;
  aspect?: string | null;
  accent?: string | null;
  headline?: string | null;
  subtitle?: string | null;
  kicker?: string | null;
  footer?: string | null;
  cta?: string | null;
  date?: string | null;
  time?: string | null;
  venue?: string | null;
  website?: string | null;
  speakers?: { name?: string; role?: string }[] | null;
}

/** Turn a plain-language brief into poster settings (uses the text LLM). */
export async function designPoster(
  brief: string,
  context?: string
): Promise<PosterDesignResult> {
  const { data } = await api.post<PosterDesignResult>('/content/poster-design', {
    brief,
    context: context ?? null,
  });
  return data;
}

// ---- Content ----
export async function generateContent(
  videoId: number,
  contentTypes?: string[],
  regenerate = false
): Promise<GenerateResponse> {
  const { data } = await api.post<GenerateResponse>(
    `/content/videos/${videoId}/generate`,
    { content_types: contentTypes ?? null, regenerate }
  );
  return data;
}

export async function updatePiece(
  pieceId: number,
  payload: { title?: string | null; body?: string; data?: Record<string, unknown> | null }
): Promise<ContentPiece> {
  const { data } = await api.patch<ContentPiece>(`/content/pieces/${pieceId}`, payload);
  return data;
}

export async function regeneratePiece(pieceId: number): Promise<ContentPiece> {
  const { data } = await api.post<ContentPiece>(`/content/pieces/${pieceId}/regenerate`);
  return data;
}

// ---- Social publishing (Zernio) ----
export async function getPublishStatus(): Promise<PublishStatus> {
  const { data } = await api.get<PublishStatus>('/publish/status');
  return data;
}

export async function getSocialAccounts(): Promise<SocialAccount[]> {
  const { data } = await api.get<SocialAccount[]>('/publish/accounts');
  return data;
}

export async function publishPiece(
  pieceId: number,
  body: PublishBody
): Promise<PublishResponse> {
  const { data } = await api.post<PublishResponse>(`/publish/pieces/${pieceId}`, body);
  return data;
}

/** Upload an image to Zernio; returns a public URL for `media_urls`. */
export async function uploadMedia(
  file: Blob,
  filename: string
): Promise<{ url: string }> {
  const form = new FormData();
  form.append('file', file, filename);
  const { data } = await api.post<{ url: string }>('/publish/media', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

/** Download a piece as a file (needs the auth header, so we fetch a blob). */
export async function downloadPiece(pieceId: number, fmt: 'md' | 'txt', filename: string) {
  const res = await api.get(`/content/pieces/${pieceId}/export`, {
    params: { fmt },
    responseType: 'blob',
  });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
