"""Content generation service.

Given a video's transcript + summary, produce one repurposed asset per format.
Provider-agnostic via an OpenAI-compatible client — ``CONTENT_PROVIDER`` is
"openai" or "ollama" (Ollama exposes the same API), exactly like the
dashboard's summarization service.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from tenacity import retry, stop_after_attempt, wait_exponential

from app.core.config import settings
from app.core.logging import get_logger
from app.services.formats import FormatSpec, get_format

log = get_logger(__name__)


class GenerationError(Exception):
    """Raised when content generation fails."""


def is_available() -> bool:
    """True if content generation can run with the current configuration."""
    if settings.CONTENT_PROVIDER == "ollama":
        return True
    return bool(settings.OPENAI_API_KEY)


# --- context ---------------------------------------------------------------
@dataclass
class ContentContext:
    """Everything a format prompt might need about one video."""

    title: str
    channel: str
    speaker: str
    summary: str
    key_points: list[str] = field(default_factory=list)
    quotes: list[str] = field(default_factory=list)
    topics: list[str] = field(default_factory=list)
    transcript: str = ""
    segments_text: str = ""
    duration: int | None = None


def _fmt_ts(seconds: float) -> str:
    seconds = int(seconds or 0)
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def _segments_text(segments: list[dict[str, Any]] | None, limit: int) -> str:
    """Render segments as compact 'M:SS  text' lines for chapter generation."""
    if not segments:
        return ""
    lines: list[str] = []
    total = 0
    for seg in segments:
        if not isinstance(seg, dict):
            continue
        start = seg.get("start")
        text = str(seg.get("text") or "").strip()
        if start is None or not text:
            continue
        if len(text) > 140:
            text = text[:140].rstrip() + "…"
        line = f"{_fmt_ts(float(start))}  {text}"
        total += len(line) + 1
        if total > limit:
            break
        lines.append(line)
    return "\n".join(lines)


def build_context(video: Any, transcript: Any, summary: Any) -> ContentContext:
    """Assemble a :class:`ContentContext` from ORM objects (worker-side)."""
    full = (getattr(transcript, "full_transcript", "") or "") if transcript else ""
    segments = getattr(transcript, "segments", None) if transcript else None

    title = getattr(video, "video_title", "") or ""
    channel = getattr(video, "channel_name", "") or "elets"
    speaker = (getattr(summary, "speaker", None) if summary else None) or ""

    return ContentContext(
        title=title,
        channel=channel,
        speaker=speaker,
        summary=(getattr(summary, "summary", "") if summary else "") or "",
        key_points=list(getattr(summary, "key_points", None) or []) if summary else [],
        quotes=list(getattr(summary, "quotes", None) or []) if summary else [],
        topics=list(getattr(summary, "topics", None) or []) if summary else [],
        transcript=full[: settings.CONTENT_MAX_TRANSCRIPT_CHARS],
        segments_text=_segments_text(segments, settings.CONTENT_MAX_TRANSCRIPT_CHARS),
        duration=getattr(video, "duration", None),
    )


# --- prompting -------------------------------------------------------------
def _system_prompt() -> str:
    return (
        "You are an expert content strategist and copywriter for elets, an Indian "
        "media brand covering education, governance, technology and public policy. "
        "You turn interview transcripts into polished, publication-ready content. "
        f"Write in {settings.CONTENT_LANGUAGE}, even if the transcript is in another "
        "language. Respond with STRICT JSON matching the requested schema and "
        "nothing else. Never fabricate quotes, names, numbers, or facts that are "
        "not supported by the transcript."
    )


def _bullets(items: list[str], limit: int = 12) -> str:
    return "\n".join(f"- {str(i).strip()}" for i in items[:limit] if str(i).strip())


def _user_prompt(spec: FormatSpec, ctx: ContentContext) -> str:
    header = [f"SOURCE VIDEO\nTitle: {ctx.title}", f"Channel: {ctx.channel}"]
    if ctx.speaker:
        header.append(f"Main speaker/guest: {ctx.speaker}")
    if ctx.duration:
        header.append(f"Duration: {_fmt_ts(ctx.duration)}")

    context_blocks = ["\n".join(header)]
    if ctx.summary:
        context_blocks.append(f"EDITORIAL SUMMARY\n{ctx.summary}")
    if ctx.key_points:
        context_blocks.append(f"KEY POINTS\n{_bullets(ctx.key_points)}")
    if ctx.quotes and spec.key != "quote_cards":
        # Give other formats the pre-extracted quotes for flavour; quote_cards
        # must pull verbatim from the transcript itself, so withhold them there.
        context_blocks.append(f"NOTABLE QUOTES\n{_bullets(ctx.quotes, 6)}")

    task = (
        f"TASK\n{spec.instruction}\n\n"
        "Return STRICT JSON with exactly these top-level keys: "
        f"{json.dumps(list(spec.schema.keys()))}.\n"
        f"Schema guidance: {json.dumps(spec.schema, ensure_ascii=False)}"
    )

    if spec.needs_segments and ctx.segments_text:
        source = f"TIMESTAMPED TRANSCRIPT SEGMENTS\n{ctx.segments_text}"
    else:
        source = f"TRANSCRIPT (may be truncated)\n{ctx.transcript}"

    return "\n\n".join(context_blocks + [task, source])


# --- LLM client ------------------------------------------------------------
def _make_client():
    """OpenAI-compatible client for the configured provider (mirrors dashboard)."""
    from openai import OpenAI

    if settings.CONTENT_PROVIDER == "ollama":
        return OpenAI(base_url=settings.OLLAMA_BASE_URL, api_key="ollama")
    if not settings.OPENAI_API_KEY:
        raise GenerationError("OPENAI_API_KEY is not configured.")
    return OpenAI(api_key=settings.OPENAI_API_KEY)


def _loads(content: str) -> dict[str, Any]:
    """Parse model output as JSON, tolerating stray prose around the object."""
    content = (content or "").strip()
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", content, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=2, max=20))
def _call_llm(spec: FormatSpec, ctx: ContentContext) -> dict[str, Any]:
    client = _make_client()
    max_tokens = spec.max_output_tokens or settings.CONTENT_MAX_OUTPUT_TOKENS
    kwargs: dict[str, Any] = {
        "model": settings.active_model(),
        "temperature": settings.CONTENT_TEMPERATURE,
        "response_format": {"type": "json_object"},
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": _system_prompt()},
            {"role": "user", "content": _user_prompt(spec, ctx)},
        ],
    }
    if settings.CONTENT_PROVIDER == "ollama":
        # Keep the model warm across the 7 per-video calls; size the context to
        # the capped transcript + output.
        kwargs["extra_body"] = {
            "options": {"num_ctx": settings.OLLAMA_NUM_CTX},
            "keep_alive": settings.OLLAMA_KEEP_ALIVE,
        }
    resp = client.chat.completions.create(**kwargs)
    return _loads(resp.choices[0].message.content or "{}")


def generate_piece(format_key: str, ctx: ContentContext) -> dict[str, Any]:
    """Generate a single content piece. Returns a dict ready to persist:
    ``{title, body, data, model}``.
    """
    spec = get_format(format_key)
    if not ctx.transcript.strip() and not ctx.segments_text.strip():
        raise GenerationError("Cannot generate content from an empty transcript.")

    try:
        data = _call_llm(spec, ctx)
    except GenerationError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise GenerationError(f"{format_key} generation failed: {exc}") from exc

    title, body = spec.render(data)
    if not body.strip():
        raise GenerationError(
            f"{format_key} produced empty output (model returned: {str(data)[:200]})"
        )
    return {
        "title": title,
        "body": body,
        "data": data,
        "model": settings.active_model(),
    }


# --- AI poster design assistant --------------------------------------------
# Turns a plain-language brief into Poster Studio settings using the text LLM
# (works with the local Ollama — no image credits needed).
_DESIGN_TEMPLATES = ["event", "spotlight", "caption", "sidebar", "photo", "typographic"]
_DESIGN_ASPECTS = ["1:1", "4:5", "1.91:1", "9:16"]
_ACCENT_MAP = {
    "red": "#E5342F",
    "elets red": "#E5342F",
    "blue": "#2563EB",
    "royal blue": "#2563EB",
    "navy": "#2563EB",
    "teal": "#0D9488",
    "green": "#0D9488",
    "amber": "#D97706",
    "orange": "#D97706",
    "yellow": "#D97706",
    "gold": "#D97706",
    "violet": "#7C3AED",
    "purple": "#7C3AED",
    "slate": "#334155",
    "grey": "#334155",
    "gray": "#334155",
}


def _design_accent(val: Any) -> str | None:
    if not val:
        return None
    v = str(val).strip()
    if re.match(r"^#?[0-9a-fA-F]{6}$", v):
        return "#" + v.lstrip("#")
    return _ACCENT_MAP.get(v.lower())


def _normalize_design(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raw = {}
    ev = raw.get("event") if isinstance(raw.get("event"), dict) else {}

    def top(key: str) -> str | None:
        val = raw.get(key)
        return str(val).strip() if val not in (None, "") else None

    def merged(key: str) -> str | None:
        val = raw.get(key)
        if val in (None, ""):
            val = ev.get(key)
        return str(val).strip() if val not in (None, "") else None

    template = top("template")
    if template not in _DESIGN_TEMPLATES:
        template = None
    aspect = top("aspect")
    if aspect not in _DESIGN_ASPECTS:
        aspect = None

    speakers: list[dict[str, str]] = []
    for sp in (raw.get("speakers") or ev.get("speakers") or [])[:3]:
        if isinstance(sp, dict):
            nm = str(sp.get("name") or "").strip()
            rl = str(sp.get("role") or sp.get("title") or "").strip()
            if nm or rl:
                speakers.append({"name": nm, "role": rl})

    return {
        "template": template,
        "aspect": aspect,
        "accent": _design_accent(raw.get("accent")),
        "headline": top("headline") or top("title"),
        "subtitle": merged("subtitle"),
        "kicker": top("kicker") or top("badge"),
        "footer": top("footer"),
        "cta": merged("cta"),
        "date": merged("date"),
        "time": merged("time"),
        "venue": merged("venue"),
        "website": merged("website"),
        "speakers": speakers or None,
    }


def _design_system() -> str:
    return (
        "You are a senior graphic designer configuring a social-media poster tool "
        "for elets, an Indian media brand (education, governance, technology, public "
        "policy). Given a plain-language brief, output STRICT JSON poster settings.\n"
        "TEMPLATE RULES (important):\n"
        "- If the brief describes an EVENT/summit/session, mentions SPEAKERS, or asks "
        "to 'list who is speaking', you MUST set template='event' and make the "
        "headline the EVENT NAME (from the brief, or the SOURCE CONTEXT video title) "
        "— NOT a quote.\n"
        "- Use 'spotlight' or 'caption' only for a single pull-quote poster.\n"
        "Pick a tasteful accent hex (elets brand is red #E5342F). Extract subtitle, "
        "date, time, venue, call-to-action, and speaker names/roles ONLY if present in "
        "the brief — never invent people, dates, or facts; leave unknown fields empty. "
        "Respond with JSON only."
    )


def _design_user_prompt(brief: str, context: str | None) -> str:
    schema = {
        "template": "one of: event | spotlight | caption | sidebar | photo | typographic",
        "aspect": "one of: 1:1 | 4:5 | 1.91:1 | 9:16 (use 1.91:1 for a LinkedIn banner)",
        "accent": "a hex colour like #E5342F (elets brand red by default)",
        "headline": "the big title text",
        "subtitle": "supporting line under the title",
        "kicker": "a small top badge label, e.g. the event/series name",
        "footer": "brand tag or hashtag",
        "date": "event date if any",
        "time": "event time if any",
        "venue": "event venue if any",
        "cta": "button text, e.g. 'Watch now'",
        "website": "a website/handle if mentioned",
        "speakers": [{"name": "speaker name", "role": "their role/title"}],
    }
    parts = [f"BRIEF\n{brief.strip()}"]
    if context:
        parts.append(f"SOURCE CONTEXT (optional, use only if relevant)\n{context.strip()[:1200]}")
    parts.append(
        "Return STRICT JSON with these keys (omit or empty-string what the brief "
        f"doesn't specify):\n{json.dumps(schema, ensure_ascii=False)}"
    )
    return "\n\n".join(parts)


@retry(stop=stop_after_attempt(2), wait=wait_exponential(min=1, max=8))
def _call_design(brief: str, context: str | None) -> dict[str, Any]:
    client = _make_client()
    kwargs: dict[str, Any] = {
        "model": settings.active_model(),
        "temperature": 0.3,
        "response_format": {"type": "json_object"},
        "max_tokens": 800,
        "messages": [
            {"role": "system", "content": _design_system()},
            {"role": "user", "content": _design_user_prompt(brief, context)},
        ],
    }
    if settings.CONTENT_PROVIDER == "ollama":
        kwargs["extra_body"] = {
            "options": {"num_ctx": settings.OLLAMA_NUM_CTX},
            "keep_alive": settings.OLLAMA_KEEP_ALIVE,
        }
    resp = client.chat.completions.create(**kwargs)
    return _loads(resp.choices[0].message.content or "{}")


def design_poster(brief: str, context: str | None = None) -> dict[str, Any]:
    """Turn a natural-language brief into normalized Poster Studio settings."""
    if not (brief or "").strip():
        raise GenerationError("Describe the poster you want.")
    try:
        raw = _call_design(brief, context)
    except Exception as exc:  # noqa: BLE001
        raise GenerationError(f"Poster design failed: {exc}") from exc
    return _normalize_design(raw)
