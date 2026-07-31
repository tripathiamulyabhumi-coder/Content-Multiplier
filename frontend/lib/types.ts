// Mirrors the backend Pydantic schemas.

export interface AuthResponse {
  access_token: string;
  token_type: string;
}

export interface FormatInfo {
  key: string;
  label: string;
  description: string;
  icon: string;
  needs_segments: boolean;
}

export type ContentStatus = 'pending' | 'generating' | 'ready' | 'failed';

export interface ContentPiece {
  id: number;
  video_id: number;
  content_type: string;
  status: ContentStatus;
  title: string | null;
  body: string;
  data: Record<string, unknown> | null;
  model: string | null;
  error_message: string | null;
  edited: boolean;
  created_at: string;
  updated_at: string;
}

export interface VideoListItem {
  id: number;
  youtube_video_id: string;
  video_title: string;
  channel_name: string | null;
  thumbnail: string | null;
  duration: number | null;
  upload_date: string | null;
  speaker: string | null;
  word_count: number;
  has_summary: boolean;
  pieces_ready: number;
  pieces_total: number;
  pieces_failed: number;
  pieces_generating: number;
}

export interface PaginatedVideos {
  items: VideoListItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface VideoDetail {
  id: number;
  youtube_video_id: string;
  video_title: string;
  channel_name: string | null;
  video_url: string;
  thumbnail: string | null;
  duration: number | null;
  upload_date: string | null;
  status: string;
  speaker: string | null;
  summary: string | null;
  word_count: number;
  has_transcript: boolean;
  has_segments: boolean;
  content_pieces: ContentPiece[];
}

export interface GenerateResponse {
  video_id: number;
  queued: string[];
  task_id: string | null;
}

export type ContentFilter = 'all' | 'none' | 'partial' | 'complete';

export interface VideoQueryParams {
  search?: string;
  content?: ContentFilter;
  page?: number;
  page_size?: number;
}

// ---- Social publishing (Zernio) ----
export interface PublishStatus {
  configured: boolean;
}

export interface SocialAccount {
  id: string;
  platform: string;
  profile_id: string | null;
  username: string | null;
  display_name: string | null;
  is_active: boolean;
}

export interface PublishBody {
  account_ids: string[];
  content?: string;
  /** Public image URLs (Instagram requires at least one). */
  media_urls?: string[];
  scheduled_for?: string;
  timezone?: string;
}

export interface PublishResponse {
  ok: boolean;
  scheduled: boolean;
  platforms: string[];
  detail: string | null;
}
