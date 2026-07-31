"""Browse + detail routes for source videos.

Only videos that already have a transcript are shown — those are the ones the
Content Multiplier can act on. Each row carries its content-generation progress.
"""
from __future__ import annotations

from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import String, and_, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import ContentPiece, Summary, Transcript, User, Video
from app.schemas.content import ContentPieceRead
from app.schemas.video import PaginatedVideos, VideoDetail, VideoListItem

router = APIRouter(prefix="/videos", tags=["videos"])

# Aggregate of content-piece counts per video, reused by list + filter.
_ready = func.sum(case((ContentPiece.status == "ready", 1), else_=0))
_failed = func.sum(case((ContentPiece.status == "failed", 1), else_=0))
_generating = func.sum(case((ContentPiece.status == "generating", 1), else_=0))


def _pieces_subquery():
    return (
        select(
            ContentPiece.video_id.label("vid"),
            func.count(ContentPiece.id).label("total"),
            _ready.label("ready"),
            _failed.label("failed"),
            _generating.label("generating"),
        )
        .group_by(ContentPiece.video_id)
        .subquery()
    )


@router.get("", response_model=PaginatedVideos)
async def list_videos(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
    search: Optional[str] = None,
    content: str = Query("all", pattern="^(all|none|partial|complete)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
):
    pieces = _pieces_subquery()
    total_col = func.coalesce(pieces.c.total, 0)
    ready_col = func.coalesce(pieces.c.ready, 0)

    base = (
        select(
            Video,
            Transcript.word_count,
            Summary.speaker,
            func.coalesce(pieces.c.total, 0),
            func.coalesce(pieces.c.ready, 0),
            func.coalesce(pieces.c.failed, 0),
            func.coalesce(pieces.c.generating, 0),
            case((Summary.id.is_(None), False), else_=True),
        )
        .join(Transcript, Transcript.video_id == Video.id)
        .outerjoin(Summary, Summary.video_id == Video.id)
        .outerjoin(pieces, pieces.c.vid == Video.id)
        # videos.status is a Postgres enum; cast to text so the comparison
        # binds as varchar (no implicit enum = varchar operator exists).
        .where(cast(Video.status, String) == "completed")
    )

    if search:
        like = f"%{search.strip()}%"
        base = base.where(
            or_(Video.video_title.ilike(like), Summary.speaker.ilike(like))
        )

    # Filter by generation progress. 7 = number of formats (all ready).
    if content == "none":
        base = base.where(total_col == 0)
    elif content == "complete":
        base = base.where(and_(total_col > 0, ready_col >= 7))
    elif content == "partial":
        base = base.where(and_(total_col > 0, ready_col < 7))

    # Total count for pagination (wrap the filtered query).
    count_q = select(func.count()).select_from(base.subquery())
    total = (await db.execute(count_q)).scalar_one()

    rows = (
        await db.execute(
            base.order_by(Video.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()

    items = [
        VideoListItem(
            id=v.id,
            youtube_video_id=v.youtube_video_id,
            video_title=v.video_title,
            channel_name=v.channel_name,
            thumbnail=v.thumbnail,
            duration=v.duration,
            upload_date=v.upload_date,
            speaker=speaker,
            word_count=word_count or 0,
            has_summary=has_summary,
            pieces_total=total_pieces,
            pieces_ready=ready,
            pieces_failed=failed,
            pieces_generating=generating,
        )
        for (
            v,
            word_count,
            speaker,
            total_pieces,
            ready,
            failed,
            generating,
            has_summary,
        ) in rows
    ]
    return PaginatedVideos(items=items, total=total, page=page, page_size=page_size)


@router.get("/{video_id}/thumbnail")
async def video_thumbnail(
    video_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Proxy the YouTube thumbnail.

    Posters are drawn as SVG and rasterised in the browser, and an SVG loaded
    into an <img> cannot fetch remote images. Serving the bytes from our own
    origin lets the frontend inline it as a data URI.
    """
    video = await db.get(Video, video_id)
    if video is None:
        raise HTTPException(status_code=404, detail="Video not found")

    # Highest quality first. The URL stored on the video row is usually a small,
    # cropped hqdefault (~480x360) — upscaling that to 1080px looks blurry — so
    # it is only the last resort.
    vid = video.youtube_video_id
    candidates: list[str] = []
    if vid:
        candidates += [
            f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg",  # 1280x720
            f"https://i.ytimg.com/vi/{vid}/sddefault.jpg",  # 640x480
            f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",  # 480x360
        ]
    if video.thumbnail:
        candidates.append(video.thumbnail)

    async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
        for url in candidates:
            try:
                resp = await client.get(url)
            except httpx.HTTPError:
                continue
            if resp.status_code < 400 and resp.content:
                return Response(
                    content=resp.content,
                    media_type=resp.headers.get("content-type", "image/jpeg"),
                    headers={"Cache-Control": "public, max-age=86400"},
                )

    raise HTTPException(status_code=404, detail="No thumbnail available")


@router.get("/{video_id}", response_model=VideoDetail)
async def get_video(
    video_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    video = (
        await db.execute(
            select(Video)
            .where(Video.id == video_id)
            .options(selectinload(Video.content_pieces))
        )
    ).scalar_one_or_none()
    if video is None:
        raise HTTPException(status_code=404, detail="Video not found")

    transcript = (
        await db.execute(select(Transcript).where(Transcript.video_id == video_id))
    ).scalar_one_or_none()
    summary = (
        await db.execute(select(Summary).where(Summary.video_id == video_id))
    ).scalar_one_or_none()

    pieces = sorted(video.content_pieces, key=lambda p: p.content_type)
    return VideoDetail(
        id=video.id,
        youtube_video_id=video.youtube_video_id,
        video_title=video.video_title,
        channel_name=video.channel_name,
        video_url=video.video_url,
        thumbnail=video.thumbnail,
        duration=video.duration,
        upload_date=video.upload_date,
        status=video.status,
        speaker=summary.speaker if summary else None,
        summary=summary.summary if summary else None,
        word_count=transcript.word_count if transcript else 0,
        has_transcript=transcript is not None
        and bool((transcript.full_transcript or "").strip()),
        has_segments=bool(transcript and transcript.segments),
        content_pieces=[ContentPieceRead.model_validate(p) for p in pieces],
    )
