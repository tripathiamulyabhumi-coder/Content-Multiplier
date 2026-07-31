"""Celery application for content generation.

Its own broker/result DBs (Redis 3/4) and queue name keep it fully isolated
from the dashboard's pipeline queues (Redis 1/2).
"""
from __future__ import annotations

from celery import Celery

from app.core.config import settings
from app.core.logging import configure_logging

configure_logging()

celery = Celery(
    "elets_content_multiplier",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=["app.workers.tasks"],
)

celery.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=settings.TASK_TIMEOUT_SECONDS,
    task_soft_time_limit=settings.TASK_TIMEOUT_SECONDS - 60,
    worker_prefetch_multiplier=1,
    task_default_retry_delay=30,
    task_max_retries=settings.MAX_RETRIES,
)

# Make this the current/default app so `@shared_task(...).delay()` from the API
# process routes to THIS broker (Redis DB 3), not Celery's default amqp://.
celery.set_default()
