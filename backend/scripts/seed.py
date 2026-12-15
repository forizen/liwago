"""Наполнение БД демо-контентом. Идемпотентно: можно запускать сколько угодно раз.

    uv run python -m scripts.seed
"""

import asyncio
import json
import uuid
from datetime import datetime
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import db
from app.config import get_settings
from app.models import (
    Base,
    Business,
    Challenge,
    DiscountTier,
    Place,
    Profile,
    Reward,
    Route,
    RouteStop,
    Season,
    StaffMember,
)
from app.services.security import code_hmac

CONTENT = Path(__file__).resolve().parent.parent / "seed" / "content.json"


def _dt(v):
    return datetime.fromisoformat(v) if v else None


def _dev_user_id(token: str) -> uuid.UUID:
    name = token.split(":", 1)[1]
    return uuid.uuid5(uuid.NAMESPACE_URL, "liwago-dev/" + name)


async def _upsert(s: AsyncSession, model, key: dict, values: dict):
    obj = await s.scalar(select(model).filter_by(**key))
    if obj is None:
        obj = model(**key, **values)
        s.add(obj)
    else:
        for k, v in values.items():
            setattr(obj, k, v)
    await s.flush()
    return obj


async def seed(session: AsyncSession, data: dict) -> dict:
    s = session
    for se in data["seasons"]:
        await _upsert(s, Season, {"code": se["code"]}, {k: _dt(se[k]) if k.endswith("_at") else se[k] for k in se if k != "code"})

    places: dict[str, Place] = {}
    businesses: dict[str, Business] = {}
    for p in data["places"]:
        p = dict(p)
        biz, qr = p.pop("business", None), p.pop("qr_code", None)
        p["qr_secret_hash"] = code_hmac(qr) if qr else None
        place = await _upsert(s, Place, {"slug": p.pop("slug")}, p)
        places[place.slug] = place
        if biz:
            tiers = biz.pop("discount_tiers", [])
            b = await _upsert(s, Business, {"place_id": place.id}, biz)
            businesses[place.slug] = b
            await s.execute(delete(DiscountTier).where(DiscountTier.business_id == b.id))
            for t in tiers:
                s.add(DiscountTier(business_id=b.id, **t))

    routes: dict[str, Route] = {}
    for r in data["routes"]:
        r = dict(r)
        stops = r.pop("stops")
        r.pop("is_official", None)
        # Ищем только среди официальных: иначе пользовательский маршрут с тем же названием стал бы «официальным»
        route = await _upsert(s, Route, {"title_en": r.pop("title_en"), "is_official": True, "author_id": None}, {**r, "status": "published"})
        routes[route.title_en] = route
        await s.execute(delete(RouteStop).where(RouteStop.route_id == route.id))
        for i, slug in enumerate(stops, 1):
            s.add(RouteStop(route_id=route.id, position=i, place_id=places[slug].id))
    await s.flush()

    challenges: dict[str, Challenge] = {}
    for c in data["challenges"]:
        c = dict(c)
        reqs = []
        for req in c.pop("requirements"):
            req = dict(req)
            if "route" in req:  # «пройти все точки маршрута» → список мест
                route = routes[req.pop("route")]
                req["place_ids"] = [str(x) for x in (await s.scalars(select(RouteStop.place_id).where(RouteStop.route_id == route.id))).all()]
            reqs.append(req)
        code = c.pop("code")
        challenges[code] = await _upsert(s, Challenge, {"code": code}, {**c, "requirements": reqs})

    for rw in data["rewards"]:
        rw = dict(rw)
        ch, biz = rw.pop("unlock_challenge", None), rw.pop("business", None)
        rw["unlock_challenge_id"] = challenges[ch].id if ch else None
        rw["business_id"] = businesses[biz].id if biz else None
        for k in ("claimable_from", "claimable_until", "redeemable_from", "redeemable_until"):
            rw[k] = _dt(rw.get(k))
        await _upsert(s, Reward, {"code": rw.pop("code")}, rw)

    for u in data["users"]:
        uid = _dev_user_id(u["dev_token"])
        await _upsert(s, Profile, {"id": uid}, {"display_name": u["display_name"]})
        # Демо-админ — только в dev-режиме (там токен dev:<имя> и так открыт всем). На проде админов
        # назначают командой: uv run python -m scripts.admin add <user_id>
        # Только по явному SEED_DEMO_ADMIN=true (локально) или в тестах: на общем тестовом сервере с AUTH_MODE=dev
        # любой мог бы прислать «Bearer dev:moderator» и стать админом.
        st = get_settings()
        if u.get("admin") and st.auth_mode == "dev" and (st.env == "test" or st.seed_demo_admin):
            await _upsert(s, StaffMember, {"user_id": uid}, {"role": "admin", "name": u["display_name"]})

    await s.commit()
    return {"places": places, "businesses": businesses, "routes": routes, "challenges": challenges}


async def main():
    engine = db.configure()
    async with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            await conn.run_sync(Base.metadata.create_all)
    data = json.loads(CONTENT.read_text(encoding="utf-8"))
    async with db.sessionmaker()() as session:
        res = await seed(session, data)
    print(f"Seeded: {len(res['places'])} places, {len(res['businesses'])} businesses, "
          f"{len(res['routes'])} routes, {len(res['challenges'])} challenges")
    print("QR codes (dev):", {p["slug"]: p["qr_code"] for p in data["places"] if p.get("qr_code")})
    print("Dev tokens:", [u["dev_token"] for u in data["users"]], "+ any 'dev:<name>' / 'dev-anon:<name>'")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
