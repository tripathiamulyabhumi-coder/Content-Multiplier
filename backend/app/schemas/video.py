"""Video schemas for the browse/detail views."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict

from app.schemas.content import ContentPieceRead


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class VideoListItem(BaseModel):
    """A video in the browse grid, with its content-generation progress."""

    id: int
    youtube_video_id: str
    video_title: str
    channel_name: Optional[str] = None
    thumbnail: Optional[str] = None
    duration: Optional[int] = None
    upload_date: Optional[str] = None
    speaker: Optional[str] = None
    word_count: int = 0
    has_summary: bool = False
    # Content progress across all formats.
    pieces_ready: int = 0
    pieces_total: int = 0
    pieces_failed: int = 0
    pieces_generating: int = 0


class PaginatedVideos(BaseModel):
    items: list[VideoListItem]
    total: int
    page: int
    page_size: int


class VideoDetail(BaseModel):
    """Full detail for one video, including all its content pieces."""

    id: int
    youtube_video_id: str
    video_title: str
    channel_name: Optional[str] = None
    video_url: str
    thumbnail: Optional[str] = None
    duration: Optional[int] = None
    upload_date: Optional[str] = None
    status: str
    # Source material availability.
    speaker: Optional[str] = None
    summary: Optional[str] = None
    word_count: int = 0
    has_transcript: bool = False
    has_segments: bool = False
    content_pieces: list[ContentPieceRead] = []
