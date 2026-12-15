"""Фоновые задачи: удаление старых фото чеков и чекинов (данные остаются навсегда)."""

import asyncio
import logging
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import db as dbm
from app.models import AuditLog, Checkin, Notification, Receipt, ReceiptAttempt
from app.rules import get_rules
from app.timeutil import now_utc

log = logging.getLogger("liwago.maintenance")


async def cleanup_receipt_photos(db: AsyncSession) -> int:
    """Удаляет файлы фото чеков старше photo_retention_days. Хеш фото остаётся — повторная загрузка
    того же фото всё равно будет отбита как дубль."""
    cutoff = now_utc() - timedelta(days=get_rules().receipts.photo_retention_days)
    rows = (await db.scalars(
        select(Receipt).where(Receipt.image_path.is_not(None), Receipt.created_at < cutoff).limit(1000)
    )).all()
    for r in rows:
        try:
            Path(r.image_path).unlink(missing_ok=True)
        except OSError:
            log.warning("cannot delete %s", r.image_path)  # путь всё равно сбрасываем, иначе застрянем на нём
        r.image_path = None
    await db.commit()
    return len(rows)


async def cleanup_checkin_photos(db: AsyncSession) -> int:
    cutoff = now_utc() - timedelta(days=get_rules().checkins.photo_retention_days)
    rows = (await db.scalars(
        select(Checkin).where(Checkin.photo_path.is_not(None), Checkin.created_at < cutoff).limit(1000)
    )).all()
    for c in rows:
        try:
            Path(c.photo_path).unlink(missing_ok=True)
        except OSError:
            log.warning("cannot delete %s", c.photo_path)
        c.photo_path = None
    await db.commit()
    return len(rows)


async def cleanup_notifications(db: AsyncSession) -> int:
    """Удаляет уведомления старше notifications.retention_days."""
    cutoff = now_utc() - timedelta(days=get_rules().notifications.retention_days)
    n = (await db.execute(delete(Notification).where(Notification.created_at < cutoff))).rowcount or 0
    await db.commit()
    return n


async def cleanup_receipt_attempts(db: AsyncSession) -> int:
    """Попытки загрузки чеков нужны только для дневного лимита — храним неделю."""
    n = (await db.execute(delete(ReceiptAttempt).where(ReceiptAttempt.created_at < now_utc() - timedelta(days=7)))).rowcount or 0
    await db.commit()
    return n


async def cleanup_audit_log(db: AsyncSession) -> int:
    """Журнал действий админки хранится admin.audit_retention_days (по умолчанию год)."""
    cutoff = now_utc() - timedelta(days=get_rules().admin.audit_retention_days)
    n = (await db.execute(delete(AuditLog).where(AuditLog.created_at < cutoff))).rowcount or 0
    await db.commit()
    return n


JOBS = (cleanup_receipt_photos, cleanup_checkin_photos, cleanup_notifications, cleanup_receipt_attempts, cleanup_audit_log)


async def run_forever(every_seconds: int = 3600) -> None:
    while True:
        for job in JOBS:  # каждая задача отдельно: падение одной не останавливает остальные
            try:
                async with dbm.sessionmaker()() as session:
                    n = await job(session)
                if n:
                    log.info("%s: %d", job.__name__, n)
            except Exception:
                log.exception("%s failed", job.__name__)
        await asyncio.sleep(every_seconds)
