"""Schemas for content formats, pieces, and generation requests."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class FormatInfo(BaseModel):
    """One entry of the content-format catalogue (drives the UI)."""

    key: str
    label: str
    description: str
    icon: str
    needs_segments: bool


class ContentPieceRead(ORMModel):
    id: int
    video_id: int
    content_type: str
    status: str
    title: Optional[str] = None
    body: str = ""
    data: Optional[dict[str, Any]] = None
    model: Optional[str] = None
    error_message: Optional[str] = None
    edited: bool = False
    created_at: datetime
    updated_at: datetime


class ContentPieceUpdate(BaseModel):
    """Human edits to a generated piece."""

    title: Optional[str] = None
    body: Optional[str] = None
    data: Optional[dict[str, Any]] = None


class GenerateRequest(BaseModel):
    """Kick off generation for a video.

    ``content_types=None`` means "all formats". ``regenerate=True`` re-runs even
    formats that are already ``ready``.
    """

    content_types: Optional[list[str]] = None
    regenerate: bool = False


class GenerateResponse(BaseModel):
    video_id: int
    queued: list[str]
    task_id: Optional[str] = None


class AiImageStatus(BaseModel):
    configured: bool
    model: Optional[str] = None


class AiImageRequest(BaseModel):
    prompt: str
    orientation: str = "portrait"  # square | portrait | landscape


class AiImageResponse(BaseModel):
    image: str  # data:image/png;base64,...


class PosterDesignRequest(BaseModel):
    brief: str
    context: Optional[str] = None


class PosterDesignResult(BaseModel):
    template: Optional[str] = None
    aspect: Optional[str] = None
    accent: Optional[str] = None
    headline: Optional[str] = None
    subtitle: Optional[str] = None
    kicker: Optional[str] = None
    footer: Optional[str] = None
    cta: Optional[str] = None
    date: Optional[str] = None
    time: Optional[str] = None
    venue: Optional[str] = None
    website: Optional[str] = None
    speakers: Optional[list[dict[str, Any]]] = None
