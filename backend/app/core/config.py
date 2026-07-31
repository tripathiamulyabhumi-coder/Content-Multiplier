"""Application configuration loaded from environment variables.

Mirrors the youtube-dashboard settings pattern (pydantic-settings singleton)
so both apps read the *same* PostgreSQL database with identical conventions.
Import the singleton ``settings`` everywhere instead of reading ``os.environ``.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ContentProvider = Literal["openai", "ollama"]

# Resolve .env locations absolutely so settings load no matter the working
# directory. config.py lives at backend/app/core/.
_BACKEND_DIR = Path(__file__).resolve().parents[2]
_ROOT_DIR = _BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Later files win; check backend/.env first, then the repo-root .env.
        env_file=(str(_BACKEND_DIR / ".env"), str(_ROOT_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # --- General -----------------------------------------------------------
    ENVIRONMENT: str = "development"
    PROJECT_NAME: str = "elets Content Multiplier"
    API_V1_PREFIX: str = "/api/v1"
    LOG_LEVEL: str = "INFO"
    # Frontend runs on 3100 to avoid clashing with the dashboard's 3000.
    BACKEND_CORS_ORIGINS: str = "http://localhost:3100,http://127.0.0.1:3100"

    # --- Security ----------------------------------------------------------
    # IMPORTANT: keep SECRET_KEY identical to the youtube-dashboard so a JWT
    # issued by either app validates on the other (shared users table).
    SECRET_KEY: str = "change-me-to-a-long-random-string"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    JWT_ALGORITHM: str = "HS256"
    FIRST_ADMIN_EMAIL: str = "admin@elets.in"
    FIRST_ADMIN_PASSWORD: str = "ChangeMe123!"

    # --- Database (SHARED with the youtube-dashboard) ----------------------
    # Same elets_transcripts DB. We only READ videos/transcripts/summaries and
    # WRITE our own content_pieces table.
    DATABASE_URL: str = (
        "postgresql+asyncpg://elets:elets_password@localhost:5432/elets_transcripts"
    )
    DATABASE_URL_SYNC: str = (
        "postgresql+psycopg2://elets:elets_password@localhost:5432/elets_transcripts"
    )

    # --- Redis / Celery ----------------------------------------------------
    # Use DB indices 3/4 so we never collide with the dashboard's queues (1/2).
    CELERY_BROKER_URL: str = "redis://localhost:6379/3"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/4"

    # --- Content generation (LLM) ------------------------------------------
    # "ollama" -> local LLM (no API key, fully offline) — the dashboard's
    # current provider. "openai" -> GPT via the OpenAI API (needs a key).
    CONTENT_PROVIDER: ContentProvider = "ollama"

    OPENAI_API_KEY: str = ""
    OPENAI_CONTENT_MODEL: str = "gpt-4.1"

    # --- AI image generation -----------------------------------------------
    # "pollinations" = FREE, no key (default). "openai" = paid, needs a key.
    IMAGE_PROVIDER: Literal["pollinations", "openai"] = "pollinations"
    # Only used when IMAGE_PROVIDER=openai: "gpt-image-1" (best) or "dall-e-3".
    IMAGE_MODEL: str = "gpt-image-1"

    OLLAMA_BASE_URL: str = "http://localhost:11434/v1"
    OLLAMA_MODEL: str = "llama3.2:3b"
    # Keep the model resident between formats so 7 back-to-back calls per video
    # don't each pay the reload cost. num_ctx just needs to fit the capped
    # transcript + generated output.
    OLLAMA_KEEP_ALIVE: str = "30m"
    OLLAMA_NUM_CTX: int = 8192

    # Creativity: content wants a little more range than a factual summary.
    CONTENT_TEMPERATURE: float = 0.5
    # How much transcript each format call reads (prefill) and generates.
    CONTENT_MAX_TRANSCRIPT_CHARS: int = 16000
    CONTENT_MAX_OUTPUT_TOKENS: int = 2048
    # Target output language for generated content, regardless of the source
    # transcript language (some elets transcripts are Hindi).
    CONTENT_LANGUAGE: str = "English"

    # --- Zernio (social publishing) ----------------------------------------
    # One API that posts to LinkedIn / X / Instagram / etc.
    # Get a key at zernio.com -> Settings -> API Keys (it starts with "sk_").
    # Leave empty to disable publishing.
    ZERNIO_API_KEY: str = ""
    ZERNIO_BASE_URL: str = "https://zernio.com/api/v1"
    ZERNIO_TIMEOUT_SECONDS: int = 30

    # --- Processing --------------------------------------------------------
    MAX_RETRIES: int = 3
    TASK_TIMEOUT_SECONDS: int = 1800

    @field_validator("BACKEND_CORS_ORIGINS")
    @classmethod
    def _strip_origins(cls, v: str) -> str:
        return v.strip()

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.BACKEND_CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.lower() == "production"

    def active_model(self) -> str:
        if self.CONTENT_PROVIDER == "ollama":
            return self.OLLAMA_MODEL
        return self.OPENAI_CONTENT_MODEL


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
