"""Schemas for social publishing via Zernio."""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel


class PublishStatus(BaseModel):
    """Whether publishing is switched on (i.e. an API key is configured)."""

    configured: bool


class SocialAccount(BaseModel):
    id: str
    platform: str
    profile_id: Optional[str] = None
    username: Optional[str] = None
    display_name: Optional[str] = None
    is_active: bool = True


class PublishRequest(BaseModel):
    """Publish a piece to the chosen connected accounts.

    ``content`` lets the UI send edited/selected text (e.g. just one of the
    three LinkedIn variants) instead of the whole stored body.
    Provide ``scheduled_for`` (ISO 8601) to schedule instead of posting now.
    """

    account_ids: list[str]
    content: Optional[str] = None
    # Public image URLs from POST /publish/media. Instagram REQUIRES at least one.
    media_urls: list[str] = []
    scheduled_for: Optional[str] = None
    timezone: Optional[str] = None


class PublishResponse(BaseModel):
    ok: bool
    scheduled: bool
    platforms: list[str] = []
    detail: Optional[str] = None
