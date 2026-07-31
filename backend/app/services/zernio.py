"""Zernio client — one API that publishes to LinkedIn, X, Instagram, etc.

Docs: https://docs.zernio.com  ·  Base URL: https://zernio.com/api/v1
Auth: ``Authorization: Bearer sk_...``

The API key lives only on the server; the browser never sees it — the frontend
calls our own endpoints, which proxy to Zernio.
"""
from __future__ import annotations

from typing import Any, Optional

import httpx

from app.core.config import settings
from app.core.logging import get_logger

log = get_logger(__name__)


class ZernioError(Exception):
    """Raised when a Zernio API call fails."""


def is_configured() -> bool:
    """True when a Zernio API key is set (publishing is enabled)."""
    return bool(settings.ZERNIO_API_KEY.strip())


def _headers() -> dict[str, str]:
    key = settings.ZERNIO_API_KEY.strip()
    if not key:
        raise ZernioError(
            "No Zernio API key configured. Add ZERNIO_API_KEY to your .env file."
        )
    return {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }


def _error_detail(resp: httpx.Response) -> str:
    try:
        data = resp.json()
    except ValueError:
        return (resp.text or "").strip()[:300]
    if isinstance(data, dict):
        for key in ("error", "message", "detail"):
            value = data.get(key)
            if isinstance(value, str) and value:
                return value
    return str(data)[:300]


async def _request(method: str, path: str, **kwargs: Any) -> Any:
    url = f"{settings.ZERNIO_BASE_URL.rstrip('/')}{path}"
    async with httpx.AsyncClient(timeout=settings.ZERNIO_TIMEOUT_SECONDS) as client:
        try:
            resp = await client.request(method, url, headers=_headers(), **kwargs)
        except httpx.HTTPError as exc:  # network/DNS/timeout
            raise ZernioError(f"Could not reach Zernio: {exc}") from exc

    if resp.status_code == 401:
        raise ZernioError("Zernio rejected the API key (401). Check ZERNIO_API_KEY.")
    if resp.status_code >= 400:
        raise ZernioError(f"Zernio error {resp.status_code}: {_error_detail(resp)}")

    try:
        return resp.json()
    except ValueError:
        return {}


async def list_accounts() -> list[dict[str, Any]]:
    """Every social account connected to the Zernio workspace.

    Each item carries ``_id`` (use as accountId), ``platform``, ``profileId``,
    ``username``/``displayName`` and ``isActive``.
    """
    data = await _request("GET", "/accounts")
    accounts = data.get("accounts") if isinstance(data, dict) else data
    return list(accounts or [])


async def get_post(post_id: str) -> dict[str, Any]:
    """Fetch one post so we can read its real status (published/failed)."""
    return await _request("GET", f"/posts/{post_id}")


async def upload_media(*, data: bytes, filename: str, content_type: str) -> str:
    """Upload an image and return its public URL (usable in ``mediaItems``).

    Two steps, per Zernio's docs: ask for a presigned URL, then PUT the bytes
    straight to it. The PUT is pre-authorized, so it carries no API key.
    """
    presign = await _request(
        "POST",
        "/media/presign",
        json={"filename": filename, "contentType": content_type},
    )
    upload_url = presign.get("uploadUrl") if isinstance(presign, dict) else None
    public_url = presign.get("publicUrl") if isinstance(presign, dict) else None
    if not upload_url or not public_url:
        raise ZernioError("Zernio did not return an upload URL.")

    async with httpx.AsyncClient(timeout=settings.ZERNIO_TIMEOUT_SECONDS) as client:
        try:
            resp = await client.put(
                upload_url, content=data, headers={"Content-Type": content_type}
            )
        except httpx.HTTPError as exc:
            raise ZernioError(f"Media upload failed: {exc}") from exc

    if resp.status_code >= 400:
        raise ZernioError(f"Media upload failed ({resp.status_code}).")

    log.info("zernio_media_uploaded", filename=filename)
    return str(public_url)


async def create_post(
    *,
    content: str,
    platforms: list[dict[str, str]],
    profile_id: Optional[str] = None,
    media_urls: Optional[list[str]] = None,
    scheduled_for: Optional[str] = None,
    timezone: Optional[str] = None,
) -> dict[str, Any]:
    """Publish now, or schedule when ``scheduled_for`` (ISO 8601) is given.

    ``platforms`` is a list of ``{"platform": "linkedin", "accountId": "..."}``.
    """
    if not content.strip():
        raise ZernioError("Cannot publish empty content.")
    if not platforms:
        raise ZernioError("Pick at least one account to publish to.")

    payload: dict[str, Any] = {"content": content, "platforms": platforms}
    if profile_id:
        payload["profileId"] = profile_id
    if media_urls:
        payload["mediaItems"] = [{"type": "image", "url": u} for u in media_urls]
    if scheduled_for:
        payload["scheduledFor"] = scheduled_for
        payload["timezone"] = timezone or "UTC"
    else:
        payload["publishNow"] = True

    log.info(
        "zernio_create_post",
        platforms=[p.get("platform") for p in platforms],
        scheduled=bool(scheduled_for),
    )
    return await _request("POST", "/posts", json=payload)
