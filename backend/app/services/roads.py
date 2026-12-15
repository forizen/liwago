"""Линия маршрута, длина и время в пути.

Два источника линии:
1. **Расчёт** (официальные маршруты; пользовательские без трека). Внешний роутер — OSRM, по умолчанию
   демо-сервер project-osrm.org: он просит не нагружать, поэтому считаем один раз на маршрут и храним в
   routes.road. Когда считать, решает отдача маршрута: если набор остановок (места, координаты, режимы
   участков) изменился — «подпись» в routes.road не совпала — API отдаёт прямые линии и в фоне ставит
   пересчёт. Так покрыто всё: новый маршрут, правка остановок, перенос места, сиды.
   Вручную: python -m scripts.roads (show / set-leg / recompute).
2. **Трек** (пользователь записал свою поездку в приложении): линия — его настоящая дорога,
   километры — по треку, время — по отметкам времени трека. Роутер не нужен.

Как ехать к остановке от предыдущей — route_stops.leg_mode:
  NULL (auto) — по дорогам; но если остановка дальше SNAP_LIMIT_M от дороги (дюны), участок — по песку;
  road        — всегда по дорогам;
  sand        — по песку: прямая или через точки трека route_stops.leg_via [[lat, lng], …], роутер не спрашиваем.
Время по песку — rules.routes.offroad_kmh. Участок по песку = нужен 4x4.

routes.road = {"sig", "source": "router"|"track", "path": [[lat, lng]…], "legs": [{"km", "min", "road"}],
               "total_min"?: из трека, "computed_at"}
           или {"sig", "failed_at"} — роутер не ответил; повтор не раньше чем через RETRY_AFTER.
legs[i] — участок к остановке i+1; road: true — по дорогам, false — по песку, null — неизвестно (трек).
"""

import asyncio
import hashlib
import logging
import math
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import Place, Route, RouteStop
from app.rules import get_rules
from app.timeutil import now_utc

log = logging.getLogger("liwago.roads")

SNAP_LIMIT_M = 300          # дальше от дороги — участок по песку
TRACK_STOP_LIMIT_KM = 1.0   # трек должен пройти не дальше километра от каждой остановки
TRACK_MAX_POINTS = 10_000
RETRY_AFTER = timedelta(hours=6)
MAX_POINTS = 2000           # потолок точек линии на маршрут (после упрощения)
_MIN_GAP_S = 1.1            # демо-сервер OSRM: не больше запроса в секунду
_TRACK_KMH = 50             # трек без отметок времени: средняя скорость для расчёта

_lock = asyncio.Lock()
_last_call = 0.0
_inflight: set[uuid.UUID] = set()
_tasks: set[asyncio.Task] = set()


class RoutingError(Exception):
    pass


class TrackError(ValueError):
    """Трек не подходит к маршруту: details — для ответа API."""

    def __init__(self, message: str, **details):
        super().__init__(message)
        self.details = details


@dataclass
class Stop:
    """Остановка, как её видит расчёт: место + как к нему ехать от предыдущей."""

    place: Place
    mode: str | None = None          # None (auto) | "road" | "sand"
    via: list | None = None          # точки трека по песку [[lat, lng], …]


def km_between(a, b) -> float:
    r = 6371.0
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def _line_km(points) -> float:
    return sum(km_between(a, b) for a, b in zip(points, points[1:]))


def signature(stops: list[Stop]) -> str:
    """Меняется, если поменялось что-то, от чего зависит линия: места, координаты, режимы, точки трека."""
    raw = ";".join(
        f"{s.place.id}:{s.place.lat:.5f},{s.place.lng:.5f}:{s.mode or ''}:"
        + ",".join(f"{p[0]:.5f}/{p[1]:.5f}" for p in (s.via or []))
        for s in stops
    )
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def dwell_min(place: Place) -> int:
    """Сколько времени проводят на остановке: своё у места или по категории (rules.toml)."""
    if place.visit_duration_min:
        return place.visit_duration_min
    r = get_rules().routes
    return r.dwell_min.get(place.category, r.dwell_default_min)


def round15(minutes: float) -> int:
    return max(15, int(round(minutes / 15)) * 15)


def total_minutes(road: dict, places: list[Place]) -> int:
    """Время маршрута: по треку — как ехал автор; иначе дорога + остановки. Округлено до 15 минут."""
    if road.get("total_min"):
        return round15(road["total_min"])
    return round15(sum(leg["min"] for leg in road["legs"]) + sum(dwell_min(p) for p in places))


def needs_4x4(road: dict | None, stops: list[Stop]) -> bool:
    """Нужен ли полный привод: есть участок по песку или место «только на 4x4»."""
    if any(s.place.requires_4x4 for s in stops):
        return True
    return bool(road) and any(leg.get("road") is False for leg in road["legs"])


def _simplify(points: list[list[float]], tol: float) -> list[list[float]]:
    """Дуглас — Пекер (в градусах; 0.0001° ≈ 11 м)."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        (ay, ax), (by, bx) = points[i][:2], points[j][:2]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        best, idx = 0.0, -1
        for k in range(i + 1, j):
            py, px = points[k][:2]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, idx = d, k
        if best > tol and idx > 0:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    return [p for p, k in zip(points, keep) if k]


def _finish(path: list[list[float]]) -> list[list[float]]:
    tol = 0.0001
    simple = _simplify(path, tol)
    while len(simple) > MAX_POINTS:
        tol *= 2
        simple = _simplify(path, tol)
    return [[round(p[0], 5), round(p[1], 5)] for p in simple]


# ── расчёт через роутер ──


async def fetch_leg(a, b) -> dict:
    """Один участок у роутера → {"km", "min", "path": [[lat, lng]…], "snap_m": [a, b]}. Тесты подменяют эту функцию."""
    import httpx

    global _last_call
    base = get_settings().routing_url.rstrip("/")
    url = f"{base}/route/v1/driving/{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}"
    async with _lock:
        wait = _MIN_GAP_S - (time.monotonic() - _last_call)
        if wait > 0:
            await asyncio.sleep(wait)
        try:
            async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "LiwaGo/1.1 (route geometry; cached)"}) as client:
                resp = await client.get(url, params={"overview": "full", "geometries": "geojson", "steps": "false"})
        except httpx.HTTPError as e:
            raise RoutingError(str(e)) from e
        finally:
            _last_call = time.monotonic()
    if resp.status_code != 200:
        raise RoutingError(f"HTTP {resp.status_code}")
    data = resp.json()
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RoutingError(data.get("code") or "no route")
    route = data["routes"][0]
    return {
        "km": route["distance"] / 1000,
        "min": route["duration"] / 60,
        "path": [[lat, lng] for lng, lat in route["geometry"]["coordinates"]],
        "snap_m": [w.get("distance", 0) for w in data.get("waypoints", [])],
    }


async def compute(stops: list[Stop]) -> dict:
    """Линия и участки через роутер. Бросает RoutingError, если роутер не ответил."""
    offroad_kmh = get_rules().routes.offroad_kmh
    first = stops[0].place
    path: list[list[float]] = [[first.lat, first.lng]]
    legs = []

    def sand(a, b, via) -> None:
        line = [list(a)] + [list(p[:2]) for p in (via or [])] + [list(b)]
        km = _line_km(line)
        legs.append({"km": round(km, 2), "min": round(km / offroad_kmh * 60, 1), "road": False})
        path.extend(line[1:])

    for prev, stop in zip(stops, stops[1:]):
        a, b = (prev.place.lat, prev.place.lng), (stop.place.lat, stop.place.lng)
        if stop.mode == "sand":
            sand(a, b, stop.via)
            continue
        leg = await fetch_leg(a, b)
        if stop.mode != "road" and max(leg["snap_m"] or [0]) > SNAP_LIMIT_M:
            sand(a, b, None)  # до дороги далеко — дюны: не тянем крюк по дорогам
            continue
        legs.append({"km": round(leg["km"], 2), "min": round(leg["min"], 1), "road": True})
        path += leg["path"] + [[b[0], b[1]]]
    return {"source": "router", "path": _finish(path), "legs": legs}


# ── трек пользователя ──


def from_track(stops: list[Stop], track: list[list[float]]) -> dict:
    """Линия из записанной поездки. track — [[lat, lng], …] или [[lat, lng, unix_сек], …] по порядку.
    Трек должен пройти рядом с каждой остановкой в порядке маршрута. Бросает TrackError."""
    if not 2 <= len(track) <= TRACK_MAX_POINTS:
        raise TrackError(f"A track needs 2–{TRACK_MAX_POINTS} points", max_points=TRACK_MAX_POINTS)
    timed = all(len(p) >= 3 for p in track)
    if timed and any(b[2] < a[2] for a, b in zip(track, track[1:])):
        raise TrackError("Track timestamps must not go back")
    # Ближайшая точка трека к каждой остановке — не раньше, чем к предыдущей (порядок маршрута).
    idx, start = [], 0
    for n, s in enumerate(stops, 1):
        target = (s.place.lat, s.place.lng)
        best = min(range(start, len(track)), key=lambda i: km_between(track[i], target))
        if km_between(track[best], target) > TRACK_STOP_LIMIT_KM:
            raise TrackError("The track does not pass this stop", stop_position=n, limit_km=TRACK_STOP_LIMIT_KM)
        idx.append(best)
        start = best
    legs = []
    for i, j in zip(idx, idx[1:]):
        seg = track[i:j + 1]
        km = _line_km(seg)
        minutes = (track[j][2] - track[i][2]) / 60 if timed else km / _TRACK_KMH * 60
        legs.append({"km": round(km, 2), "min": round(minutes, 1), "road": None})
    out = {"source": "track", "path": _finish([p[:2] for p in track[idx[0]:idx[-1] + 1]]), "legs": legs}
    if timed:
        out["total_min"] = round((track[idx[-1]][2] - track[idx[0]][2]) / 60, 1)
    return out


def parse_gpx(data: bytes) -> list[list[float]]:
    """GPX (Strava, OsmAnd, Gaia, Wikiloc…) → [[lat, lng, unix_сек?], …]: точки трека (trkpt) или маршрута (rtept)."""
    import xml.etree.ElementTree as ET

    if b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        raise TrackError("GPX with DOCTYPE/ENTITY is not accepted")
    try:
        root = ET.fromstring(data)
    except ET.ParseError as e:
        raise TrackError("Not a GPX file") from e
    pts = [el for el in root.iter() if el.tag.rsplit("}", 1)[-1] in ("trkpt", "rtept")]
    out = []
    for el in pts:
        try:
            p = [float(el.attrib["lat"]), float(el.attrib["lon"])]
        except (KeyError, ValueError) as e:
            raise TrackError("A GPX point has no lat/lon") from e
        t = next((c.text for c in el if c.tag.rsplit("}", 1)[-1] == "time" and c.text), None)
        if t:
            try:
                p.append(datetime.fromisoformat(t.strip().replace("Z", "+00:00")).timestamp())
            except ValueError:
                pass
        out.append(p)
    if any(len(p) == 2 for p in out):
        out = [p[:2] for p in out]  # время не у всех точек — не используем вовсе
    if len(out) > TRACK_MAX_POINTS:  # длинный трек — равномерно прорежаем
        step = len(out) / TRACK_MAX_POINTS
        out = [out[int(i * step)] for i in range(TRACK_MAX_POINTS - 1)] + [out[-1]]
    return out


# ── хранение ──


async def stops_of(db: AsyncSession, route_id: uuid.UUID) -> list[Stop]:
    """Опубликованные места маршрута по порядку — как их видит API."""
    rows = (await db.execute(
        select(Place, RouteStop.leg_mode, RouteStop.leg_via).join(RouteStop, RouteStop.place_id == Place.id)
        .where(RouteStop.route_id == route_id, Place.status == "published").order_by(RouteStop.position)
    )).all()
    return [Stop(p, m, v) for p, m, v in rows]


def current(road: dict | None, stops: list[Stop]) -> dict | None:
    """Сохранённый расчёт, если он про эти же остановки и удался; иначе None."""
    if not road or "legs" not in road or len(stops) < 2:
        return None
    if road.get("sig") != signature(stops):
        return None
    return road


def needs_refresh(road: dict | None, stops: list[Stop]) -> bool:
    if len(stops) < 2 or not get_settings().routing_url:
        return False
    if current(road, stops):
        return False
    if road and road.get("failed_at") and road.get("sig") == signature(stops):
        return now_utc() - datetime.fromisoformat(road["failed_at"]) > RETRY_AFTER
    return True


async def save_track(db: AsyncSession, route: Route, track: list[list[float]]) -> None:
    """Записать трек пользователя как линию маршрута (не коммитит). Бросает TrackError."""
    await db.flush()
    stops = await stops_of(db, route.id)
    if len(stops) < 2:
        raise TrackError("A route needs at least two published stops")
    route.road = {"sig": signature(stops), **from_track(stops, track), "computed_at": now_utc().isoformat()}


async def refresh(db: AsyncSession, route: Route) -> bool:
    """Пересчитать через роутер и сохранить (коммитит). True — расчёт готов."""
    stops = await stops_of(db, route.id)
    sig = signature(stops)
    if len(stops) < 2:
        route.road = None
        await db.commit()
        return False
    try:
        result = await compute(stops)
    except (RoutingError, KeyError, ValueError) as e:
        log.warning("routing failed for route %s: %s", route.id, e)
        route.road = {"sig": sig, "failed_at": now_utc().isoformat()}
        await db.commit()
        return False
    route.road = {"sig": sig, **result, "computed_at": now_utc().isoformat()}
    await db.commit()
    return True


def schedule(route_ids: list[uuid.UUID]) -> None:
    """Пересчитать в фоне (не задерживая ответ). Повторный вызов для того же маршрута — пропускается."""
    for rid in route_ids:
        if rid in _inflight:
            continue
        _inflight.add(rid)
        task = asyncio.create_task(_refresh_in_background(rid))
        _tasks.add(task)
        task.add_done_callback(_tasks.discard)


async def _refresh_in_background(route_id: uuid.UUID) -> None:
    from app import cache, db

    try:
        async with db.sessionmaker()() as s:
            route = await s.get(Route, route_id)
            if route is not None:
                await refresh(s, route)
                cache.invalidate("routes")
    except Exception:  # фоновая задача не должна ронять сервер
        log.exception("background routing failed for route %s", route_id)
    finally:
        _inflight.discard(route_id)
