'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import {
  generateContent,
  getAiImageStatus,
  getFormats,
  getPublishStatus,
  getSocialAccounts,
  getThumbnailAsset,
  getVideoDetail,
  getVideos,
  publishPiece,
  regeneratePiece,
  updatePiece,
} from './api';
import type { PublishBody, VideoDetail, VideoQueryParams } from './types';

export const queryKeys = {
  formats: ['formats'] as const,
  videos: (params: VideoQueryParams) => ['videos', params] as const,
  video: (id: number | string) => ['video', String(id)] as const,
};

export function useFormats() {
  return useQuery({
    queryKey: queryKeys.formats,
    queryFn: getFormats,
    staleTime: 60 * 60 * 1000, // formats rarely change
  });
}

export function useVideos(params: VideoQueryParams) {
  return useQuery({
    queryKey: queryKeys.videos(params),
    queryFn: () => getVideos(params),
    placeholderData: keepPreviousData,
  });
}

/** Poll while any piece is still pending/generating, so the UI updates live. */
export function useVideoDetail(id: number | string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.video(id),
    queryFn: () => getVideoDetail(id),
    enabled,
    refetchInterval: (query) => {
      const data = query.state.data as VideoDetail | undefined;
      if (!data) return false;
      const busy = data.content_pieces.some(
        (p) => p.status === 'pending' || p.status === 'generating'
      );
      return busy ? 3000 : false;
    },
  });
}

export function useGenerate(videoId: number | string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      contentTypes,
      regenerate,
    }: {
      contentTypes?: string[];
      regenerate?: boolean;
    }) => generateContent(Number(videoId), contentTypes, regenerate ?? false),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.video(videoId) });
    },
  });
}

export function useRegeneratePiece(videoId: number | string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pieceId: number) => regeneratePiece(pieceId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.video(videoId) });
    },
  });
}

/** Video thumbnail (data URI + true pixel size) for embedding into posters. */
export function useThumbnailAsset(videoId: number) {
  return useQuery({
    queryKey: ['thumbnail', videoId],
    queryFn: () => getThumbnailAsset(videoId),
    staleTime: Infinity,
    retry: false,
  });
}

/** Is AI image generation switched on (OpenAI key set on the server)? */
export function useAiImageStatus() {
  return useQuery({
    queryKey: ['ai-image-status'],
    queryFn: getAiImageStatus,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** Is publishing switched on (Zernio API key set on the server)? */
export function usePublishStatus() {
  return useQuery({
    queryKey: ['publish-status'],
    queryFn: getPublishStatus,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** Social accounts connected in Zernio — only fetched when the modal opens. */
export function useSocialAccounts(enabled: boolean) {
  return useQuery({
    queryKey: ['social-accounts'],
    queryFn: getSocialAccounts,
    enabled,
    staleTime: 60 * 1000,
    retry: false,
  });
}

export function usePublishPiece() {
  return useMutation({
    mutationFn: ({ pieceId, body }: { pieceId: number; body: PublishBody }) =>
      publishPiece(pieceId, body),
  });
}

export function useUpdatePiece(videoId: number | string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      pieceId,
      payload,
    }: {
      pieceId: number;
      payload: { title?: string | null; body?: string };
    }) => updatePiece(pieceId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.video(videoId) });
    },
  });
}
