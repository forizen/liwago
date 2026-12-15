"""Чеки: загрузка фото → ИИ → проверки → XP. Нечитаемые чеки проверяет модератор."""

import hashlib
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_current_user, require_admin
from app.config import get_settings
from app.db import get_db
from app.errors import ApiError
from app.limits import client_ip, counter
from app.models import Business, Place, Receipt, ReceiptAttempt
from app.rules import get_rules
from app.schemas import (
    ItemsOut,
    ReceiptItemOut,
    ReceiptOut,
    ReceiptUploadOut,
    ReviewIn,
    SurveyIn,
)
from app.services import audit, media, notify, progress
from app.services.receipts import (
    digits,
    get_extractor,
    normalize_name,
    parse_local_time,
    receipt_digits,
    receipt_key,
)
from app.timeutil import now_utc, uae_day_start

router = APIRouter(tags=["receipts"])

EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/json": "json"}


async def business_names(db: AsyncSession, ids) -> dict[uuid.UUID, str]:
    """Названия бизнесов одним запросом (а не по запросу на каждый чек в списке)."""
    ids = {i for i in ids if i is not None}
    if not ids:
        return {}
    rows = await db.execute(select(Business.id, Place.name_en).join(Place, Place.id == Business.place_id).where(Business.id.in_(ids)))
    return dict(rows.all())


async def receipt_out(db: AsyncSession, r: Receipt) -> ReceiptOut:
    return (await receipt_outs(db, [r]))[0]


async def receipt_outs(db: AsyncSession, receipts) -> list[ReceiptOut]:
    names = await business_names(db, (r.business_id for r in receipts))
    return [_receipt_view(r, names.get(r.business_id)) for r in receipts]


def _receipt_view(r: Receipt, name: str | None) -> ReceiptOut:
    return ReceiptOut(
        id=r.id, status=r.status, business_id=r.business_id, business_name=name,
        merchant_name=r.merchant_name, amount_fils=r.amount_fils, purchased_at=r.purchased_at,
        items=[ReceiptItemOut.model_validate(i) for i in r.items], discovery_source=r.discovery_source,
        xp_awarded=r.xp_awarded, review_reason=r.review_reason, reviewed_at=r.reviewed_at, created_at=r.created_at,
    )


async def _match_business(db: AsyncSession, trn: str | None, merchant: str | None) -> Business | None:
    """Сначала по TRN (надёжно), потом по нормализованному названию из receipt_names.
    Название подходит нескольким бизнесам — не угадываем, чек уйдёт модератору."""
    active = (await db.scalars(select(Business).where(Business.status == "active").order_by(Business.created_at, Business.id))).all()
    t = digits(trn)
    if len(t) == 15:
        for b in active:
            if b.trn == t:
                return b
    name = normalize_name(merchant)
    if name:
        found = [b for b in active if name in {normalize_name(n) for n in (b.receipt_names or [])}]
        if len(found) == 1:
            return found[0]
    return None


async def _learn_name(db: AsyncSession, b: Business, merchant: str | None) -> None:
    """Модератор подтвердил, что чек с таким названием — этого бизнеса: запоминаем название, чтобы
    следующие чеки узнавались сами. Только на модерации: автоматическое обучение позволяло
    «научить» бизнес A названию бизнеса B. Название, которое уже есть у другого бизнеса, не берём."""
    name = (merchant or "").strip()[:120]
    key = normalize_name(name)
    if not key or key in {normalize_name(n) for n in (b.receipt_names or [])} or len(b.receipt_names) >= 30:
        return
    others = (await db.scalars(select(Business).where(Business.id != b.id))).all()
    if any(key in {normalize_name(n) for n in (o.receipt_names or [])} for o in others):
        return
    b.receipt_names = [*b.receipt_names, name]  # новый список, чтобы SQLAlchemy заметил изменение JSON


@router.post("/receipts", response_model=ReceiptUploadOut, status_code=201)
async def upload_receipt(
    request: Request,
    file: UploadFile = File(...),
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    s, rules, now = get_settings(), get_rules().receipts, now_utc()
    if rules.require_verified_account and user.is_anonymous:  # ИИ стоит денег
        raise ApiError(403, "ACCOUNT_NOT_VERIFIED", "Link Google/Apple account to upload receipts")
    allowed = media.IMAGE_TYPES | ({"application/json"} if s.receipt_extractor == "fake" else set())
    media_type = media.require_type(file, "Upload a JPEG, PNG or WebP photo of the receipt", allowed)
    data = await media.read_upload(file, "Photo is too large", {"max_mb": rules.max_photo_mb}, allow_empty=True)
    if not data:
        raise ApiError(422, "VALIDATION_ERROR", "Empty file")

    sha = hashlib.sha256(data).digest()
    if await db.scalar(select(Receipt.id).where(Receipt.image_sha256 == sha)):
        raise ApiError(409, "RECEIPT_DUPLICATE", "This receipt was already uploaded")

    # Фото проверяем по содержимому и уменьшаем ДО вызова ИИ (дешевле и не упираемся в лимит 5 МБ).
    if media_type != "application/json":
        data, media_type = await media.to_jpeg(data), "image/jpeg"

    # ── Лимиты попыток: считаем каждую попытку, а не только удачные чеки (ИИ платный) ──
    if user.is_anonymous:
        retry = counter.hit("receipts_anon_ip", client_ip(request.scope), rules.anon_per_day_per_ip, window_s=86400)
        if retry is not None:
            raise ApiError(429, "DAILY_LIMIT", "Too many receipts from this network today. Sign in with Google/Apple to continue")
    # Сначала записываем попытку и коммитим, потом считаем: параллельные запросы увидят друг друга,
    # и лимит нельзя обойти, отправив 40 чеков одновременно.
    db.add(ReceiptAttempt(user_id=user.id, created_at=now))
    await db.commit()
    day_start = uae_day_start(now)
    tried = await db.scalar(select(func.count()).select_from(ReceiptAttempt).where(
        ReceiptAttempt.user_id == user.id, ReceiptAttempt.created_at >= day_start))
    if tried > rules.per_day:
        raise ApiError(429, "DAILY_LIMIT", "Daily receipt limit reached", {"limit": rules.per_day})

    extractor = get_extractor()
    ex = await extractor.extract(data, media_type)
    if not ex.is_receipt:
        raise ApiError(422, "RECEIPT_UNREADABLE", "Could not read a receipt on this photo. Retake it in good light")

    # Продавца не узнали (рукописный чек, нет TRN, другое название) — не отказываем, а отдаём модератору:
    # он укажет бизнес-партнёра или отклонит как not_partner.
    business = await _match_business(db, ex.merchant_trn, ex.merchant_name)
    if ex.currency and ex.currency.upper() not in rules.currencies:
        raise ApiError(422, "UNSUPPORTED_CURRENCY", "This currency is not accepted", {"accepted": rules.currencies})
    if ex.total_amount is None:
        raise ApiError(422, "RECEIPT_UNREADABLE", "Could not read the total amount")
    amount_fils = round(ex.total_amount * 100)
    if not round(rules.min_amount_aed * 100) <= amount_fils <= round(rules.max_amount_aed * 100):
        raise ApiError(422, "AMOUNT_OUT_OF_RANGE", "Receipt amount is out of the accepted range")

    purchased_at = parse_local_time(ex.purchased_at_local)
    if purchased_at:
        if purchased_at > now + timedelta(minutes=rules.future_tolerance_minutes):
            raise ApiError(422, "RECEIPT_DATE_INVALID", "Receipt date is in the future")
        if now - purchased_at > timedelta(hours=rules.max_age_hours):
            raise ApiError(422, "RECEIPT_TOO_OLD", "Receipt is too old", {"max_age_hours": rules.max_age_hours})

    number = (ex.receipt_number or "").strip()[:64] or None
    key, num_digits = receipt_key(number), receipt_digits(number)
    # Тот же номер, записанный иначе («1001» vs «INV-1001»), — возможно, тот же чек: пусть посмотрит человек
    maybe_dup = bool(business and num_digits and await db.scalar(select(Receipt.id).where(
        Receipt.business_id == business.id, Receipt.receipt_digits == num_digits, Receipt.receipt_key != key).limit(1)))
    reason = ("unknown_merchant" if business is None else "no_receipt_number" if not key
              else "no_date" if not purchased_at else "possible_duplicate" if maybe_dup
              else "large_amount" if amount_fils > round(rules.review_above_aed * 100) else None)
    receipt = Receipt(
        id=uuid.uuid4(), user_id=user.id, business_id=business.id if business else None,
        status="verified" if reason is None else "pending_review", review_reason=reason,
        receipt_number=number, receipt_key=key, receipt_digits=num_digits,
        amount_fils=amount_fils, purchased_at=purchased_at,
        merchant_name=(ex.merchant_name or "")[:200] or None,
        items=[i.model_dump() for i in ex.items[:100]], image_sha256=sha, extractor=extractor.name, created_at=now,
    )
    try:
        async with db.begin_nested():
            db.add(receipt)
    except IntegrityError:
        raise ApiError(409, "RECEIPT_DUPLICATE", "This receipt was already uploaded")

    upd = None
    if receipt.status == "verified":
        xp_before = await progress.get_xp(db, user.id)
        upd = await progress.on_verified_purchase(db, user.id, receipt, xp_before)

    # Файл пишем последним и удаляем, если коммит не прошёл, — чтобы не оставалось фото без записи в БД.
    path = media.write(media.media_root() / "receipts", f"{receipt.id}.{EXT[media_type]}", data)  # имя — наш uuid
    receipt.image_path = str(path)
    try:
        await db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return ReceiptUploadOut(receipt=await receipt_out(db, receipt), progress=upd, survey_pending=True)


@router.post("/receipts/{receipt_id}/survey", response_model=ReceiptOut)
async def receipt_survey(receipt_id: uuid.UUID, body: SurveyIn, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """«Как вы узнали об этом месте?» — главная метрика для бизнеса. Один ответ на чек."""
    r = await db.get(Receipt, receipt_id)
    if r is None or r.user_id != user.id:
        raise ApiError(404, "NOT_FOUND", "Receipt not found")
    if r.discovery_source is not None:
        raise ApiError(409, "ALREADY_ANSWERED", "Survey already answered")
    r.discovery_source = body.discovery_source
    await db.commit()
    return await receipt_out(db, r)


@router.get("/me/receipts", response_model=ItemsOut)
async def my_receipts(
    reviewed_since: datetime | None = Query(None, description="Только чеки, решённые модератором после этого момента"),
    user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    """Мои чеки. Для тоста «чек подтверждён / отклонён»: фронт хранит reviewed_at последнего
    показанного решения и при открытии приложения спрашивает ?reviewed_since=<это время>."""
    q = select(Receipt).where(Receipt.user_id == user.id)
    if reviewed_since is not None:
        if reviewed_since.tzinfo is None:
            raise ApiError(422, "VALIDATION_ERROR", "reviewed_since must include a timezone, e.g. 2026-12-07T10:00:00Z")
        q = q.where(Receipt.reviewed_at > reviewed_since)
    rows = (await db.scalars(q.order_by(Receipt.created_at.desc()).limit(100))).all()
    return ItemsOut(items=await receipt_outs(db, rows))


# ── Модерация (раздел «Модерация» админки) ──


@router.get("/mod/receipts/{receipt_id}/photo", tags=["moderation"])
async def mod_receipt_photo(receipt_id: uuid.UUID, _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Фото чека для модератора (хранится photo_retention_days). Публично фото не раздаются."""
    r = await db.get(Receipt, receipt_id)
    if r is None or not r.image_path or not Path(r.image_path).exists():
        raise ApiError(404, "NOT_FOUND", "Photo not found (deleted after retention period?)")
    return FileResponse(r.image_path, headers={"Cache-Control": "private, no-store"})

@router.get("/mod/receipts", response_model=ItemsOut, tags=["moderation"])
async def mod_receipts(
    status: Literal["pending_review", "verified", "rejected"] = Query("pending_review"),
    _: CurrentUser = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.scalars(select(Receipt).where(Receipt.status == status).order_by(Receipt.created_at).limit(200))).all()
    items = []
    for r, view in zip(rows, await receipt_outs(db, rows)):
        out = view.model_dump(mode="json")
        out.update(review_reason=r.review_reason, receipt_number=r.receipt_number, user_id=str(r.user_id) if r.user_id else None)
        items.append(out)
    return ItemsOut(items=items)


@router.post("/mod/receipts/{receipt_id}/review", response_model=ReceiptOut, tags=["moderation"])
async def mod_review(
    receipt_id: uuid.UUID, body: ReviewIn,
    mod: CurrentUser = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if not body.approve and body.reason is None:
        raise ApiError(422, "VALIDATION_ERROR", "Rejection needs a reason")
    r = await db.get(Receipt, receipt_id)
    if r is None:
        raise ApiError(404, "NOT_FOUND", "Receipt not found")
    if r.user_id == mod.id:
        raise ApiError(403, "FORBIDDEN", "You cannot review your own receipt")
    # Атомарно «забираем» чек: условный UPDATE. Второй модератор, нажавший одновременно, получит 0 строк.
    # В Postgres строка остаётся заблокированной до конца транзакции; если дальше ошибка — откат вернёт чек в очередь.
    now = now_utc()
    claimed = await db.scalar(
        update(Receipt).where(Receipt.id == receipt_id, Receipt.status == "pending_review", Receipt.reviewed_at.is_(None))
        .values(reviewed_by=mod.id, reviewed_at=now).returning(Receipt.id)
    )
    if claimed is None:
        raise ApiError(409, "ALREADY_REVIEWED", "Receipt is already reviewed")
    await db.refresh(r)

    if body.approve:
        if body.business_id is not None:
            b = await db.get(Business, body.business_id)
            if b is None or b.status != "active":
                raise ApiError(422, "UNKNOWN_BUSINESS", "Business not found")
            r.business_id = b.id
        if r.business_id is None:
            raise ApiError(422, "BUSINESS_REQUIRED", "Merchant was not recognized: pass business_id to approve")
        await _learn_name(db, await db.get(Business, r.business_id), r.merchant_name)
        try:
            async with db.begin_nested():
                await db.flush()
        except IntegrityError:  # такой номер чека у этого бизнеса уже есть
            raise ApiError(409, "RECEIPT_DUPLICATE", "Same receipt number already exists for this business — reject as duplicate")
    r.status = "verified" if body.approve else "rejected"
    r.review_reason = None if body.approve else body.reason
    await db.flush()
    business_name = (await business_names(db, [r.business_id])).get(r.business_id)
    if body.approve and r.user_id:
        xp_before = await progress.get_xp(db, r.user_id)
        upd = await progress.on_verified_purchase(db, r.user_id, r, xp_before)
        notify.push(db, r.user_id, "receipt_approved", r.id, business_name=business_name,
                    xp_awarded=upd.xp_awarded, level_up=upd.level_up, level=upd.level)
    elif not body.approve:
        notify.push(db, r.user_id, "receipt_rejected", r.id, business_name=business_name, reason=r.review_reason)
    audit.log(db, mod, "receipt.review", "receipt", r.id, mod.ip, approve=body.approve,
              business_id=r.business_id, reason=r.review_reason)
    await db.commit()
    return await receipt_out(db, r)
