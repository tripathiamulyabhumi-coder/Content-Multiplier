"""Background content-generation tasks.

The task generates one format at a time and commits after each, so the UI's
per-format status (pending → generating → ready/failed) updates live — the same
progressive-commit pattern the dashboard uses for pipeline stages.
"""
from __future__ import annotations

from celery import shared_task
from sqlalchemy import select

# Importing the celery app registers it as the default so shared_task binds to
# our broker.
from app.workers.celery_app import celery  # noqa: F401
from app.core.database import session_scope
from app.core.logging import get_logger
from app.models import ContentPiece, Summary, Transcript, Video
from app.models.content import ContentStatus
from app.services import generation
from app.services.formats import FORMAT_ORDER, FORMATS

log = get_logger(__name__)


def _get_or_create_piece(db, video_id: int, content_type: str) -> ContentPiece:
    piece = (
        db.execute(
            select(ContentPiece).where(
                ContentPiece.video_id == video_id,
                ContentPiece.content_type == content_type,
            )
        )
    ).scalar_one_or_none()
    if piece is None:
        piece = ContentPiece(video_id=video_id, content_type=content_type)
        db.add(piece)
    return piece


@shared_task(name="app.workers.tasks.generate_content", bind=True)
def generate_content_task(self, video_id: int, content_types: list[str] | None = None):
    """Generate the requested formats for one video."""
    types = [t for t in (content_types or FORMAT_ORDER) if t in FORMATS]
    log.info("generate_content_start", video_id=video_id, types=types)

    with session_scope() as db:
        video = db.get(Video, video_id)
        transcript = (
            db.execute(select(Transcript).where(Transcript.video_id == video_id))
        ).scalar_one_or_none()
        summary = (
            db.execute(select(Summary).where(Summary.video_id == video_id))
        ).scalar_one_or_none()

        if video is None or transcript is None:
            log.warning("generate_content_skip_no_source", video_id=video_id)
            return {"video_id": video_id, "generated": 0}

        ctx = generation.build_context(video, transcript, summary)

        done = 0
        for ctype in types:
            piece = _get_or_create_piece(db, video_id, ctype)
            piece.status = ContentStatus.GENERATING.value
            piece.error_message = None
            db.add(piece)
            db.commit()  # surface "generating" to the UI immediately

            try:
                result = generation.generate_piece(ctype, ctx)
                piece.title = result["title"]
                piece.body = result["body"]
                piece.data = result["data"]
                piece.model = result["model"]
                piece.status = ContentStatus.READY.value
                piece.edited = False
                done += 1
                log.info("generate_content_piece_ready", video_id=video_id, type=ctype)
            except Exception as exc:  # noqa: BLE001 — one format failing must not
                # abort the rest.
                piece.status = ContentStatus.FAILED.value
                piece.error_message = str(exc)[:1000]
                log.warning(
                    "generate_content_piece_failed",
                    video_id=video_id,
                    type=ctype,
                    error=str(exc)[:200],
                )
            db.add(piece)
            db.commit()

    log.info("generate_content_done", video_id=video_id, generated=done)
    return {"video_id": video_id, "generated": done}
