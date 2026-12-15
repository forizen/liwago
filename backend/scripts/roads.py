"""Маршруты: линия по дорогам / по песку / по GPS-треку, километры, время, 4x4.

    python -m scripts.roads list                              # все маршруты: статус расчёта, км, время, 4x4
    python -m scripts.roads show "Liwa Fort"                  # участки: км, минуты, по дороге или по песку
    python -m scripts.roads recompute                         # посчитать всё, что ещё не посчитано (после сида/выкладки)
    python -m scripts.roads recompute --all                   # пересчитать все опубликованные (кроме записанных треков)
    python -m scripts.roads recompute "Liwa Fort"             # пересчитать один
    python -m scripts.roads set-leg "Liwa Fort" 3 sand        # к 3-й остановке — по песку, прямой
    python -m scripts.roads set-leg "Liwa Fort" 3 sand --via "23.10,53.70;23.08,53.74"   # по песку через точки трека
    python -m scripts.roads set-leg "Liwa Fort" 3 road        # всегда по дороге (auto — решать самому)
    python -m scripts.roads track "Liwa Fort" ride.gpx        # линия = записанная поездка (GPX)

Маршрут — по началу id или по части названия. Остановки нумеруются с 1, как в приложении.
Роутер — ROUTING_URL (по умолчанию демо-сервер OSRM, ~1 запрос в секунду). Без скрипта API досчитает
маршрут сам в фоне при первом просмотре; скрипт нужен, чтобы посмотреть результат и поправить участки.
"""

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy import select

from app import cache, db
from app.config import get_settings
from app.models import Route, RouteStop
from app.services import roads


def _out(text: str) -> None:
    sys.stdout.buffer.write((text + "\n").encode("utf-8"))


async def _find(s, query: str) -> Route:
    routes = (await s.scalars(select(Route).where(Route.status != "archived"))).all()
    hits = [r for r in routes if str(r.id).startswith(query.lower())] or [r for r in routes if query.lower() in r.title_en.lower()]
    if len(hits) != 1:
        names = ", ".join(r.title_en for r in hits) or "ничего"
        raise SystemExit(f"Маршрут «{query}»: найдено {len(hits)} ({names}). Уточните название или id.")
    return hits[0]


def _status(road: dict | None, stops) -> str:
    if roads.current(road, stops):
        return "трек" if road.get("source") == "track" else "готов"
    if road and road.get("failed_at"):
        return "ошибка роутера"
    return "не посчитан"


async def cmd_list(s, _args) -> None:
    for r in (await s.scalars(select(Route).where(Route.status != "archived").order_by(Route.is_official.desc(), Route.title_en))).all():
        stops = await roads.stops_of(s, r.id)
        road = roads.current(r.road, stops)
        km = f"{sum(leg['km'] for leg in road['legs']):.1f} км" if road else "—"
        mins = roads.total_minutes(road, [x.place for x in stops]) if road else r.estimated_duration_min
        need = "4x4" if r.requires_4x4 or roads.needs_4x4(road, stops) else ""
        kind = "офиц." if r.is_official else "польз."
        _out(f"{str(r.id)[:8]}  {kind:6} {r.status:10} {r.title_en[:32]:32} {len(stops):2} ост.  {_status(r.road, stops):14} {km:>9}  "
             f"{(str(mins) + ' мин') if mins else '—':>8}  {need}")


async def cmd_show(s, args) -> None:
    r = await _find(s, args.route)
    stops = await roads.stops_of(s, r.id)
    road = roads.current(r.road, stops)
    _out(f"{r.title_en}  ({r.id})  расчёт: {_status(r.road, stops)}")
    for i, st in enumerate(stops):
        leg = road["legs"][i - 1] if road and i > 0 else None
        how = {True: "по дороге", False: "по песку", None: "по треку"}[leg["road"]] if leg else ""
        mode = f"[{st.mode}]" if st.mode else ("" if i == 0 else "[auto]")
        via = f" через {len(st.via)} точек" if st.via else ""
        legtxt = f"{leg['km']:7.1f} км {leg['min']:6.0f} мин  {how}" if leg else " " * 31
        _out(f"{i + 1:2}. {legtxt}  {mode:7}{via}  {st.place.name_en}  (+{roads.dwell_min(st.place)} мин на месте"
             f"{', 4x4' if st.place.requires_4x4 else ''})")
    if road:
        need = r.requires_4x4 or roads.needs_4x4(road, stops)
        _out(f"Итого: {sum(leg['km'] for leg in road['legs']):.1f} км, {roads.total_minutes(road, [x.place for x in stops])} мин"
             f" с остановками{', нужен 4x4' if need else ''}")


async def _refresh(s, r: Route) -> None:
    ok = await roads.refresh(s, r)
    _out(f"{'ok    ' if ok else 'ОШИБКА'}  {r.title_en}")


async def cmd_recompute(s, args) -> None:
    if not get_settings().routing_url:
        raise SystemExit("ROUTING_URL пуст — считать нечем")
    if args.route:
        await _refresh(s, await _find(s, args.route))
        return
    done = 0
    for r in (await s.scalars(select(Route).where(Route.status == "published").order_by(Route.created_at))).all():
        stops = await roads.stops_of(s, r.id)
        road = roads.current(r.road, stops)
        if len(stops) < 2 or (road and (not args.all or road.get("source") == "track")):
            continue  # записанный трек не перетираем расчётом
        await _refresh(s, r)
        done += 1
    _out(f"посчитано маршрутов: {done}")


async def cmd_set_leg(s, args) -> None:
    r = await _find(s, args.route)
    rows = (await s.scalars(select(RouteStop).where(RouteStop.route_id == r.id).order_by(RouteStop.position))).all()
    if not 2 <= args.stop <= len(rows):
        raise SystemExit(f"Остановка: от 2 до {len(rows)} (у первой нет участка перед ней)")
    via = None
    if args.via:
        if args.mode != "sand":
            raise SystemExit("--via — только для sand")
        try:
            via = [[float(x) for x in pair.split(",")] for pair in args.via.split(";") if pair.strip()]
        except ValueError:
            raise SystemExit('--via: "lat,lng;lat,lng"') from None
    stop = rows[args.stop - 1]
    stop.leg_mode, stop.leg_via = (None if args.mode == "auto" else args.mode), via
    await s.commit()
    if get_settings().routing_url:
        await _refresh(s, r)
    await cmd_show(s, args)


async def cmd_track(s, args) -> None:
    r = await _find(s, args.route)
    try:
        track = roads.parse_gpx(Path(args.file).read_bytes())
        await roads.save_track(s, r, track)
    except roads.TrackError as e:
        raise SystemExit(f"Трек не подходит: {e} {e.details or ''}") from None
    await s.commit()
    _out(f"Трек записан: {len(track)} точек")
    await cmd_show(s, args)


async def main() -> None:
    ap = argparse.ArgumentParser(description="Маршруты: дороги, песок, треки")
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("list")
    p = sub.add_parser("show")
    p.add_argument("route")
    p = sub.add_parser("recompute")
    p.add_argument("route", nargs="?")
    p.add_argument("--all", action="store_true")
    p = sub.add_parser("set-leg")
    p.add_argument("route")
    p.add_argument("stop", type=int)
    p.add_argument("mode", choices=["auto", "road", "sand"])
    p.add_argument("--via")
    p = sub.add_parser("track")
    p.add_argument("route")
    p.add_argument("file")
    args = ap.parse_args()
    cmd = {"list": cmd_list, "show": cmd_show, "recompute": cmd_recompute, "set-leg": cmd_set_leg, "track": cmd_track}.get(args.cmd or "recompute")
    if args.cmd is None:
        args.route, args.all = None, False
    engine = db.configure()
    async with db.sessionmaker()() as s:
        await cmd(s, args)
    cache.invalidate("routes")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
