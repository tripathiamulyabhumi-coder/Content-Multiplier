"""Create the one table this app owns (``content_pieces``) if it's missing.

We deliberately create ONLY ``ContentPiece.__table__`` — never the dashboard's
videos/transcripts/summaries/users, which are owned by its Alembic migrations.
``checkfirst=True`` makes this idempotent and safe to run on every boot.
"""
from __future__ import annotations

from app.core.database import sync_engine
from app.core.logging import get_logger
from app.models.content import ContentPiece

log = get_logger(__name__)


def ensure_content_table() -> None:
    ContentPiece.__table__.create(bind=sync_engine, checkfirst=True)
    log.info("content_pieces_table_ready")
