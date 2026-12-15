"""Админы назначаются ТОЛЬКО отсюда — командой на сервере. В API такой возможности нет специально:
взломанный аккаунт админа не сможет создать себе подручных или вернуть доступ после удаления.

    uv run python -m scripts.admin list
    uv run python -m scripts.admin add <user_id> --name "Mona" [--telegram 123456]
    uv run python -m scripts.admin remove <user_id>
    uv run python -m scripts.admin add-dev --name "Mona"   # только AUTH_MODE=dev: тестовый сервер без Supabase

user_id — из GET /api/v1/me (человек должен хоть раз войти в приложение через Google).
add-dev создаёт админа с длинным случайным dev-токеном и печатает его ОДИН раз: на тестовом сервере с
AUTH_MODE=dev токен dev:<имя> может прислать любой, поэтому имя должно быть неугадываемым (не dev:moderator).

Перед первым входом в админку человек включает второй фактор (MFA) — см. ADMIN.md.
"""

import argparse
import asyncio
import secrets
import uuid

from sqlalchemy import delete, select

from app import db
from app.config import get_settings
from app.models import Profile, StaffMember
from app.services import audit


async def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    a = sub.add_parser("add")
    a.add_argument("user_id", type=uuid.UUID)
    a.add_argument("--name", default="")
    a.add_argument("--telegram", type=int)
    d = sub.add_parser("add-dev")
    d.add_argument("--name", default="Admin")
    r = sub.add_parser("remove")
    r.add_argument("user_id", type=uuid.UUID)
    args = ap.parse_args()

    engine = db.configure()
    async with db.sessionmaker()() as s:
        if args.cmd == "list":
            rows = (await s.execute(select(StaffMember, Profile.display_name).join(Profile, Profile.id == StaffMember.user_id))).all()
            for m, name in rows:
                print(f"{m.user_id}  {m.role}  {m.name or name}  tg={m.telegram_id or '-'}  since {m.created_at:%Y-%m-%d}")
            print(f"{len(rows)} admin(s)")
        elif args.cmd == "add":
            if await s.get(Profile, args.user_id) is None:
                raise SystemExit("Нет такого пользователя: пусть сначала войдёт в приложение (через Google) и пришлёт id из «Профиля»")
            m = await s.get(StaffMember, args.user_id) or StaffMember(user_id=args.user_id)
            m.role, m.name, m.telegram_id = "admin", args.name, args.telegram
            s.add(m)
            audit.log(s, None, "staff.add", "user", args.user_id, "server-cli", name=args.name)
            await s.commit()
            print(f"{args.user_id} — админ")
        elif args.cmd == "add-dev":
            if get_settings().auth_mode != "dev":
                raise SystemExit("add-dev — только для AUTH_MODE=dev. С Supabase используйте add <user_id>")
            token = "dev:adm-" + secrets.token_urlsafe(24)
            uid = uuid.uuid5(uuid.NAMESPACE_URL, "liwago-dev/" + token[4:])  # так же, как app/auth.py читает dev-токен
            s.add(Profile(id=uid, display_name=(args.name or "Admin")[:40]))
            s.add(StaffMember(user_id=uid, role="admin", name=args.name))
            audit.log(s, None, "staff.add", "user", uid, "server-cli", name=args.name, dev=True)
            await s.commit()
            print(f"{uid} — админ. Токен для /panel/ (показывается один раз, храните как пароль):")
            print(token)
        else:
            res = await s.execute(delete(StaffMember).where(StaffMember.user_id == args.user_id))
            audit.log(s, None, "staff.remove", "user", args.user_id, "server-cli")
            await s.commit()
            print("Удалён" if res.rowcount else "Не был админом")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
