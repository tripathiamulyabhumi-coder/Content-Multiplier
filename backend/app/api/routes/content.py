"""Content routes: catalogue, generation, editing, and export."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from slugify import slugify
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import ContentPiece, Transcript, User, Video
from app.models.content import ContentStatus
from app.schemas.content import (
    AiImageRequest,
    AiImageResponse,
    AiImageStatus,
    ContentPieceRead,
    ContentPieceUpdate,
    FormatInfo,
    GenerateRequest,
    GenerateResponse,
    PosterDesignRequest,
    PosterDesignResult,
)
from app.services import generation, imagegen
from app.services.formats import FORMAT_ORDER, FORMATS

router = APIRouter(prefix="/content", tags=["content"])


@router.get("/formats", response_model=list[FormatInfo])
async def list_formats(_: User = Depends(get_current_user)):
    """The catalogue of content formats (drives the UI)."""
    return [
        FormatInfo(
            key=f.key,
            label=f.label,
            description=f.description,
            icon=f.icon,
            needs_segments=f.needs_segments,
        )
        for f in (FORMATS[k] for k in FORMAT_ORDER)
    ]


@router.get("/ai-image/status", response_model=AiImageStatus)
async def ai_image_status(_: User = Depends(get_current_user)):
    """Lets the UI show/hide the 'Generate with AI' box."""
    configured = imagegen.is_configured()
    return AiImageStatus(
        configured=configured,
        model=(imagegen.active_label() if configured else None),
    )


@router.post("/ai-image", response_model=AiImageResponse)
async def ai_image(
    payload: AiImageRequest,
    _: User = Depends(get_current_user),
):
    if not imagegen.is_configured():
        raise HTTPException(
            status_code=400,
            detail="AI image generation isn't enabled. Add an OPENAI_API_KEY.",
        )
    orientation = payload.orientation if payload.orientation in {
        "square",
        "portrait",
        "landscape",
    } else "portrait"
    try:
        # Run the blocking SDK call in a worker thread so we don't block the loop.
        import anyio

        image = await anyio.to_thread.run_sync(
            lambda: imagegen.generate(payload.prompt, orientation)  # type: ignore[arg-type]
        )
    except imagegen.ImageGenError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return AiImageResponse(image=image)


@router.post("/poster-design", response_model=PosterDesignResult)
async def poster_design(
    payload: PosterDesignRequest,
    _: User = Depends(get_current_user),
):
    """Turn a plain-language brief into Poster Studio settings (uses the LLM)."""
    if not generation.is_available():
        raise HTTPException(
            status_code=400, detail="The design assistant isn't available."
        )
    try:
        import anyio

        data = await anyio.to_thread.run_sync(
            lambda: generation.design_poster(payload.brief, payload.context)
        )
    except generation.GenerationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return PosterDesignResult(**data)


@router.get("/videos/{video_id}", response_model=list[ContentPieceRead])
async def list_pieces(
    video_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    rows = (
        await db.execute(
            select(ContentPiece).where(ContentPiece.video_id == video_id)
        )
    ).scalars().all()
    return sorted(rows, key=lambda p: FORMAT_ORDER.index(p.content_type)
                  if p.content_type in FORMAT_ORDER else 99)


@router.post("/videos/{video_id}/generate", response_model=GenerateResponse)
async def generate(
    video_id: int,
    payload: GenerateRequest,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    video = await db.get(Video, video_id)
    if video is None:
        raise HTTPException(status_code=404, detail="Video not found")

    transcript = (
        await db.execute(select(Transcript).where(Transcript.video_id == video_id))
    ).scalar_one_or_none()
    if transcript is None or not (transcript.full_transcript or "").strip():
        raise HTTPException(
            status_code=400, detail="This video has no transcript to work from."
        )

    # Resolve + validate the requested formats.
    requested = payload.content_types or list(FORMAT_ORDER)
    unknown = [t for t in requested if t not in FORMATS]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown formats: {unknown}")

    existing = {
        p.content_type: p
        for p in (
            await db.execute(
                select(ContentPiece).where(ContentPiece.video_id == video_id)
            )
        ).scalars()
    }

    queued: list[str] = []
    for ctype in requested:
        piece = existing.get(ctype)
        if piece and piece.status == ContentStatus.READY.value and not payload.regenerate:
            continue  # already done; skip unless regenerate
        if piece is None:
            piece = ContentPiece(video_id=video_id, content_type=ctype)
            db.add(piece)
        piece.status = ContentStatus.PENDING.value
        piece.error_message = None
        queued.append(ctype)

    await db.commit()

    task_id = None
    if queued:
        # Lazy import so the API process routes .delay() to our Redis broker.
        from app.workers.tasks import generate_content_task

        result = generate_content_task.delay(video_id, queued)
        task_id = getattr(result, "id", None)

    return GenerateResponse(video_id=video_id, queued=queued, task_id=task_id)


@router.patch("/pieces/{piece_id}", response_model=ContentPieceRead)
async def update_piece(
    piece_id: int,
    payload: ContentPieceUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    piece = await db.get(ContentPiece, piece_id)
    if piece is None:
        raise HTTPException(status_code=404, detail="Content piece not found")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        setattr(piece, key, value)
    if data:
        piece.edited = True
    await db.commit()
    await db.refresh(piece)
    return piece


@router.post("/pieces/{piece_id}/regenerate", response_model=ContentPieceRead)
async def regenerate_piece(
    piece_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    piece = await db.get(ContentPiece, piece_id)
    if piece is None:
        raise HTTPException(status_code=404, detail="Content piece not found")
    piece.status = ContentStatus.PENDING.value
    piece.error_message = None
    await db.commit()

    from app.workers.tasks import generate_content_task

    generate_content_task.delay(piece.video_id, [piece.content_type])
    await db.refresh(piece)
    return piece


@router.get("/pieces/{piece_id}/export")
async def export_piece(
    piece_id: int,
    fmt: str = Query("md", pattern="^(md|txt)$"),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    piece = await db.get(ContentPiece, piece_id)
    if piece is None:
        raise HTTPException(status_code=404, detail="Content piece not found")

    video = await db.get(Video, piece.video_id)
    title_slug = slugify((video.video_title if video else "content")[:60]) or "content"
    filename = f"{title_slug}-{piece.content_type}.{fmt}"

    text = piece.body or ""
    if fmt == "md" and piece.title:
        text = f"# {piece.title}\n\n{text}"

    media = "text/markdown" if fmt == "md" else "text/plain"
    return Response(
        content=text,
        media_type=f"{media}; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
