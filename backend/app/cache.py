"""Кэш публичных ответов (места, маршруты, топ, сезон) на несколько секунд.

Зачем: на фестивале тысячи людей одновременно открывают карту — без кэша каждый открытый экран
это запросы в БД. С кэшем — один запрос раз в ttl_seconds. Ответы с личными полями (me)
не кэшируются целиком. Звезда сбрасывает кэш топа и списков, так что свой голос видно сразу.
В памяти процесса; при нескольких инстансах — Redis (интерфейс тот же).
"""

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Any

from app.rules import get_rules

_data: dict[str, tuple[float, Any]] = {}
_locks: dict[str, asyncio.Lock] = {}
MAX_ENTRIES = 2000  # ключей немного (списки, топ по периодам); больше — значит кто-то перебирает параметры


def _sweep() -> None:
    now = time.monotonic()
    for k in [k for k, (exp, _) in _data.items() if exp <= now]:
        _data.pop(k, None)
    while len(_data) >= MAX_ENTRIES:  # всё ещё много живых — выкидываем самые старые
        _data.pop(next(iter(_data)))


async def get_or_set(key: str, factory: Callable[[], Awaitable[Any]]) -> Any:
    ttl = get_rules().cache.ttl_seconds
    if ttl <= 0:
        return await factory()
    hit = _data.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    lock = _locks.setdefault(key, asyncio.Lock())
    try:
        async with lock:  # 1000 одновременных промахов → один запрос в БД, а не 1000
            hit = _data.get(key)
            if hit and hit[0] > time.monotonic():
                return hit[1]
            value = await factory()
            if len(_data) >= MAX_ENTRIES:
                _sweep()
            _data[key] = (time.monotonic() + ttl, value)
            return value
    finally:
        if not lock.locked() and _locks.get(key) is lock:
            del _locks[key]  # замок нужен только пока идёт заполнение — не копим их


def invalidate(*prefixes: str) -> None:
    for k in [k for k in _data if k.startswith(prefixes)]:
        _data.pop(k, None)


def clear() -> None:
    _data.clear()
    _locks.clear()
