"""Админка: проверка фото и описаний, которые прислали бизнесы (/admin/business-content).

Ничего не публикуется само: одобрить может только админ (require_admin: MFA, IP-список, роль из БД).
Фото до одобрения лежит в закрытой папке media/pending, после — копируется в media/public/places."""

import uuid
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, require_admin
from app.db import get_db
from app.errors import ApiError
from app.models import Business, BusinessContent, Place
from app.schemas import In, ItemsOut
from app.schemas_admin import Str
from app.services import audit, media
from app.services.business_log import log_event
from app.timeutil import now_utc

router = APIRouter(prefix="/admin", tags=["admin: business content"])
Admin = Depends(require_admin)


class RejectIn(In):
    reason: Str(300, 3)  # покажется бизнесу — пишите по-человечески, на английском


async def _load(db: AsyncSession, content_id: uuid.UUID, lock: bool = False) -> tuple[BusinessContent, Business, Place]:
    c = await db.get(BusinessContent, content_id, with_for_update=lock or None, populate_existing=lock)
    if c is None:
        raise ApiError(404, "NOT_FOUND", "Submission not found")
    b = await db.get(Business, c.business_id)
    return c, b, await db.get(Place, b.place_id)


@router.get("/business-content", response_model=ItemsOut)
async def list_content(status: Literal["pending", "approved", "rejected", "withdrawn"] = "pending",
                       _: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(BusinessContent, Place).join(Business, Business.id == BusinessContent.business_id)
        .join(Place, Place.id == Business.place_id).where(BusinessContent.status == status)
        .order_by(BusinessContent.created_at).limit(200))).all()
    return ItemsOut(items=[{
        "id": c.id, "business_id": c.business_id, "place": p.name_en, "kind": c.kind, "status": c.status,
        "description_en": c.description_en, "description_ar": c.description_ar,
        "image_url": f"/api/v1/admin/business-content/{c.id}/image" if c.image_path else None,
        "current_cover_image_url": p.cover_image_url, "current_description_en": p.description_en,
        "reject_reason": c.reject_reason, "created_at": c.created_at,
    } for c, p in rows])


@router.get("/business-content/{content_id}/image")
async def content_image(content_id: uuid.UUID, _: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    c, _, _ = await _load(db, content_id)
    if not c.image_path or not Path(c.image_path).exists():
        raise ApiError(404, "NOT_FOUND", "Image not found")
    return FileResponse(c.image_path, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.post("/business-content/{content_id}/approve")
async def approve(content_id: uuid.UUID, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    c, b, p = await _load(db, content_id, lock=True)
    if c.status != "pending":
        raise ApiError(409, "NOT_PENDING", "This submission was already reviewed")
    old_cover = None
    pending_file = None
    if c.kind == "photo":
        src = Path(c.image_path or "")
        if not src.exists():
            raise ApiError(409, "IMAGE_MISSING", "The image file is gone — reject this submission")
        url = media.publish("places", media.random_name(f"{p.slug}-cover"), src.read_bytes())
        old_cover, p.cover_image_url = p.cover_image_url, url
        pending_file, c.image_path = src, None
    else:
        if c.description_en is not None:
            p.description_en = c.description_en
        if c.description_ar is not None:
            p.description_ar = c.description_ar
    c.status, c.reviewed_by, c.reviewed_at = "approved", admin.id, now_utc()
    audit.log(db, admin, "business.content_approve", "business", b.id, admin.ip, kind=c.kind, content=c.id)
    log_event(db, b.id, "content_approved", None, kind=c.kind)
    await db.commit()
    if pending_file:
        pending_file.unlink(missing_ok=True)
    media.drop_public(old_cover, "places")
    cache.invalidate("places")
    return {"id": str(c.id), "status": c.status}


@router.post("/business-content/{content_id}/reject")
async def reject(content_id: uuid.UUID, body: RejectIn, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    c, b, _ = await _load(db, content_id, lock=True)
    if c.status != "pending":
        raise ApiError(409, "NOT_PENDING", "This submission was already reviewed")
    c.status, c.reject_reason, c.reviewed_by, c.reviewed_at = "rejected", body.reason, admin.id, now_utc()
    path, c.image_path = c.image_path, None
    audit.log(db, admin, "business.content_reject", "business", b.id, admin.ip, kind=c.kind, content=c.id, reason=body.reason)
    log_event(db, b.id, "content_rejected", None, kind=c.kind, reason=body.reason)
    await db.commit()
    if path:
        Path(path).unlink(missing_ok=True)
    return {"id": str(c.id), "status": c.status}
