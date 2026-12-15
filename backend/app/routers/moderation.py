"""Раздел «Модерация» админки: жалобы, баны, возврат скрытых маршрутов.
(Чеки и чекины — в receipts.py и checkins.py, тоже под /mod/...)

Плюс пользовательская часть: POST /reports (пожаловаться) и GET /announcements (объявления-баннеры).
"""

import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, require_admin, require_verified
from app.db import get_db
from app.errors import ApiError
from app.models import Announcement, Ban, Comment, Place, Profile, Report, Route
from app.rules import get_rules
from app.schemas import ItemsOut
from app.schemas_admin import (
    AnnouncementOut,
    BanIn,
    BanOut,
    ReportIn,
    ReportResolveIn,
    UnbanIn,
)
from app.services import access, audit, comments, notify
from app.services.locks import lock_user
from app.timeutil import now_utc, uae_day_start

router = APIRouter()


# ── Для пользователей ──

@router.post("/reports", status_code=201, tags=["reports"])
async def create_report(body: ReportIn, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Пожаловаться на маршрут, место или комментарий. Одна жалоба на объект от пользователя; лимит в день — rules.toml [reports].
    Только для вошедших через Google/Apple: анонимные аккаунты бесплатны, ими можно было бы завалить очередь."""
    model = {"route": Route, "place": Place, "comment": Comment}[body.target_type]
    target = await db.get(model, body.target_id)
    if target is None or target.status not in ("published", "visible"):
        raise ApiError(404, "NOT_FOUND", "Nothing to report")
    if body.target_type == "comment" and target.author_id == user.id:
        raise ApiError(409, "CANNOT_REPORT_OWN", "You can't report your own comment")
    await lock_user(db, user.id)  # параллельные запросы не обойдут дневной лимит
    day_start = uae_day_start()
    limit = get_rules().reports.max_per_day
    today = await db.scalar(select(func.count()).select_from(Report).where(Report.reporter_id == user.id, Report.created_at >= day_start))
    if today >= limit:
        raise ApiError(429, "DAILY_LIMIT", "Daily report limit reached", {"limit": limit})
    try:
        async with db.begin_nested():
            r = Report(reporter_id=user.id, target_type=body.target_type, target_id=body.target_id,
                       reason=body.reason, comment=body.comment)
            db.add(r)
    except IntegrityError:
        raise ApiError(409, "ALREADY_REPORTED", "You already reported this")
    threshold = get_rules().comments.auto_hide_reports
    if body.target_type == "comment" and threshold:
        # Жалобы забаненных не считаются: иначе пачка бан-аккаунтов скрывала бы что угодно.
        n = await db.scalar(select(func.count()).select_from(Report).where(
            Report.target_type == "comment", Report.target_id == target.id, Report.status == "open",
            access.not_banned(Report.reporter_id)))
        if n >= threshold:
            await db.refresh(target, with_for_update=True)
            if target.status == "visible":
                await comments.hide(db, target, None, f"auto: {n} reports")
    await db.commit()
    return {"id": str(r.id), "status": "open"}


@router.get("/announcements", response_model=ItemsOut, tags=["announcements"])
async def announcements(db: AsyncSession = Depends(get_db)):
    """Активные объявления (баннер в приложении). Публично, кэшируется."""
    async def build() -> ItemsOut:
        now = now_utc()
        rows = (await db.scalars(
            select(Announcement).where(Announcement.starts_at <= now, or_(Announcement.ends_at.is_(None), Announcement.ends_at > now))
            .order_by(Announcement.starts_at.desc()).limit(10)
        )).all()
        return ItemsOut(items=[AnnouncementOut.model_validate(a) for a in rows])

    return await cache.get_or_set("announcements", build)


# ── Жалобы (модерация) ──

@router.get("/mod/reports", response_model=ItemsOut, tags=["moderation"])
async def mod_reports(
    status: Literal["open", "action_taken", "dismissed"] = Query("open"),
    _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    """Жалобы, сгруппированные по объекту: чаще обжалуемое — выше. Группировка — в SQL по ВСЕМ жалобам
    (поток жалоб на один объект не вытеснит остальные из выборки); жалобы забаненных не считаются."""
    cond = and_(Report.status == status, access.not_banned(Report.reporter_id))
    n, first = func.count().label("n"), func.min(Report.created_at).label("first")
    top = (await db.execute(select(Report.target_type, Report.target_id, n, first).where(cond)
                            .group_by(Report.target_type, Report.target_id).order_by(n.desc(), first).limit(200))).all()
    groups: dict[tuple[str, uuid.UUID], dict] = {
        (t, i): {"target_type": t, "target_id": str(i), "reports_count": cnt, "reasons": {}, "comments": [],
                 "first_reported_at": f, "report_ids": []}
        for t, i, cnt, f in top}
    if groups:
        rows = (await db.execute(
            select(Report.id, Report.target_type, Report.target_id, Report.reason, Report.comment, Report.reporter_id)
            .where(cond, Report.target_id.in_([k[1] for k in groups])).order_by(Report.created_at).limit(20_000))).all()
        for rid, t, i, reason, comment, reporter in rows:
            g = groups.get((t, i))
            if g is None:
                continue
            g["reasons"][reason] = g["reasons"].get(reason, 0) + 1
            if len(g["report_ids"]) < 100:
                g["report_ids"].append(str(rid))
            if comment and len(g["comments"]) < 10:
                g["comments"].append({"reporter_id": str(reporter) if reporter else None, "reason": reason, "comment": comment})
    route_ids = [k[1] for k in groups if k[0] == "route"]
    place_ids = [k[1] for k in groups if k[0] == "place"]
    titles = {}
    if route_ids:
        titles.update({("route", i): (t, s, a) for i, t, s, a in (await db.execute(
            select(Route.id, Route.title_en, Route.status, Route.author_id).where(Route.id.in_(route_ids)))).all()})
    if place_ids:
        titles.update({("place", i): (t, s, None) for i, t, s in (await db.execute(
            select(Place.id, Place.name_en, Place.status).where(Place.id.in_(place_ids)))).all()})
    comment_ids = [k[1] for k in groups if k[0] == "comment"]
    if comment_ids:  # заголовок — начало текста; status: visible | hidden | deleted
        titles.update({("comment", i): ((b or "")[:120], s, a) for i, b, s, a in (await db.execute(
            select(Comment.id, Comment.body, Comment.status, Comment.author_id).where(Comment.id.in_(comment_ids)))).all()})
    items = []
    for key, g in groups.items():
        title, target_status, author = titles.get(key, (None, "deleted", None))
        items.append({**g, "title": title, "target_status": target_status, "author_id": str(author) if author else None})
    return ItemsOut(items=items)


@router.post("/mod/reports/resolve", tags=["moderation"])
async def resolve_reports(body: ReportResolveIn, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Закрыть ВСЕ открытые жалобы на объект одним решением. hide_route — заодно скрыть маршрут."""
    if body.hide_route and (body.target_type != "route" or body.resolution != "action_taken"):
        raise ApiError(422, "VALIDATION_ERROR", "hide_route needs target_type=route and resolution=action_taken")
    if body.hide_comment and (body.target_type != "comment" or body.resolution != "action_taken"):
        raise ApiError(422, "VALIDATION_ERROR", "hide_comment needs target_type=comment and resolution=action_taken")
    now = now_utc()
    res = await db.execute(
        update(Report).where(Report.target_type == body.target_type, Report.target_id == body.target_id, Report.status == "open")
        .values(status=body.resolution, resolved_by=mod.id, resolved_at=now)
    )
    if not res.rowcount:
        raise ApiError(404, "NOT_FOUND", "No open reports for this target")
    if body.hide_route:
        route = await db.get(Route, body.target_id)
        if route is not None and route.status in ("published", "pending_review"):
            route.status = "rejected"
            notify.push(db, route.author_id, "route_hidden", route.id, route_title=route.title_en)
    if body.hide_comment:
        c = await db.get(Comment, body.target_id, with_for_update=True, populate_existing=True)
        if c is not None and c.status == "visible":
            await comments.hide(db, c, mod, body.note)
    restored = False
    if body.target_type == "comment" and body.resolution == "dismissed":
        # Жалобы отклонены — комментарий, скрытый автоматически по жалобам, возвращается.
        c = await db.get(Comment, body.target_id, with_for_update=True, populate_existing=True)
        if c is not None and c.status == "hidden":
            c.status, restored = "visible", True
    audit.log(db, mod, "reports.resolve", body.target_type, body.target_id, mod.ip,
              resolution=body.resolution, hide_route=body.hide_route, hide_comment=body.hide_comment, restored=restored or None, reports=res.rowcount, note=body.note)
    await db.commit()
    if body.hide_route:
        cache.invalidate("routes", "rankings")
    return {"resolved": res.rowcount}


@router.post("/mod/routes/{route_id}/restore", status_code=204, tags=["moderation"])
async def restore_route(route_id: uuid.UUID, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Вернуть маршрут, скрытый по ошибке."""
    route = await db.get(Route, route_id)
    if route is None or route.status != "rejected":
        raise ApiError(404, "NOT_FOUND", "No hidden route with this id")
    if not route.is_official and (route.author_id is None or await db.get(Profile, route.author_id) is None):
        raise ApiError(409, "AUTHOR_DELETED", "The author deleted their account; the route cannot be published again")
    route.status = "published"
    audit.log(db, mod, "route.restore", "route", route.id, mod.ip, title=route.title_en)
    await db.commit()
    cache.invalidate("routes", "rankings")
    return Response(status_code=204)


# ── Баны ──

def _ban_out(b: Ban, name: str | None = None) -> BanOut:
    now = now_utc()
    active = b.lifted_at is None and (b.expires_at is None or b.expires_at > now)
    return BanOut(id=b.id, user_id=b.user_id, display_name=name, reason=b.reason, banned_by=b.banned_by,
                  created_at=b.created_at, expires_at=b.expires_at, lifted_at=b.lifted_at, lifted_by=b.lifted_by, active=active)


@router.get("/mod/bans", response_model=ItemsOut, tags=["moderation"])
async def list_bans(
    active: bool = True, user_id: uuid.UUID | None = None,
    _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    q = select(Ban, Profile.display_name).outerjoin(Profile, Profile.id == Ban.user_id)
    if active:
        q = q.where(access.active_ban())
    if user_id:
        q = q.where(Ban.user_id == user_id)
    rows = (await db.execute(q.order_by(Ban.created_at.desc()).limit(500))).all()
    return ItemsOut(items=[_ban_out(b, n) for b, n in rows])


@router.post("/mod/users/{user_id}/ban", response_model=BanOut, status_code=201, tags=["moderation"])
async def ban_user(user_id: uuid.UUID, body: BanIn, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Бан: 403 на любой запрос, звёзды не считаются в топах, маршруты скрыты, купоны не гасятся.
    XP и история сохраняются — разбан всё возвращает."""
    if user_id == mod.id:
        raise ApiError(409, "CANNOT_BAN_SELF", "You cannot ban yourself")
    max_days = get_rules().admin.max_ban_days
    if body.days is not None and body.days > max_days:
        raise ApiError(422, "VALIDATION_ERROR", f"At most {max_days} days (or omit for a permanent ban)")
    profile = await db.get(Profile, user_id)
    if profile is None:
        raise ApiError(404, "NOT_FOUND", "User not found")
    role, banned = await access.role_and_ban(db, user_id)
    if role == "admin":
        raise ApiError(409, "CANNOT_BAN_ADMIN", "Remove admin rights on the server first (scripts/admin.py)")
    if banned:
        raise ApiError(409, "ALREADY_BANNED", "User is already banned")
    now = now_utc()
    # Истёкшие срочные баны закрываем: UNIQUE «один открытый бан на человека» не должен им мешать
    await db.execute(update(Ban).where(Ban.user_id == user_id, Ban.lifted_at.is_(None), Ban.expires_at <= now)
                     .values(lifted_at=Ban.expires_at))
    b = Ban(user_id=user_id, reason=body.reason, banned_by=mod.id,
            expires_at=now + timedelta(days=body.days) if body.days else None)
    try:
        async with db.begin_nested():  # параллельный бан того же человека упрётся в UNIQUE
            db.add(b)
    except IntegrityError:
        raise ApiError(409, "ALREADY_BANNED", "User is already banned")
    audit.log(db, mod, "user.ban", "user", user_id, mod.ip, reason=body.reason, days=body.days)
    await db.commit()
    cache.invalidate("rankings", "routes", "places")
    return _ban_out(b, profile.display_name)


@router.post("/mod/users/{user_id}/unban", status_code=204, tags=["moderation"])
async def unban_user(user_id: uuid.UUID, body: UnbanIn, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    now = now_utc()
    res = await db.execute(
        update(Ban).where(Ban.user_id == user_id, access.active_ban(now)).values(lifted_at=now, lifted_by=mod.id)
    )
    if not res.rowcount:
        raise ApiError(404, "NOT_FOUND", "User is not banned")
    audit.log(db, mod, "user.unban", "user", user_id, mod.ip, note=body.note)
    await db.commit()
    cache.invalidate("rankings", "routes", "places")
    return Response(status_code=204)
