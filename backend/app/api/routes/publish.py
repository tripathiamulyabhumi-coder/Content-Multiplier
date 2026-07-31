"""Social publishing routes (Zernio).

The frontend never sees the Zernio API key — it calls these endpoints and the
server talks to Zernio.
"""
from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import ContentPiece, User
from app.schemas.publish import (
    PublishRequest,
    PublishResponse,
    PublishStatus,
    SocialAccount,
)
from app.services import zernio

router = APIRouter(prefix="/publish", tags=["publish"])


def _profile_id(account: dict) -> str | None:
    """Zernio returns ``profileId`` either as an id string or as an embedded
    object like ``{"_id": "...", "name": "Default"}`` — normalise to the id.
    """
    raw = account.get("profileId")
    if isinstance(raw, dict):
        raw = raw.get("_id") or raw.get("id")
    return str(raw) if raw else None


@router.get("/status", response_model=PublishStatus)
async def publish_status(_: User = Depends(get_current_user)):
    """Lets the UI show or hide the Publish button."""
    return PublishStatus(configured=zernio.is_configured())


@router.get("/accounts", response_model=list[SocialAccount])
async def list_accounts(_: User = Depends(get_current_user)):
    """Social accounts connected to your Zernio workspace."""
    try:
        raw = await zernio.list_accounts()
    except zernio.ZernioError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return [
        SocialAccount(
            id=str(a.get("_id") or a.get("id") or ""),
            platform=str(a.get("platform") or "unknown"),
            profile_id=_profile_id(a),
            username=a.get("username"),
            display_name=a.get("displayName"),
            is_active=bool(a.get("isActive", True)),
        )
        for a in raw
        if (a.get("_id") or a.get("id"))
    ]


MAX_IMAGE_BYTES = 8 * 1024 * 1024  # Instagram's limit


@router.post("/media")
async def upload_media(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
):
    """Upload an image to Zernio and get back a public URL for `media_urls`."""
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Image must be under 8 MB.")

    try:
        url = await zernio.upload_media(
            data=data,
            filename=file.filename or "image.png",
            content_type=file.content_type or "image/png",
        )
    except zernio.ZernioError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"url": url}


@router.post("/pieces/{piece_id}", response_model=PublishResponse)
async def publish_piece(
    piece_id: int,
    payload: PublishRequest,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    piece = await db.get(ContentPiece, piece_id)
    if piece is None:
        raise HTTPException(status_code=404, detail="Content piece not found")

    content = (payload.content or piece.body or "").strip()
    if not content:
        raise HTTPException(status_code=400, detail="Nothing to publish.")
    if not payload.account_ids:
        raise HTTPException(status_code=400, detail="Pick at least one account.")

    try:
        accounts = await zernio.list_accounts()
    except zernio.ZernioError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    by_id = {str(a.get("_id") or a.get("id")): a for a in accounts}
    selected = [by_id[i] for i in payload.account_ids if i in by_id]
    if not selected:
        raise HTTPException(
            status_code=400, detail="Those accounts are not connected in Zernio."
        )

    platforms = [
        {"platform": str(a.get("platform")), "accountId": str(a.get("_id") or a.get("id"))}
        for a in selected
    ]
    profile_id = next((pid for a in selected if (pid := _profile_id(a))), None)

    # Instagram rejects text-only posts — fail fast with a clear message.
    if any(p["platform"].lower() == "instagram" for p in platforms) and not payload.media_urls:
        raise HTTPException(
            status_code=400,
            detail="Instagram requires an image. Attach the poster (or an image) and try again.",
        )

    try:
        created = await zernio.create_post(
            content=content,
            platforms=platforms,
            profile_id=profile_id,
            media_urls=payload.media_urls or None,
            scheduled_for=payload.scheduled_for,
            timezone=payload.timezone,
        )
    except zernio.ZernioError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    names = [str(a.get("platform")) for a in selected]

    if payload.scheduled_for:
        return PublishResponse(ok=True, scheduled=True, platforms=names)

    # Zernio accepts the request, then pushes to the network in the background.
    # Poll briefly so we report what ACTUALLY happened instead of a false
    # "published" for a post the network rejected.
    post_id = ""
    if isinstance(created, dict):
        post = created.get("post") if isinstance(created.get("post"), dict) else created
        post_id = str(post.get("_id") or post.get("id") or "")

    status, error = "", None
    if post_id:
        for _ in range(4):
            await asyncio.sleep(2)
            try:
                latest = await zernio.get_post(post_id)
            except zernio.ZernioError:
                break
            if isinstance(latest.get("post"), dict):
                latest = latest["post"]
            status = str(latest.get("status") or "")
            for p in latest.get("platforms") or []:
                error = p.get("error") or p.get("errorMessage") or error
            if status in {"published", "failed"}:
                break

    if status == "failed":
        return PublishResponse(
            ok=False,
            scheduled=False,
            platforms=names,
            detail=error or "The network rejected this post.",
        )

    return PublishResponse(ok=True, scheduled=False, platforms=names, detail=status or None)
