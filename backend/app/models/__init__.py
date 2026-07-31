"""ORM models.

The dashboard OWNS videos/transcripts/summaries/users (created by its Alembic
migrations). Here they are re-declared as lightweight, read-only mirrors so we
can query them over the shared database. The only table this app creates and
owns is ``content_pieces``.
"""
from __future__ import annotations

from app.models.content import ContentPiece, ContentStatus
from app.models.summary import Summary
from app.models.transcript import Transcript
from app.models.user import User
from app.models.video import Video

__all__ = [
    "ContentPiece",
    "ContentStatus",
    "Summary",
    "Transcript",
    "User",
    "Video",
]
