"""Read-only mirror of the dashboard ``summaries`` table."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Summary(Base):
    __tablename__ = "summaries"
    __table_args__ = {"extend_existing": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    video_id: Mapped[int] = mapped_column(
        ForeignKey("videos.id", ondelete="CASCADE"), unique=True, index=True
    )

    summary: Mapped[str] = mapped_column(Text, default="")
    key_points: Mapped[Optional[list[str]]] = mapped_column(JSONB)
    quotes: Mapped[Optional[list[str]]] = mapped_column(JSONB)
    keywords: Mapped[Optional[list[str]]] = mapped_column(JSONB)
    tags: Mapped[Optional[list[str]]] = mapped_column(JSONB)
    topics: Mapped[Optional[list[str]]] = mapped_column(JSONB)
    action_items: Mapped[Optional[list[str]]] = mapped_column(JSONB)
    key_insights: Mapped[Optional[list[str]]] = mapped_column(JSONB)

    sentiment: Mapped[Optional[str]] = mapped_column(String(32))
    speaker: Mapped[Optional[str]] = mapped_column(String(255))
    model: Mapped[Optional[str]] = mapped_column(String(64))

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
