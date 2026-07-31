"""Startup bootstrap.

The ``users`` table is shared with the dashboard, which already seeds the admin.
This best-effort helper only creates one if it's genuinely missing (e.g. a fresh
database), and never blocks startup on failure.
"""
from __future__ import annotations

from sqlalchemy import select

from app.core.config import settings
from app.core.database import AsyncSessionFactory
from app.core.logging import get_logger
from app.core.security import hash_password
from app.models import User

log = get_logger(__name__)


async def ensure_first_admin() -> None:
    try:
        async with AsyncSessionFactory() as db:
            existing = (
                await db.execute(
                    select(User).where(User.email == settings.FIRST_ADMIN_EMAIL)
                )
            ).scalar_one_or_none()
            if existing:
                return
            db.add(
                User(
                    email=settings.FIRST_ADMIN_EMAIL,
                    hashed_password=hash_password(settings.FIRST_ADMIN_PASSWORD),
                    full_name="Administrator",
                    role="admin",
                    is_active=True,
                )
            )
            await db.commit()
            log.info("created_first_admin", email=settings.FIRST_ADMIN_EMAIL)
    except Exception as exc:  # noqa: BLE001 — never block startup on auth seeding
        log.warning("ensure_first_admin_skipped", error=str(exc)[:200])
