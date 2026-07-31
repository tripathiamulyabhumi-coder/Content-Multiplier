"""``content_pieces`` — the one table this app owns.

Each row is one generated asset (a blog article, a set of LinkedIn posts, a
quote-card set, …) derived from a video's transcript + summary. ``body`` holds
a ready-to-copy text rendering; ``data`` holds the structured payload for rich
UI (e.g. the list of posts, cards, or timestamped chapters).
"""
from __future__ import annotations

import enum
from datetime import datetime
from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.video import Video


class ContentStatus(str, enum.Enum):
    """Per-piece generation status (stored as a plain string column)."""

    PENDING = "pending"
    GENERATING = "generating"
    READY = "ready"
    FAILED = "failed"


class ContentPiece(Base):
    __tablename__ = "content_pieces"
    __table_args__ = (
        # One piece per (video, format). Re-generating overwrites in place.
        UniqueConstraint("video_id", "content_type", name="uq_content_video_type"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    video_id: Mapped[int] = mapped_column(
        ForeignKey("videos.id", ondelete="CASCADE"), index=True, nullable=False
    )

    # One of formats.FORMATS keys, e.g. "blog_article", "linkedin_posts".
    content_type: Mapped[str] = mapped_column(String(32), index=True, nullable=False)

    status: Mapped[str] = mapped_column(
        String(16), default=ContentStatus.PENDING.value, nullable=False
    )
    title: Mapped[Optional[str]] = mapped_column(String(512))
    body: Mapped[str] = mapped_column(Text, default="")
    data: Mapped[Optional[dict[str, Any]]] = mapped_column(JSONB)
    model: Mapped[Optional[str]] = mapped_column(String(64))
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    # True once a human edits the generated text in the UI.
    edited: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    video: Mapped["Video"] = relationship(back_populates="content_pieces")
