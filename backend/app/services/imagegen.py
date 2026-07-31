"""AI image generation.

Two providers:
* ``pollinations`` (default) — a FREE, keyless public service (FLUX/SD). No cost,
  no signup. Best-effort quality/uptime. Great for poster backgrounds.
* ``openai`` — paid OpenAI Images API (needs OPENAI_API_KEY). Higher quality.

Set ``IMAGE_PROVIDER`` in .env. The Poster Studio's "Generate with AI" box shows
whenever a provider is available (pollinations always is).
"""
from __future__ import annotations

import base64
import random
import urllib.parse
from typing import Literal

import httpx

from app.core.config import settings
from app.core.logging import get_logger

log = get_logger(__name__)

Orientation = Literal["square", "portrait", "landscape"]

# Pixel sizes per orientation (Pollinations accepts any; OpenAI is fixed).
_POLLI_SIZES: dict[str, tuple[int, int]] = {
    "square": (1024, 1024),
    "portrait": (1024, 1536),
    "landscape": (1536, 1024),
}
_OPENAI_SIZES: dict[str, dict[str, str]] = {
    "gpt-image-1": {
        "square": "1024x1024",
        "portrait": "1024x1536",
        "landscape": "1536x1024",
    },
    "dall-e-3": {
        "square": "1024x1024",
        "portrait": "1024x1792",
        "landscape": "1792x1024",
    },
}


class ImageGenError(Exception):
    """Raised when image generation fails."""


def is_configured() -> bool:
    if settings.IMAGE_PROVIDER == "pollinations":
        return True  # free, keyless — always available
    return bool(settings.OPENAI_API_KEY.strip())


def active_label() -> str:
    if settings.IMAGE_PROVIDER == "pollinations":
        return "pollinations · flux (free)"
    return settings.IMAGE_MODEL


# --- Pollinations (free, no key) -------------------------------------------
def _generate_pollinations(prompt: str, orientation: Orientation) -> str:
    w, h = _POLLI_SIZES.get(orientation, (1024, 1024))
    seed = random.randint(1, 9_999_999)  # vary output between runs
    query = urllib.parse.urlencode(
        {"width": w, "height": h, "seed": seed, "nologo": "true", "model": "flux"}
    )
    url = f"https://image.pollinations.ai/prompt/{urllib.parse.quote(prompt)}?{query}"

    try:
        with httpx.Client(timeout=150, follow_redirects=True) as client:
            resp = client.get(url)
    except httpx.HTTPError as exc:
        raise ImageGenError(f"Free image service unreachable: {exc}") from exc

    if resp.status_code >= 400 or not resp.content:
        raise ImageGenError(
            f"Free image service returned an error ({resp.status_code}). Try again."
        )
    ctype = resp.headers.get("content-type", "")
    if not ctype.startswith("image/"):
        raise ImageGenError("Free image service was busy — please try again.")

    b64 = base64.b64encode(resp.content).decode()
    log.info("imagegen_pollinations_ok", bytes=len(resp.content))
    return f"data:{ctype};base64,{b64}"


# --- OpenAI (paid) ---------------------------------------------------------
def _friendly_openai_error(exc: Exception) -> str:
    low = str(exc).lower()
    if any(k in low for k in ("billing", "quota", "insufficient")):
        return "Your OpenAI account has no image credits/billing set up."
    if any(k in low for k in ("content_policy", "safety", "rejected")):
        return "That prompt was rejected by the safety filter — rephrase it."
    if "verify" in low:
        return "This OpenAI account isn't verified for gpt-image-1. Use IMAGE_MODEL=dall-e-3."
    return str(exc)[:300]


def _generate_openai(prompt: str, orientation: Orientation) -> str:
    from openai import OpenAI

    key = settings.OPENAI_API_KEY.strip()
    if not key:
        raise ImageGenError("No OPENAI_API_KEY configured for image generation.")

    model = settings.IMAGE_MODEL.strip() or "gpt-image-1"
    size = _OPENAI_SIZES.get(model, _OPENAI_SIZES["dall-e-3"]).get(orientation, "1024x1024")
    kwargs: dict = {"model": model, "prompt": prompt, "size": size, "n": 1}
    if not model.startswith("gpt-image"):
        kwargs["response_format"] = "b64_json"

    try:
        resp = OpenAI(api_key=key).images.generate(**kwargs)
        b64 = resp.data[0].b64_json
    except Exception as exc:  # noqa: BLE001
        raise ImageGenError(_friendly_openai_error(exc)) from exc
    if not b64:
        raise ImageGenError("The image service returned no image.")
    return f"data:image/png;base64,{b64}"


# --- dispatch --------------------------------------------------------------
def generate(prompt: str, orientation: Orientation = "portrait") -> str:
    """Generate an image; returns a ``data:image/...;base64,...`` URL."""
    prompt = (prompt or "").strip()
    if not prompt:
        raise ImageGenError("Enter a prompt describing the image.")

    log.info("imagegen_start", provider=settings.IMAGE_PROVIDER, orientation=orientation)
    if settings.IMAGE_PROVIDER == "pollinations":
        return _generate_pollinations(prompt, orientation)
    return _generate_openai(prompt, orientation)
