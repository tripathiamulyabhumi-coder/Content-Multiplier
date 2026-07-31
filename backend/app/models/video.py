"""Read-only mirror of the dashboard ``videos`` table.

``status`` is the dashboard's ``processing_status`` Postgres enum; mapped as a
plain string here since we only read it (we care about the value "completed").
"""
from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.content import ContentPiece
    from app.models.summary import Summary
    from app.models.transcript import Transcript


class Video(Base):
    __tablename__ = "videos"
    __table_args__ = {"extend_existing": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    youtube_video_id: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    video_title: Mapped[str] = mapped_column(String(512), default="")
    channel_name: Mapped[Optional[str]] = mapped_column(String(255))
    video_url: Mapped[str] = mapped_column(String(512))
    playlist_name: Mapped[Optional[str]] = mapped_column(String(512))
    upload_date: Mapped[Optional[str]] = mapped_column(String(32))
    duration: Mapped[Optional[int]] = mapped_column(Integer, comment="seconds")
    thumbnail: Mapped[Optional[str]] = mapped_column(String(512))
    status: Mapped[str] = mapped_column(String(32), index=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    transcript: Mapped[Optional["Transcript"]] = relationship(
        viewonly=True, uselist=False
    )
    summary: Mapped[Optional["Summary"]] = relationship(viewonly=True, uselist=False)
    content_pieces: Mapped[list["ContentPiece"]] = relationship(
        back_populates="video", cascade="all, delete-orphan"
    )
