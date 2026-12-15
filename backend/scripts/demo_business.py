"""Демо-данные для бизнес-кабинета: владелец, кассир и два месяца покупок гостей в одном бизнесе.

    uv run python -m scripts.demo_business                     # Oasis Date Cafe, владелец dev:alice
    uv run python -m scripts.demo_business --slug sadu-weaving-workshop --owner dev:bob

Идемпотентно: каждый запуск удаляет прошлые демо-чеки и демо-скидки этого бизнеса и создаёт их заново
(фиксированный random seed — цифры одни и те же). Только для тестового сервера: гости ненастоящие.
Ещё ставит этому бизнесу скидки 5% с уровня 2 и 10% с уровня 4, чтобы демо-игрок со своим QR получал скидку.
"""

import argparse
import asyncio
import hashlib
import random
import uuid
from datetime import timedelta

from sqlalchemy import delete, select

from app import db
from app.models import (
    Business,
    BusinessEvent,
    BusinessMember,
    DiscountTier,
    DiscountUse,
    Place,
    Profile,
    Receipt,
)
from app.timeutil import now_utc

GUESTS = ["Maya", "Omar", "Lena", "Yusuf", "Hana", "Tom", "Aisha", "Igor", "Noor", "Sam", "Fatima", "Leo", "Sara", "Ravi",
          "Mariam", "Ken", "Zara", "Ali", "Emma", "Khalid", "Anya", "Hamad", "Lucas", "Reem", "Jon", "Salma", "Ivan", "Dana",
          "Ahmed", "Mila", "Faisal", "Chloe", "Tariq", "Nina", "Saeed", "Iris", "Rashid", "Eva", "Majid", "Kira"]
SOURCES = [("app_map", 34), ("app_route", 22), ("walk_in", 14), ("app_ranking", 10), ("already_knew", 9),
           ("app_reward", 6), ("other", 5)]
MENU = [("Karak tea", 6), ("Arabic coffee", 9), ("Luqaimat", 14), ("Date cake", 18), ("Saffron latte", 16),
        ("Camel milk shake", 22), ("Dates box", 35)]
TIERS = [(1500, 5, "5% from Level 2"), (8000, 10, "10% from Level 4")]


def dev_id(token: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, "liwago-dev/" + token.split(":", 1)[1])


async def ensure_profile(s, token: str, name: str) -> uuid.UUID:
    uid = dev_id(token)
    if await s.get(Profile, uid) is None:
        s.add(Profile(id=uid, display_name=name))
    return uid


async def main(slug: str, owner: str, cashier: str, days: int) -> None:
    rnd = random.Random(f"liwago-demo-{slug}")
    async with db.sessionmaker()() as s:
        b = await s.scalar(select(Business).join(Place, Place.id == Business.place_id).where(Place.slug == slug))
        if b is None:
            raise SystemExit(f"no business for place {slug}")

        owner_id = await ensure_profile(s, owner, owner.split(":", 1)[1].capitalize())
        cashier_id = await ensure_profile(s, cashier, "Sara (till)")
        for uid, role in ((owner_id, "owner"), (cashier_id, "cashier")):
            m = await s.get(BusinessMember, (b.id, uid))
            if m is None:
                s.add(BusinessMember(business_id=b.id, user_id=uid, role=role))
            else:
                m.role = role
        guests = [await ensure_profile(s, f"dev:demo-guest-{i:02d}", n) for i, n in enumerate(GUESTS, 1)]
        await s.flush()

        await s.execute(delete(Receipt).where(Receipt.business_id == b.id, Receipt.extractor == "demo"))
        await s.execute(delete(DiscountUse).where(DiscountUse.business_id == b.id, DiscountUse.customer_id.in_(guests)))
        await s.execute(delete(BusinessEvent).where(BusinessEvent.business_id == b.id,
                                                    BusinessEvent.kind == "discount_applied",
                                                    BusinessEvent.actor_id == cashier_id))
        await s.execute(delete(DiscountTier).where(DiscountTier.business_id == b.id))
        for min_xp, percent, title in TIERS:
            s.add(DiscountTier(business_id=b.id, min_xp=min_xp, percent=percent, title_en=title))

        now = now_utc()
        weights = [w for _, w in SOURCES]
        n = 0
        for day in range(days, 0, -1):
            # busier towards today: the festival is coming
            for _ in range(rnd.choices([2, 3, 4, 5, 6, 7], weights=[2, 4, 4, 3, 1 + (days - day) // 15, 1 + (days - day) // 20])[0]):
                n += 1
                at = (now - timedelta(days=day)).replace(hour=rnd.randint(8, 21), minute=rnd.randint(0, 59), second=0, microsecond=0)
                guest = rnd.choice(guests)
                picks = rnd.sample(MENU, rnd.randint(1, 3))
                items = [{"name": name, "quantity": rnd.randint(1, 2), "price": price} for name, price in picks]
                total = sum(i["quantity"] * i["price"] for i in items)
                number = f"DEMO-{slug[:4].upper()}-{n:05d}"
                s.add(Receipt(
                    user_id=guest, business_id=b.id, status="verified", receipt_number=number,
                    receipt_key=number.replace("-", ""), receipt_digits=f"9{n:05d}", amount_fils=total * 100,
                    purchased_at=at, merchant_name="Demo", items=items,
                    image_sha256=hashlib.sha256(f"{slug}-{number}".encode()).digest(), extractor="demo",
                    discovery_source=rnd.choices([src for src, _ in SOURCES], weights=weights)[0] if rnd.random() < 0.85 else None,
                    created_at=at,
                ))
                if rnd.random() < 0.45:
                    percent = rnd.choice([5, 5, 10])
                    bill = total * 100 if rnd.random() < 0.7 else None
                    off = round(bill * percent / 100) if bill else None
                    s.add(DiscountUse(business_id=b.id, customer_id=guest, actor_id=cashier_id, percent=percent,
                                      bill_fils=bill, discount_fils=off, created_at=at))
                    data = {"percent": percent}
                    if bill:
                        data.update(bill_aed=bill / 100, discount_aed=off / 100)
                    s.add(BusinessEvent(business_id=b.id, kind="discount_applied", actor_id=cashier_id, data=data, created_at=at))
        await s.commit()
        print(f"OK: {slug}: {n} demo receipts over {days} days, owner {owner}, cashier {cashier}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--slug", default="oasis-date-cafe")
    p.add_argument("--owner", default="dev:alice")
    p.add_argument("--cashier", default="dev:cafe-cashier")
    p.add_argument("--days", type=int, default=60)
    a = p.parse_args()
    asyncio.run(main(a.slug, a.owner, a.cashier, a.days))
