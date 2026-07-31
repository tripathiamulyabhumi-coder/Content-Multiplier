"""The content-format registry — the catalogue of things one video multiplies
into. Each :class:`FormatSpec` declares:

* how it appears in the UI (``label``, ``description``, ``icon``),
* the ``instruction`` handed to the LLM,
* the ``schema`` of JSON keys the LLM must return,
* a ``render`` function turning that JSON into copy-ready ``(title, body)`` text.

``generation.py`` composes the prompt and calls the model; this module owns the
per-format *what* and the *rendering*, so adding a new format is a one-stop edit.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Optional


# --- small, defensive coercion helpers -------------------------------------
def _s(value: Any) -> str:
    """Coerce to a clean string (LLMs occasionally return non-strings)."""
    if value is None:
        return ""
    return str(value).strip()


def _list(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


# --- render functions (structured JSON -> human-readable body) -------------
def _render_blog(d: dict[str, Any]) -> tuple[Optional[str], str]:
    title = _s(d.get("title")) or None
    body = _s(d.get("body_markdown") or d.get("body"))
    return title, body


def _render_linkedin(d: dict[str, Any]) -> tuple[Optional[str], str]:
    parts: list[str] = []
    for i, post in enumerate(_list(d.get("posts")), 1):
        if isinstance(post, dict):
            text = _s(post.get("text") or post.get("body") or post.get("hook"))
        else:
            text = _s(post)
        if text:
            parts.append(f"Post {i}\n{text}")
    return None, "\n\n———\n\n".join(parts)


def _render_thread(d: dict[str, Any]) -> tuple[Optional[str], str]:
    tweets = [_s(t) for t in _list(d.get("tweets")) if _s(t)]
    return None, "\n\n".join(tweets)


def _render_instagram(d: dict[str, Any]) -> tuple[Optional[str], str]:
    caption = _s(d.get("caption"))
    tags = [_s(t) for t in _list(d.get("hashtags")) if _s(t)]
    tags = [t if t.startswith("#") else f"#{t}" for t in tags]
    body = caption + (("\n\n" + " ".join(tags)) if tags else "")
    return None, body.strip()


def _render_quote_cards(d: dict[str, Any]) -> tuple[Optional[str], str]:
    lines: list[str] = []
    for card in _list(d.get("cards")):
        if not isinstance(card, dict):
            continue
        quote = _s(card.get("quote"))
        if not quote:
            continue
        author = _s(card.get("author"))
        context = _s(card.get("context"))
        attribution = " — ".join(x for x in [author, context] if x)
        lines.append(f"“{quote}”" + (f"\n{attribution}" if attribution else ""))
    return None, "\n\n———\n\n".join(lines)


def _render_newsletter(d: dict[str, Any]) -> tuple[Optional[str], str]:
    subject = _s(d.get("subject")) or None
    blurb = _s(d.get("blurb"))
    cta = _s(d.get("cta"))
    body = blurb + (("\n\n" + cta) if cta else "")
    return subject, body.strip()


def _render_chapters(d: dict[str, Any]) -> tuple[Optional[str], str]:
    lines: list[str] = []
    for ch in _list(d.get("chapters")):
        if not isinstance(ch, dict):
            continue
        ts = _s(ch.get("timestamp"))
        title = _s(ch.get("title"))
        if ts and title:
            lines.append(f"{ts} {title}")
    return None, "\n".join(lines)


# --- the spec --------------------------------------------------------------
@dataclass(frozen=True)
class FormatSpec:
    key: str
    label: str
    description: str
    icon: str  # lucide-react icon name (frontend)
    instruction: str
    schema: dict[str, Any]
    render: Callable[[dict[str, Any]], tuple[Optional[str], str]]
    # Chapters need the timestamped segments instead of the flat transcript.
    needs_segments: bool = False
    # Larger ceilings for long-form output.
    max_output_tokens: Optional[int] = None
    tags: list[str] = field(default_factory=list)


FORMATS: dict[str, FormatSpec] = {
    "blog_article": FormatSpec(
        key="blog_article",
        label="Blog Article",
        description="A polished 700–1100 word article, ready to publish.",
        icon="FileText",
        instruction=(
            "Write a polished, publication-ready blog article of 700–1100 words "
            "based on the interview. Open with an engaging title and a strong "
            "introduction, develop 3–5 sections each with a descriptive H2 "
            "(##) subheading, and close with a clear takeaway. Stay faithful to "
            "the transcript; do not invent facts, figures, or quotes."
        ),
        schema={
            "title": "string — a catchy, specific article title",
            "body_markdown": (
                "string — the full article in Markdown, using ## for subheadings"
            ),
        },
        render=_render_blog,
        max_output_tokens=3000,
    ),
    "linkedin_posts": FormatSpec(
        key="linkedin_posts",
        label="LinkedIn Posts",
        description="Three ready-to-post LinkedIn variations.",
        icon="Linkedin",
        instruction=(
            "Write THREE distinct LinkedIn posts (each 120–200 words) promoting "
            "the key ideas from this interview. Each post needs a scroll-stopping "
            "first line, one or two concrete insights, a reflective question or "
            "call-to-action, and 3–5 relevant hashtags. Vary the angle across "
            "the three posts."
        ),
        schema={
            "posts": [
                {
                    "hook": "string — the attention-grabbing first line",
                    "text": "string — the full post text including hashtags",
                }
            ]
        },
        render=_render_linkedin,
    ),
    "twitter_thread": FormatSpec(
        key="twitter_thread",
        label="X / Twitter Thread",
        description="A 6–9 tweet thread with a strong hook.",
        icon="Twitter",
        instruction=(
            "Write an X/Twitter thread of 6–9 tweets sharing the most compelling "
            "insights. Tweet 1 must be a strong standalone hook. Keep every tweet "
            "at or under 270 characters and prefix each with its number (1/, 2/, "
            "…). End with a takeaway. Use at most 1–2 hashtags, only in the last "
            "tweet."
        ),
        schema={
            "tweets": [
                "string — one tweet, already prefixed with its number like '1/'"
            ]
        },
        render=_render_thread,
    ),
    "instagram_caption": FormatSpec(
        key="instagram_caption",
        label="Instagram Caption",
        description="A punchy caption for a clip or quote graphic.",
        icon="Instagram",
        instruction=(
            "Write an Instagram caption (80–150 words) for a short clip or quote "
            "graphic from this interview. Hook in the first line, use short lines "
            "with line breaks, keep it warm and human, and finish with 5–10 "
            "relevant hashtags."
        ),
        schema={
            "caption": "string — the caption text (no hashtags here)",
            "hashtags": ["string — a relevant hashtag, with or without the #"],
        },
        render=_render_instagram,
    ),
    "quote_cards": FormatSpec(
        key="quote_cards",
        label="Quote Cards",
        description="4–6 verbatim pull-quotes for shareable graphics.",
        icon="Quote",
        instruction=(
            "Select the most powerful quotes from the transcript for shareable "
            "quote cards. You MUST return at least 4 and at most 6 cards. Use ONLY "
            "the exact words that appear in the transcript — never paraphrase, "
            "shorten mid-sentence, or invent. For each quote provide the speaker "
            "attribution and a short context label."
        ),
        schema={
            "cards": [
                {
                    "quote": "string — the verbatim quote from the transcript",
                    "author": "string — the speaker's name",
                    "context": "string — a 3–6 word topic label",
                }
            ]
        },
        render=_render_quote_cards,
    ),
    "newsletter_blurb": FormatSpec(
        key="newsletter_blurb",
        label="Newsletter Blurb",
        description="A subject line, blurb, and CTA for your newsletter.",
        icon="Mail",
        instruction=(
            "Write a newsletter section promoting this interview: a compelling "
            "subject line, a 90–140 word blurb that teases the best insights, and "
            "a short call-to-action line pointing readers to the full video."
        ),
        schema={
            "subject": "string — the email subject line",
            "blurb": "string — the 90–140 word promotional blurb",
            "cta": "string — a short call-to-action line",
        },
        render=_render_newsletter,
    ),
    "youtube_chapters": FormatSpec(
        key="youtube_chapters",
        label="YouTube Chapters",
        description="Timestamped chapters generated from the transcript.",
        icon="ListVideo",
        instruction=(
            "Create YouTube chapter markers from the timestamped transcript "
            "segments below. Produce 5–10 chapters. The FIRST chapter MUST start "
            "at 0:00. Each chapter needs a timestamp in M:SS or H:MM:SS form taken "
            "from a segment's start time, and a concise 2–6 word title. "
            "Timestamps must strictly increase and never exceed the video length."
        ),
        schema={
            "chapters": [
                {
                    "timestamp": "string — M:SS or H:MM:SS, from a segment start",
                    "title": "string — a concise 2–6 word chapter title",
                }
            ]
        },
        render=_render_chapters,
        needs_segments=True,
    ),
}

# Stable display order for the UI and "generate all".
FORMAT_ORDER: list[str] = list(FORMATS.keys())


def get_format(key: str) -> FormatSpec:
    try:
        return FORMATS[key]
    except KeyError as exc:  # noqa: TRY003
        raise KeyError(f"Unknown content format: {key!r}") from exc
