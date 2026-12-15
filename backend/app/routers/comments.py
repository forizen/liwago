"""Комментарии к местам (и маршрутам — когда включат rules.toml [comments] routes_enabled): ответы, голоса, жалобы.

Только текст. Читать может кто угодно, писать и голосовать — вошедшие через Google/Apple.
Список отдаётся плоским (parent_id, depth): дерево собирает фронт, порядок внутри веток — как в списке.
Удалённые автором и скрытые модератором показываются заглушкой, только если под ними есть живые ответы.
"""

import uuid
from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import Field, StringConstraints
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_optional_user, require_admin, require_verified
from app.db import get_db
from app.errors import ApiError
from app.models import (
    Business,
    Checkin,
    Comment,
    CommentVote,
    Place,
    Profile,
    Receipt,
    Route,
)
from app.rules import get_rules
from app.schemas import In, ItemsOut, Out
from app.services import access, audit, comments, notify, textguard
from app.services.locks import lock_user
from app.services.places import viewer
from app.timeutil import now_utc, uae_day_start

router = APIRouter(tags=["comments"])

Body = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10_000)]


class CommentIn(In):
    body: Body
    parent_id: uuid.UUID | None = None  # ответ на комментарий


class CommentEditIn(In):
    body: Body


class VoteIn(In):
    value: Literal[-1, 0, 1]  # 0 — убрать голос


class CommentAuthor(Out):
    id: uuid.UUID
    display_name: str
    avatar_url: str | None
    visited: bool  # «был здесь»: отметился в этом месте или купил тут (у маршрутов всегда false)


class CommentOut(Out):
    id: uuid.UUID
    parent_id: uuid.UUID | None
    depth: int
    status: str            # visible | deleted (автор удалил) | removed (скрыл модератор) — у двух последних body и author = null
    body: str | None
    author: CommentAuthor | None
    score: int             # upvotes − downvotes
    upvotes: int = 0
    downvotes: int = 0
    replies_count: int
    created_at: datetime
    edited_at: datetime | None
    me: dict | None        # {"vote": -1 | 0 | 1, "is_author": bool, "can_edit": bool}


class CommentsOut(Out):
    items: list[CommentOut]
    total: int  # живых комментариев


# ── цели ──


async def _target(db: AsyncSession, target_type: str, target_id: uuid.UUID, user: CurrentUser | None):
    if target_type == "route":
        if not get_rules().comments.routes_enabled:
            raise ApiError(404, "COMMENTS_DISABLED", "Route discussions are not open yet")
        r = await db.get(Route, target_id)
        if r is None or r.status != "published" or (r.author_id and await access.is_banned(db, r.author_id)):
            raise ApiError(404, "NOT_FOUND", "Route not found")
        return r
    p = await db.get(Place, target_id)
    if p is None or p.status != "published":
        raise ApiError(404, "NOT_FOUND", "Place not found")
    if p.required_xp > 0 and not (await viewer(db, user)).unlocked(p):
        raise ApiError(403, "PLACE_LOCKED", "This secret place opens at a higher XP", {"required_xp": p.required_xp})
    return p


async def _visitors(db: AsyncSession, place_id: uuid.UUID, users: set[uuid.UUID]) -> set[uuid.UUID]:
    if not users:
        return set()
    a = set((await db.scalars(select(Checkin.user_id).where(
        Checkin.place_id == place_id, Checkin.status == "accepted", Checkin.user_id.in_(users)))).all())
    b = set((await db.scalars(select(Receipt.user_id).join(Business, Business.id == Receipt.business_id).where(
        Business.place_id == place_id, Receipt.status == "verified", Receipt.user_id.in_(users)))).all())
    return a | b


async def _list(db: AsyncSession, target_type: str, target_id: uuid.UUID, user: CurrentUser | None, sort: str) -> CommentsOut:
    rules = get_rules().comments
    rows = (await db.scalars(select(Comment).where(Comment.target_type == target_type, Comment.target_id == target_id)
                             .order_by(Comment.created_at.desc()).limit(rules.max_per_target * 2))).all()
    banned = set((await db.scalars(access.banned_user_ids())).all())

    def alive(c: Comment) -> bool:
        return c.status == "visible" and c.author_id is not None and c.author_id not in banned

    children: dict[uuid.UUID | None, list[Comment]] = {}
    for c in rows:
        children.setdefault(c.parent_id, []).append(c)
    # Сколько живых комментариев в ветке (сам + потомки): мёртвые ветки без живых ответов не показываем.
    alive_below: dict[uuid.UUID, int] = {}

    def count(c: Comment) -> int:
        if c.id not in alive_below:
            alive_below[c.id] = int(alive(c)) + sum(count(k) for k in children.get(c.id, []))
        return alive_below[c.id]

    ids = {c.id for c in rows}
    roots = [c for c in rows if c.parent_id is None or c.parent_id not in ids]
    key = (lambda c: (-c.score, c.created_at)) if sort == "top" else (lambda c: c.created_at)
    reverse = sort == "new"
    ordered: list[Comment] = []

    def walk(level: list[Comment]) -> None:
        for c in sorted(level, key=key, reverse=reverse):
            if count(c) == 0:
                continue
            ordered.append(c)
            walk(children.get(c.id, []))

    walk(roots)
    ordered = ordered[: rules.max_per_target]

    authors = {c.author_id for c in ordered if alive(c)}
    profiles = {p.id: p for p in (await db.scalars(select(Profile).where(Profile.id.in_(authors)))).all()} if authors else {}
    visited = await _visitors(db, target_id, authors) if target_type == "place" else set()
    votes: dict[uuid.UUID, int] = {}
    if user and ordered:
        votes = dict((await db.execute(select(CommentVote.comment_id, CommentVote.value).where(
            CommentVote.user_id == user.id, CommentVote.comment_id.in_([c.id for c in ordered])))).all())
    tallies = await _tallies(db, [c.id for c in ordered])
    edit_until = timedelta(minutes=rules.edit_window_minutes)
    now = now_utc()
    items = []
    for c in ordered:
        live = alive(c)
        p = profiles.get(c.author_id) if live else None
        status = "visible" if live else ("deleted" if c.status == "deleted" or c.author_id is None else "removed")
        items.append(CommentOut(
            id=c.id, parent_id=c.parent_id, depth=c.depth, status=status, body=c.body if live else None,
            author=CommentAuthor(id=p.id, display_name=p.display_name, avatar_url=p.avatar_url, visited=p.id in visited) if p else None,
            score=c.score, upvotes=tallies.get(c.id, (0, 0))[0], downvotes=tallies.get(c.id, (0, 0))[1], replies_count=sum(count(k) for k in children.get(c.id, [])), created_at=c.created_at,
            edited_at=c.edited_at,
            me={"vote": votes.get(c.id, 0), "is_author": live and c.author_id == user.id,
                "can_edit": live and c.author_id == user.id and now - c.created_at <= edit_until} if user else None,
        ))
    return CommentsOut(items=items, total=sum(1 for c in rows if alive(c)))


REJECT_MESSAGES = {
    "link": "Links aren't allowed in comments",
    "contact": "Phone numbers, emails and messenger handles aren't allowed in comments",
    "abuse": "Please keep it friendly: no insults or swearing",
    "caps": "Please don't write in all caps",
    "spam": "This looks like spam",
}


def _checked(raw: str) -> str:
    """Чистит текст и проверяет его. Отказ — 422 COMMENT_REJECTED, details.reason (само слово не называем)."""
    rules = get_rules().comments
    text = textguard.clean(raw)
    if not text:
        raise ApiError(422, "VALIDATION_ERROR", "Comment is empty")
    if len(text) > rules.max_length:
        raise ApiError(422, "COMMENT_TOO_LONG", "Comment is too long", {"max_length": rules.max_length})
    reason = textguard.check(text, tuple(rules.blocked_words))
    if reason:
        raise ApiError(422, "COMMENT_REJECTED", REJECT_MESSAGES[reason], {"reason": reason})
    return text


async def _tallies(db: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    """Сколько 👍 и 👎 у каждого комментария (одним запросом)."""
    if not ids:
        return {}
    rows = await db.execute(select(CommentVote.comment_id, func.count().filter(CommentVote.value == 1),
                                   func.count().filter(CommentVote.value == -1))
                            .where(CommentVote.comment_id.in_(ids)).group_by(CommentVote.comment_id))
    return {cid: (int(up), int(down)) for cid, up, down in rows.all()}


async def _create(db: AsyncSession, target_type: str, target_id: uuid.UUID, body: CommentIn, user: CurrentUser) -> CommentOut:
    rules = get_rules().comments
    target = await _target(db, target_type, target_id, user)
    text = _checked(body.body)
    await lock_user(db, user.id)  # параллельные запросы не обойдут дневной лимит
    since = now_utc() - timedelta(hours=24)
    if await db.scalar(select(Comment.id).where(Comment.author_id == user.id, Comment.created_at >= since,
                                                Comment.body == text).limit(1)):
        raise ApiError(422, "COMMENT_REJECTED", "You already posted this", {"reason": "repeat"})
    day_start = uae_day_start()
    today = await db.scalar(select(func.count()).select_from(Comment).where(Comment.author_id == user.id, Comment.created_at >= day_start))
    if today >= rules.max_per_day:
        raise ApiError(429, "DAILY_LIMIT", "Daily comment limit reached", {"limit": rules.max_per_day})
    depth, parent = 0, None
    if body.parent_id:
        parent = await db.get(Comment, body.parent_id)
        if parent is None or parent.target_type != target_type or parent.target_id != target_id or parent.status != "visible":
            raise ApiError(404, "NOT_FOUND", "Comment to reply to not found")
        if parent.depth >= 5:
            raise ApiError(422, "TOO_DEEP", "This thread is too deep, reply higher up")
        depth = parent.depth + 1
    c = Comment(target_type=target_type, target_id=target_id, parent_id=body.parent_id, depth=depth,
                author_id=user.id, body=text, created_at=now_utc())
    db.add(c)
    await db.flush()
    if parent is not None and parent.author_id and parent.author_id != user.id:
        me = await db.get(Profile, user.id)
        title = target.name_en if target_type == "place" else target.title_en
        notify.push(db, parent.author_id, "comment_reply", c.id, name=me.display_name, target_type=target_type,
                    target_id=str(target_id), target_title=title)
    await db.commit()
    p = await db.get(Profile, user.id)
    visited = target_type == "place" and user.id in await _visitors(db, target_id, {user.id})
    return CommentOut(id=c.id, parent_id=c.parent_id, depth=c.depth, status="visible", body=c.body,
                      author=CommentAuthor(id=p.id, display_name=p.display_name, avatar_url=p.avatar_url, visited=visited),
                      score=0, replies_count=0, created_at=c.created_at, edited_at=None,
                      me={"vote": 0, "is_author": True, "can_edit": rules.edit_window_minutes > 0})


# ── места ──


@router.get("/places/{place_id}/comments", response_model=CommentsOut)
async def place_comments(place_id: uuid.UUID, sort: Literal["top", "new"] = Query("top"),
                         user: CurrentUser | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    await _target(db, "place", place_id, user)
    return await _list(db, "place", place_id, user, sort)


@router.post("/places/{place_id}/comments", response_model=CommentOut, status_code=201)
async def add_place_comment(place_id: uuid.UUID, body: CommentIn, user: CurrentUser = Depends(require_verified),
                            db: AsyncSession = Depends(get_db)):
    return await _create(db, "place", place_id, body, user)


# ── маршруты (выключены, пока rules.toml [comments] routes_enabled = false) ──


@router.get("/routes/{route_id}/comments", response_model=CommentsOut)
async def route_comments(route_id: uuid.UUID, sort: Literal["top", "new"] = Query("top"),
                         user: CurrentUser | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    await _target(db, "route", route_id, user)
    return await _list(db, "route", route_id, user, sort)


@router.post("/routes/{route_id}/comments", response_model=CommentOut, status_code=201)
async def add_route_comment(route_id: uuid.UUID, body: CommentIn, user: CurrentUser = Depends(require_verified),
                            db: AsyncSession = Depends(get_db)):
    return await _create(db, "route", route_id, body, user)


# ── свои комментарии и голоса ──


async def _own(db: AsyncSession, comment_id: uuid.UUID, user: CurrentUser) -> Comment:
    c = await db.get(Comment, comment_id, with_for_update=True, populate_existing=True)
    if c is None or c.author_id != user.id or c.status != "visible":
        raise ApiError(404, "NOT_FOUND", "Comment not found")
    return c


@router.patch("/comments/{comment_id}", status_code=204)
async def edit_comment(comment_id: uuid.UUID, body: CommentEditIn, user: CurrentUser = Depends(require_verified),
                       db: AsyncSession = Depends(get_db)):
    """Исправить текст — только первые edit_window_minutes минут (потом на него уже отвечали и голосовали)."""
    rules = get_rules().comments
    c = await _own(db, comment_id, user)
    if now_utc() - c.created_at > timedelta(minutes=rules.edit_window_minutes):
        raise ApiError(409, "EDIT_WINDOW_CLOSED", "Comments can only be edited right after posting")
    text = _checked(body.body)
    c.body, c.edited_at = text, now_utc()
    await db.commit()
    return Response(status_code=204)


@router.delete("/comments/{comment_id}", status_code=204)
async def delete_comment(comment_id: uuid.UUID, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Удалить свой: текст стирается, ответы остаются под заглушкой «удалено»."""
    c = await _own(db, comment_id, user)
    c.status, c.body = "deleted", None
    await db.commit()
    return Response(status_code=204)


@router.put("/comments/{comment_id}/vote")
async def vote(comment_id: uuid.UUID, body: VoteIn, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Голос +1 / −1, 0 — убрать. Повтор того же голоса ничего не меняет. За свой комментарий голосовать нельзя."""
    c = await db.get(Comment, comment_id)
    if c is None or c.status != "visible":
        raise ApiError(404, "NOT_FOUND", "Comment not found")
    if c.author_id == user.id:
        raise ApiError(409, "CANNOT_VOTE_OWN", "You can't vote for your own comment")
    await lock_user(db, user.id)  # два параллельных голоса одного человека — по очереди
    old = await db.get(CommentVote, (comment_id, user.id), with_for_update=True, populate_existing=True)
    before = old.value if old else 0
    if body.value == before:
        up, down = (await _tallies(db, [comment_id])).get(comment_id, (0, 0))
        return {"score": c.score, "vote": before, "upvotes": up, "downvotes": down}
    if old is None:
        try:
            async with db.begin_nested():
                db.add(CommentVote(comment_id=comment_id, user_id=user.id, value=body.value))
        except IntegrityError:
            raise ApiError(409, "TRY_AGAIN", "Vote changed meanwhile, try again")
    elif body.value == 0:
        await db.delete(old)
    else:
        old.value = body.value
    # Счёт меняем в SQL (score = score + Δ): параллельные голоса разных людей не затрут друг друга.
    await db.execute(update(Comment).where(Comment.id == comment_id).values(score=Comment.score + (body.value - before)))
    await db.commit()
    up, down = (await _tallies(db, [comment_id])).get(comment_id, (0, 0))
    return {"score": await db.scalar(select(Comment.score).where(Comment.id == comment_id)), "vote": body.value,
            "upvotes": up, "downvotes": down}


# ── модерация ──


@router.get("/mod/comments", response_model=ItemsOut, tags=["moderation"])
async def mod_comments(status: Literal["visible", "hidden", "deleted"] = Query("visible"),
                       target_id: uuid.UUID | None = None, author_id: uuid.UUID | None = None,
                       _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Последние комментарии (жалобы на них — в /mod/reports, target_type=comment)."""
    q = select(Comment, Profile.display_name).outerjoin(Profile, Profile.id == Comment.author_id).where(Comment.status == status)
    if target_id:
        q = q.where(Comment.target_id == target_id)
    if author_id:
        q = q.where(Comment.author_id == author_id)
    rows = (await db.execute(q.order_by(Comment.created_at.desc()).limit(300))).all()
    place_ids = {c.target_id for c, _ in rows if c.target_type == "place"}
    route_ids = {c.target_id for c, _ in rows if c.target_type == "route"}
    titles = dict((await db.execute(select(Place.id, Place.name_en).where(Place.id.in_(place_ids)))).all()) if place_ids else {}
    if route_ids:
        titles.update(dict((await db.execute(select(Route.id, Route.title_en).where(Route.id.in_(route_ids)))).all()))
    return ItemsOut(items=[{
        "id": str(c.id), "target_type": c.target_type, "target_id": str(c.target_id), "target_title": titles.get(c.target_id),
        "parent_id": str(c.parent_id) if c.parent_id else None, "author_id": str(c.author_id) if c.author_id else None,
        "author_name": name, "body": c.body, "score": c.score, "status": c.status, "created_at": c.created_at,
    } for c, name in rows])


class HideIn(In):
    note: str | None = Field(None, max_length=500)


@router.post("/mod/comments/{comment_id}/hide", status_code=204, tags=["moderation"])
async def hide_comment(comment_id: uuid.UUID, body: HideIn, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    c = await db.get(Comment, comment_id, with_for_update=True, populate_existing=True)
    if c is None or c.status != "visible":
        raise ApiError(404, "NOT_FOUND", "No visible comment with this id")
    await comments.hide(db, c, mod, body.note)
    await db.commit()
    return Response(status_code=204)


@router.post("/mod/comments/{comment_id}/restore", status_code=204, tags=["moderation"])
async def restore_comment(comment_id: uuid.UUID, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    c = await db.get(Comment, comment_id, with_for_update=True, populate_existing=True)
    if c is None or c.status != "hidden":
        raise ApiError(404, "NOT_FOUND", "No hidden comment with this id")
    c.status = "visible"
    audit.log(db, mod, "comment.restore", "comment", c.id, mod.ip)
    await db.commit()
    return Response(status_code=204)
