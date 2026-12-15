"""ORM-модели — единственный источник правды о схеме БД.

DDL для PostgreSQL генерируется из них: `uv run python -m scripts.dump_schema > db/schema.sql`.
Модели переносимы между PostgreSQL (прод) и SQLite (локальная разработка и тесты).

Принципы (backend-design/README.md §1):
  * всё, что «не больше одного раза», — UNIQUE в БД, а не только проверка в коде;
  * деньги — целые филсы; время — UTC (timestamptz);
  * перечисления — String + CHECK, а не ENUM.
"""

import uuid
from datetime import UTC, date, datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    SmallInteger,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.timeutil import now_utc


class UTCDateTime(TypeDecorator):
    """timestamptz, который всегда возвращает aware-datetime в UTC (SQLite теряет таймзону)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime is not allowed; use timezone-aware UTC")
        return value.astimezone(UTC)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


JSONType = JSON().with_variant(JSONB(), "postgresql")

NAMING = {
    "ix": "%(table_name)s_%(column_0_N_name)s_idx",
    "uq": "%(table_name)s_%(column_0_N_name)s_key",
    "ck": "%(table_name)s_%(constraint_name)s_chk",
    "fk": "%(table_name)s_%(column_0_name)s_fkey",
    "pk": "%(table_name)s_pkey",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


def _id() -> Mapped[uuid.UUID]:
    return mapped_column(Uuid, primary_key=True, default=uuid.uuid4)


def _created() -> Mapped[datetime]:
    return mapped_column(UTCDateTime, default=now_utc, nullable=False)


def _in(col: str, values: tuple[str, ...]) -> str:
    return f"{col} IN ({', '.join(repr(v) for v in values)})"


CATEGORIES = ("attraction", "viewpoint", "camping", "cafe", "restaurant", "workshop", "shop", "activity", "heritage")
RARITIES = ("common", "rare", "legendary")
# Значок места на карте (рисунок на фронте). NULL — фронт берёт иконку по категории.
PARTNER_COLORS = ("saffron", "lagoon", "rose", "indigo", "emerald")  # палитра подписи партнёра на карте
MAP_ICONS = ("fort", "tower", "dune", "oasis", "beach", "museum", "mosque", "camels", "cafe", "market", "park")
# Удобства на месте (места.facilities — список из этих кодов).
FACILITIES = ("parking", "toilets", "shade", "mosque", "fuel", "food", "water")
ACCESS_STATUSES = ("open", "seasonal", "restricted", "closed")
XP_REASONS = (
    "place_first_visit",        # source_id = places.id
    "place_qr_bonus",           # source_id = places.id — скан QR-таблички на месте
    "business_first_purchase",  # source_id = businesses.id
    "return_purchase",          # source_id = businesses.id — первая покупка у бизнеса после фестиваля
    "purchase",                 # source_id = receipts.id — XP за сумму чека (каждая покупка)
    "challenge_completed",      # source_id = challenges.id
    "admin_adjustment",         # source_id = случайный uuid
)


# ───────────────────────────── Пользователи и сезоны ─────────────────────────────

class Profile(Base):
    """Профиль. Email и вход — в Supabase Auth; id = claim `sub` из JWT. Роли — staff_members, баны — bans."""

    __tablename__ = "profiles"
    __table_args__ = (CheckConstraint(_in("locale", ("en", "ar")), name="locale"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    display_name: Mapped[str] = mapped_column(String(40), nullable=False)
    locale: Mapped[str] = mapped_column(String(2), default="en", nullable=False)
    home_country: Mapped[str | None] = mapped_column(String(2))
    offers_opt_in: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Согласие с политикой конфиденциальности (версия из rules.toml [privacy]) и подтверждение возраста.
    consent_version: Mapped[str | None] = mapped_column(String(20))
    consented_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Аватарка. avatar_url — одобренная, её видят все (media/public/avatars). Новая загрузка сначала
    # лежит в закрытой media/pending/avatars: её видит только сам игрок, пока админ не одобрит.
    avatar_url: Mapped[str | None] = mapped_column(Text)
    avatar_pending_path: Mapped[str | None] = mapped_column(Text)
    avatar_pending_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Код для добавления в друзья (6 символов без похожих букв; показывается как LIWA-XXXXXX).
    # Выдаётся при первом обращении к /me/friend-code; можно перевыпустить.
    friend_code: Mapped[str | None] = mapped_column(String(6), unique=True)
    created_at: Mapped[datetime] = _created()


class Season(Base):
    """Туристический сезон с датами фестиваля: нужен, чтобы считать покупки «после фестиваля»."""

    __tablename__ = "seasons"
    __table_args__ = (
        CheckConstraint(
            "starts_at <= festival_starts_at AND festival_starts_at < festival_ends_at "
            "AND festival_ends_at < ends_at",
            name="dates",
        ),
    )

    id: Mapped[uuid.UUID] = _id()
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(80), nullable=False)
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    ends_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    festival_starts_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    festival_ends_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


# ───────────────────────────── Места и бизнесы ─────────────────────────────

class Place(Base):
    """Точка на карте. Редкость задаёт награду. Секретные (required_xp > 0) видны на карте примерным районом."""

    __tablename__ = "places"
    __table_args__ = (
        CheckConstraint(_in("category", CATEGORIES), name="category"),
        CheckConstraint(_in("rarity", RARITIES), name="rarity"),
        CheckConstraint(_in("status", ("draft", "published", "archived")), name="status"),
        CheckConstraint(_in("size", ("small", "large")), name="size"),
        CheckConstraint("checkin_radius_m IS NULL OR checkin_radius_m BETWEEN 30 AND 5000", name="radius"),
        # Защита от «перепутали lat и lng»: точка обязана быть в ОАЭ.
        CheckConstraint("lat BETWEEN 22 AND 27 AND lng BETWEEN 51 AND 57", name="in_uae"),
        CheckConstraint("price_level IS NULL OR price_level BETWEEN 1 AND 4", name="price_level"),
        CheckConstraint("map_icon IS NULL OR " + _in("map_icon", MAP_ICONS), name="map_icon"),
        CheckConstraint(_in("access_status", ACCESS_STATUSES), name="access_status"),
        CheckConstraint("visit_duration_min IS NULL OR visit_duration_min BETWEEN 5 AND 1440", name="visit_duration"),
        CheckConstraint("required_xp >= 0", name="required_xp"),
        CheckConstraint("xp_reward IS NULL OR xp_reward BETWEEN 0 AND 100000", name="xp_reward"),
    )

    id: Mapped[uuid.UUID] = _id()
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(120), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(120))
    description_en: Mapped[str | None] = mapped_column(Text)
    description_ar: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    rarity: Mapped[str] = mapped_column(String(12), default="common", nullable=False)
    # small — кафе, форт; large — дюна, оазис. Радиус чекина по размеру — в rules.toml.
    size: Mapped[str] = mapped_column(String(5), default="small", nullable=False)
    checkin_radius_m: Mapped[int | None] = mapped_column(Integer)  # свой радиус вместо радиуса по размеру
    requires_4x4: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    safety_note_en: Mapped[str | None] = mapped_column(Text)
    price_level: Mapped[int | None] = mapped_column(SmallInteger)
    cover_image_url: Mapped[str | None] = mapped_column(Text)
    stamp_image_url: Mapped[str | None] = mapped_column(Text)
    # «Секретность»: фото скрыты, пока пользователь не посетит место. Включается не у всех мест.
    hide_photos_until_visit: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Секретное место: пока у игрока меньше required_xp (за текущий XP-год) и он тут не был, сервер
    # не отдаёт точные координаты, описание и фото — только примерный район (rules.toml [secrets]).
    required_xp: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    # Своё XP за посещение вместо «редкость + бонус за удалённость» (rules.toml [xp]). NULL — по правилам.
    xp_reward: Mapped[int | None] = mapped_column(Integer)
    # Карта: значок и «выделенное» место (крупнее на карте).
    map_icon: Mapped[str | None] = mapped_column(String(10))
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), nullable=False)
    # Практическая информация.
    access_status: Mapped[str] = mapped_column(String(10), default="open", server_default="open", nullable=False)
    access_note_en: Mapped[str | None] = mapped_column(String(300))  # почему закрыто / когда открыто
    visit_duration_min: Mapped[int | None] = mapped_column(SmallInteger)
    # Часы работы у мест без бизнеса (у партнёров — businesses.opening_hours): {"mon": "09:00-18:00", "fri": "closed"}
    opening_hours: Mapped[dict | None] = mapped_column(JSONType)
    how_to_get_en: Mapped[str | None] = mapped_column(Text)
    best_time_en: Mapped[str | None] = mapped_column(String(300))
    facilities: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    # HMAC кода с QR-таблички на месте. Сам код в БД не хранится.
    qr_secret_hash: Mapped[bytes | None] = mapped_column(LargeBinary(32))
    status: Mapped[str] = mapped_column(String(12), default="draft", nullable=False)
    created_at: Mapped[datetime] = _created()


class PlacePhoto(Base):
    """Галерея места (фото с указанием автора и лицензии). Обложка — places.cover_image_url."""

    __tablename__ = "place_photos"
    __table_args__ = (Index(None, "place_id", "position"),)

    id: Mapped[uuid.UUID] = _id()
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="CASCADE"), nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)  # /media/places/…
    credit: Mapped[str | None] = mapped_column(String(200))  # «Zamir, public domain», «Abu Isa, CC0»
    position: Mapped[int] = mapped_column(SmallInteger, default=0, nullable=False)
    created_at: Mapped[datetime] = _created()


class Business(Base):
    """Место-партнёр. Данные для сверки чеков: TRN и варианты названия на чеке.
    Заводит команда в админке; сотрудники бизнеса — business_members (бизнес-кабинет /business/...)."""

    __tablename__ = "businesses"
    __table_args__ = (
        CheckConstraint(_in("status", ("active", "suspended")), name="status"),
        CheckConstraint("label_color IS NULL OR " + _in("label_color", PARTNER_COLORS), name="label_color"),
    )

    id: Mapped[uuid.UUID] = _id()
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="RESTRICT"), unique=True, nullable=False)
    trn: Mapped[str | None] = mapped_column(String(15), unique=True)  # налоговый номер ОАЭ (15 цифр)
    receipt_names: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)  # нормализованные варианты названия
    phone: Mapped[str | None] = mapped_column(String(20))
    whatsapp: Mapped[str | None] = mapped_column(String(20))
    opening_hours: Mapped[dict | None] = mapped_column(JSONType)
    # Цвет подписи на карте: бизнес выбирает сам в кабинете; null — обычная подпись. Платность на звёзды и рейтинг не влияет.
    label_color: Mapped[str | None] = mapped_column(String(10))
    is_pickup_point: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Бесплатный вход (музей): штамп можно получить и чекином, без чека
    allow_gps_checkin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Свой множитель XP за AED (иначе — по категории места или общий из rules.toml)
    xp_per_aed: Mapped[float | None] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(12), default="active", nullable=False)
    created_at: Mapped[datetime] = _created()


class DiscountTier(Base):
    """Скидка по рангу: «от N XP — X% в этом бизнесе»."""

    __tablename__ = "discount_tiers"
    __table_args__ = (
        UniqueConstraint("business_id", "min_xp"),
        CheckConstraint("percent BETWEEN 1 AND 50", name="percent"),
        CheckConstraint("min_xp > 0", name="min_xp"),
    )

    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False)
    min_xp: Mapped[int] = mapped_column(Integer, nullable=False)
    percent: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    title_en: Mapped[str | None] = mapped_column(String(120))


# ───────────────────────────── Визиты и покупки ─────────────────────────────

class Checkin(Base):
    __tablename__ = "checkins"
    __table_args__ = (
        UniqueConstraint("user_id", "place_id", "visit_date"),  # одно место — один чекин в день (по времени ОАЭ)
        CheckConstraint(_in("method", ("gps", "qr")), name="method"),
        CheckConstraint(_in("status", ("accepted", "pending_review", "rejected")), name="status"),
        Index(None, "user_id", "created_at"),
        Index(None, "user_id", "recorded_at"),
    )

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="RESTRICT"), nullable=False, index=True)
    method: Mapped[str] = mapped_column(String(4), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    accuracy_m: Mapped[int] = mapped_column(Integer, nullable=False)
    distance_m: Mapped[int] = mapped_column(Integer, nullable=False)
    visit_date: Mapped[date] = mapped_column(Date, nullable=False)  # по recorded_at, время ОАЭ
    # Когда человек реально был на месте (офлайн-чекин отправляется позже). created_at — когда дошёл до сервера.
    recorded_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    # Фото места как доказательство (необязательно; хранится checkins.photo_retention_days)
    photo_path: Mapped[str | None] = mapped_column(Text)
    # Подозрения для модератора: exact_pin, zero_accuracy, offline.
    flags: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    # accepted — засчитан; pending_review — стоит ровно в точке метки (типично для фейкового GPS):
    # XP и штамп только после одобрения модератором; rejected — отклонён.
    status: Mapped[str] = mapped_column(String(16), default="accepted", nullable=False)
    xp_awarded: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    review_reason: Mapped[str | None] = mapped_column(String(32))
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = _created()


class Receipt(Base):
    """Чек, распознанный ИИ. Один и тот же чек засчитывается только один раз."""

    __tablename__ = "receipts"
    __table_args__ = (
        # Главная защита: номер чека уникален в пределах бизнеса. Сравниваем нормализованный ключ
        # ("INV-1001", "inv 1001", "INV1001" → "INV1001"), а не строку как распознал ИИ.
        # NULL не мешает — такие чеки идут на проверку.
        UniqueConstraint("business_id", "receipt_key"),
        Index(None, "business_id", "receipt_digits"),
        CheckConstraint(_in("status", ("verified", "pending_review", "rejected")), name="status"),
        CheckConstraint("amount_fils > 0", name="amount"),  # диапазон — в rules.toml
        CheckConstraint(
            "discovery_source IS NULL OR "
            + _in("discovery_source", ("app_map", "app_route", "app_ranking", "app_reward", "already_knew", "walk_in", "other")),
            name="discovery_source",
        ),
        Index(None, "business_id", "purchased_at"),
        Index(None, "user_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    # NULL — продавца не узнали (рукописный чек, нет TRN): чек ждёт модератора, тот укажет бизнес
    business_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("businesses.id", ondelete="RESTRICT"))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    review_reason: Mapped[str | None] = mapped_column(String(40))
    receipt_number: Mapped[str | None] = mapped_column(String(64))  # как на чеке; пользователю не показывается
    receipt_key: Mapped[str | None] = mapped_column(String(64))      # нормализованный номер — для UNIQUE
    receipt_digits: Mapped[str | None] = mapped_column(String(64))   # только цифры — ловит "1001" vs "INV-1001"
    amount_fils: Mapped[int] = mapped_column(Integer, nullable=False)
    purchased_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    merchant_name: Mapped[str | None] = mapped_column(String(200))
    items: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    image_sha256: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True, nullable=False)
    image_path: Mapped[str | None] = mapped_column(Text)
    extractor: Mapped[str] = mapped_column(String(40), nullable=False)
    discovery_source: Mapped[str | None] = mapped_column(String(16))
    xp_awarded: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # сколько XP принёс чек (вкл. челленджи)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = _created()


class XpEvent(Base):
    """Журнал XP. UNIQUE (user, reason, source, xp_year) не даёт начислить одно и то же дважды
    за XP-год. В новом XP-году (rules.toml [xp_reset]) то же место снова даёт XP."""

    __tablename__ = "xp_events"
    __table_args__ = (
        UniqueConstraint("user_id", "reason", "source_id", "xp_year"),
        Index(None, "user_id", "xp_year"),
        CheckConstraint(_in("reason", XP_REASONS), name="reason"),
        CheckConstraint("amount <> 0 AND (amount > 0 OR reason = 'admin_adjustment')", name="amount"),
        Index(None, "user_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    source_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    xp_year: Mapped[str] = mapped_column(String(4), nullable=False)  # "2026" = XP-год, начавшийся в 2026
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = _created()


# ───────────────────────────── Маршруты, звёзды ─────────────────────────────

class Route(Base):
    """Маршрут. XP за маршрут как таковой нет — его дают челленджи по пути."""

    __tablename__ = "routes"
    __table_args__ = (
        CheckConstraint(_in("difficulty", ("easy", "moderate", "hard", "expert")), name="difficulty"),
        CheckConstraint(_in("status", ("draft", "pending_review", "published", "rejected", "archived")), name="status"),
    )

    id: Mapped[uuid.UUID] = _id()
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), index=True)
    is_official: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    title_en: Mapped[str] = mapped_column(String(120), nullable=False)
    title_ar: Mapped[str | None] = mapped_column(String(120))
    description_en: Mapped[str | None] = mapped_column(Text)
    difficulty: Mapped[str] = mapped_column(String(10), default="easy", nullable=False)
    requires_4x4: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    estimated_duration_min: Mapped[int | None] = mapped_column(Integer)
    cover_image_url: Mapped[str | None] = mapped_column(Text)
    # Длина в км (по дорогам), если её указал админ. Нет — API считает по прямым между остановками.
    distance_km: Mapped[float | None] = mapped_column(Float)
    # Расчёт по дорогам (app/services/roads.py): линия, участки, подпись набора остановок. NULL — ещё не считали.
    road: Mapped[dict | None] = mapped_column(JSONType)
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)
    created_at: Mapped[datetime] = _created()


class RouteStop(Base):
    __tablename__ = "route_stops"
    __table_args__ = (UniqueConstraint("route_id", "place_id"), CheckConstraint("position BETWEEN 1 AND 30", name="position"),
                      CheckConstraint("leg_mode IS NULL OR leg_mode IN ('road', 'sand')", name="leg_mode"))

    route_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"), primary_key=True)
    position: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="RESTRICT"), nullable=False, index=True)
    note_en: Mapped[str | None] = mapped_column(String(500))  # «Заправьтесь здесь — дальше 60 км без АЗС»
    # Как ехать сюда от предыдущей остановки: NULL — сам (по дорогам; дюны — по песку), road, sand. См. services/roads.py
    leg_mode: Mapped[str | None] = mapped_column(String(5))
    leg_via: Mapped[list | None] = mapped_column(JSONType)  # точки трека по песку [[lat, lng], …]


class PlaceStar(Base):
    """Звезда месту в периоде Seasonal Top (period = '2026-P3'; длина периода — rules.toml)."""

    __tablename__ = "place_stars"
    __table_args__ = (Index(None, "period", "place_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="CASCADE"), primary_key=True)
    period: Mapped[str] = mapped_column(String(8), primary_key=True)
    created_at: Mapped[datetime] = _created()


class RouteStar(Base):
    __tablename__ = "route_stars"
    __table_args__ = (Index(None, "period", "route_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    route_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"), primary_key=True)
    period: Mapped[str] = mapped_column(String(8), primary_key=True)
    created_at: Mapped[datetime] = _created()


# ───────────────────────────── Челленджи и награды ─────────────────────────────

class Challenge(Base):
    """Челлендж или достижение (без окна дат). requirements — список условий, все через AND:
    [{"kind": "visit_places", "count": 3, "rarity": "rare"},
     {"kind": "purchase_distinct_businesses", "count": 1, "category": "cafe"}]
    kind: visit_places | purchase_distinct_businesses | return_purchases | min_xp
    """

    __tablename__ = "challenges"

    id: Mapped[uuid.UUID] = _id()
    code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    title_en: Mapped[str] = mapped_column(String(120), nullable=False)
    title_ar: Mapped[str | None] = mapped_column(String(120))
    description_en: Mapped[str | None] = mapped_column(Text)
    requirements: Mapped[list] = mapped_column(JSONType, nullable=False)
    xp_reward: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    stamp_image_url: Mapped[str | None] = mapped_column(Text)
    starts_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    ends_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ChallengeCompletion(Base):
    __tablename__ = "challenge_completions"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    challenge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("challenges.id", ondelete="CASCADE"), primary_key=True)
    xp_year: Mapped[str] = mapped_column(String(4), primary_key=True)  # челленджи сбрасываются вместе с XP
    completed_at: Mapped[datetime] = _created()


class Reward(Base):
    """Награда. Открывается за XP (min_xp), за челлендж, или и то и другое.
    Return Coupon = coupon с redeemable_from = конец фестиваля."""

    __tablename__ = "rewards"
    __table_args__ = (
        CheckConstraint(_in("kind", ("sticker", "coupon", "digital")), name="kind"),
        CheckConstraint(_in("status", ("draft", "active", "archived")), name="status"),
        CheckConstraint("total_supply IS NULL OR issued_count <= total_supply", name="supply"),
        CheckConstraint("kind <> 'coupon' OR business_id IS NOT NULL", name="coupon_business"),
        CheckConstraint("min_xp >= 0", name="min_xp"),
    )

    id: Mapped[uuid.UUID] = _id()
    code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    title_en: Mapped[str] = mapped_column(String(120), nullable=False)
    title_ar: Mapped[str | None] = mapped_column(String(120))
    description_en: Mapped[str | None] = mapped_column(Text)
    image_url: Mapped[str | None] = mapped_column(Text)
    rarity: Mapped[str] = mapped_column(String(12), default="common", nullable=False)
    business_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"))
    unlock_challenge_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("challenges.id", ondelete="RESTRICT"))
    min_xp: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_supply: Mapped[int | None] = mapped_column(Integer)
    issued_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_numbered: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    claimable_from: Mapped[datetime | None] = mapped_column(UTCDateTime)
    claimable_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    redeemable_from: Mapped[datetime | None] = mapped_column(UTCDateTime)
    redeemable_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    status: Mapped[str] = mapped_column(String(10), default="draft", nullable=False)


class UserReward(Base):
    __tablename__ = "user_rewards"
    __table_args__ = (
        UniqueConstraint("user_id", "reward_id"),
        UniqueConstraint("reward_id", "serial_no"),
        CheckConstraint(_in("status", ("claimed", "redeemed")), name="status"),
    )

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    reward_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rewards.id", ondelete="RESTRICT"), nullable=False)
    serial_no: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), default="claimed", nullable=False)
    claimed_at: Mapped[datetime] = _created()
    redeemed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


NOTIFICATION_KINDS = (
    "receipt_approved", "receipt_rejected",    # модератор решил по чеку
    "checkin_approved", "checkin_rejected",    # модератор решил по чекину «ровно в точке»
    "route_starred",                           # мой маршрут получил звёзды (копятся в одном непрочитанном)
    "route_hidden",                            # модератор скрыл мой маршрут
    "coupon_redeemed",                         # бизнес погасил мой купон
    "xp_adjusted",                             # админ изменил XP вручную (data: amount, reason)
    "reward_granted",                          # админ выдал награду вручную
    "avatar_approved", "avatar_rejected",      # админ проверил аватарку
    "friend_request", "friend_accepted",       # друзья (data: name)
    "comment_reply",                           # ответ на мой комментарий (data: name, target_type, target_id)
    "comment_hidden",                          # модератор скрыл мой комментарий
)


class Notification(Base):
    """Лента уведомлений пользователя (меню «Уведомления» на фронте). Тексты — на фронте по kind,
    бэкенд хранит только тип и данные. Удаляются через notifications.retention_days."""

    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(_in("kind", NOTIFICATION_KINDS), name="kind"),
        Index(None, "user_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    ref_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)  # id чека / чекина / маршрута / купона
    data: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    created_at: Mapped[datetime] = _created()
    read_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class ReceiptAttempt(Base):
    """Каждая попытка загрузить чек (до вызова ИИ). Дневной лимит считается по попыткам,
    а не по сохранённым чекам: иначе «не чек» и отказы не тратили бы лимит, а ИИ — платный.
    Удаляются через 7 дней."""

    __tablename__ = "receipt_attempts"
    __table_args__ = (Index(None, "user_id", "created_at"),)

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = _created()


class DeletedAccount(Base):
    """Удалённые аккаунты. Токен Supabase живёт до часа после удаления — без этой записи
    первый же запрос с ним молча создал бы профиль заново. Хранится только id и дата."""

    __tablename__ = "deleted_accounts"

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    deleted_at: Mapped[datetime] = _created()


# ───────────────────────────── Админка ─────────────────────────────
# Роли и баны живут в БД (раньше — staff.json). Назначить админа можно ТОЛЬКО командой на сервере
# (scripts/admin.py), а не через API: взломанный аккаунт админа не сможет создать себе подручных.

class StaffMember(Base):
    """Сотрудник команды с доступом в админку. Одна роль — admin (оба раздела: модерация и остальное)."""

    __tablename__ = "staff_members"
    __table_args__ = (CheckConstraint(_in("role", ("admin",)), name="role"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(String(10), default="admin", nullable=False)
    name: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    telegram_id: Mapped[int | None] = mapped_column(BigInteger)  # для будущего бота модерации
    created_at: Mapped[datetime] = _created()


class Ban(Base):
    """Бан. Активен, пока lifted_at IS NULL и (expires_at IS NULL или в будущем). История не удаляется.
    Забаненный получает 403 на любой запрос, его звёзды не считаются в топах, его маршруты скрыты.
    XP и история остаются — при разбане всё возвращается."""

    __tablename__ = "bans"
    __table_args__ = (
        Index(None, "user_id", "lifted_at"),
        # Не больше одного «не снятого» бана на человека: два модератора одновременно не создадут два.
        # Истёкшие срочные баны перед новым баном закрываются (lifted_at = expires_at).
        Index("bans_one_open_per_user", "user_id", unique=True,
              sqlite_where=text("lifted_at IS NULL"), postgresql_where=text("lifted_at IS NULL")),
    )

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    banned_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = _created()
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # NULL — бессрочно
    lifted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    lifted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))


class BusinessMember(Base):
    """Кто управляет бизнесом в бизнес-кабинете. Назначает админ."""

    __tablename__ = "business_members"
    __table_args__ = (CheckConstraint(_in("role", ("owner", "cashier")), name="role"),)

    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True, index=True)
    # owner — всё; cashier — только скан гостей, скидки и купоны (без статистики и правок)
    role: Mapped[str] = mapped_column(String(8), default="owner", server_default="owner", nullable=False)
    created_at: Mapped[datetime] = _created()


class BusinessInvite(Base):
    """Одноразовый код-приглашение сотрудника. В БД только HMAC кода; живёт 7 дней."""

    __tablename__ = "business_invites"
    __table_args__ = (CheckConstraint(_in("role", ("owner", "cashier")), name="role"), Index(None, "business_id"))

    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False)
    code_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True, nullable=False)
    role: Mapped[str] = mapped_column(String(8), nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = _created()


BUSINESS_EVENT_KINDS = (
    "coupon_redeemed", "discount_applied",                       # на кассе
    "profile_updated", "tiers_updated",                          # правки кабинета
    "member_joined", "member_removed", "member_role_changed",    # команда
    "content_submitted", "content_approved", "content_rejected",  # фото и описание
)


class BusinessEvent(Base):
    """История бизнеса — тихая лента вместо уведомлений. В data нет ни id, ни имён клиентов."""

    __tablename__ = "business_events"
    __table_args__ = (CheckConstraint(_in("kind", BUSINESS_EVENT_KINDS), name="kind"), Index(None, "business_id", "created_at"))

    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    data: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    created_at: Mapped[datetime] = _created()


class DiscountUse(Base):
    """Скидка по рангу, применённая на кассе (кассир нажал «Скидка применена»).
    customer_id наружу не отдаётся — нужен только для подсчёта разных клиентов и защиты от двойного нажатия."""

    __tablename__ = "discount_uses"
    __table_args__ = (
        CheckConstraint("percent BETWEEN 1 AND 50", name="percent"),
        CheckConstraint("bill_fils IS NULL OR bill_fils > 0", name="bill"),
        Index(None, "business_id", "created_at"),
        Index(None, "customer_id", "business_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False)
    customer_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    percent: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    bill_fils: Mapped[int | None] = mapped_column(Integer)      # сумма чека до скидки — если кассир ввёл
    discount_fils: Mapped[int | None] = mapped_column(Integer)  # bill × percent
    created_at: Mapped[datetime] = _created()


class BusinessContent(Base):
    """Заявка бизнеса на новое фото или описание. Публикуется только после проверки командой."""

    __tablename__ = "business_content"
    __table_args__ = (
        CheckConstraint(_in("kind", ("photo", "description")), name="kind"),
        CheckConstraint(_in("status", ("pending", "approved", "rejected", "withdrawn")), name="status"),
        Index(None, "business_id", "created_at"),
        Index(None, "status", "created_at"),
    )

    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    description_en: Mapped[str | None] = mapped_column(Text)
    description_ar: Mapped[str | None] = mapped_column(Text)
    image_path: Mapped[str | None] = mapped_column(Text)  # media/pending/…, НЕ публичная папка
    status: Mapped[str] = mapped_column(String(10), default="pending", nullable=False)
    reject_reason: Mapped[str | None] = mapped_column(String(300))
    submitted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = _created()


class AuditLog(Base):
    """Журнал действий в админке: кто, когда, что и над чем. Пишется в той же транзакции, что и действие,
    поэтому действие без записи в журнале невозможно. Хранится admin.audit_retention_days."""

    __tablename__ = "audit_log"
    __table_args__ = (Index(None, "created_at"), Index(None, "target_type", "target_id"), Index(None, "actor_id", "created_at"))

    id: Mapped[uuid.UUID] = _id()
    # Без внешнего ключа на profiles: удаление аккаунта не должно стирать из журнала, кто что сделал.
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    actor_name: Mapped[str | None] = mapped_column(String(80))  # снимок имени на момент действия
    action: Mapped[str] = mapped_column(String(40), nullable=False)       # "user.ban", "place.update", …
    target_type: Mapped[str] = mapped_column(String(20), nullable=False)  # "user", "place", "receipt", …
    target_id: Mapped[str | None] = mapped_column(String(64))
    data: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)  # что изменилось (без секретов)
    ip: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[datetime] = _created()


REPORT_REASONS = ("spam", "inappropriate", "wrong_location", "closed", "unsafe", "other")
REPORT_TARGETS = ("route", "place", "comment")


class Report(Base):
    """Жалоба пользователя на маршрут или место. Один пользователь — одна жалоба на объект."""

    __tablename__ = "reports"
    __table_args__ = (
        UniqueConstraint("reporter_id", "target_type", "target_id"),
        CheckConstraint(_in("target_type", REPORT_TARGETS), name="target_type"),
        CheckConstraint(_in("reason", REPORT_REASONS), name="reason"),
        CheckConstraint(_in("status", ("open", "action_taken", "dismissed")), name="status"),
        Index(None, "status", "created_at"),
        Index(None, "target_type", "target_id"),
    )

    id: Mapped[uuid.UUID] = _id()
    reporter_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    target_type: Mapped[str] = mapped_column(String(10), nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    reason: Mapped[str] = mapped_column(String(20), nullable=False)
    comment: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(12), default="open", nullable=False)
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = _created()


class Announcement(Base):
    """Объявление для всех («фестиваль начинается завтра»). Фронт показывает активные баннером
    (GET /announcements) — без рассылки строк в notifications каждому пользователю."""

    __tablename__ = "announcements"
    __table_args__ = (CheckConstraint("ends_at IS NULL OR starts_at < ends_at", name="dates"),)

    id: Mapped[uuid.UUID] = _id()
    title_en: Mapped[str] = mapped_column(String(120), nullable=False)
    title_ar: Mapped[str | None] = mapped_column(String(120))
    body_en: Mapped[str | None] = mapped_column(Text)
    body_ar: Mapped[str | None] = mapped_column(Text)
    link_url: Mapped[str | None] = mapped_column(Text)
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    ends_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = _created()


# ───────────────────────────── Друзья ─────────────────────────────

class Friendship(Base):
    """Пара друзей или запрос в друзья. Одна строка на пару: user_a < user_b (по uuid), кто отправил — requested_by.
    pending — ждёт ответа второго; accepted — друзья. Отклонённый запрос удаляется."""

    __tablename__ = "friendships"
    __table_args__ = (
        CheckConstraint("user_a < user_b", name="ordered"),
        CheckConstraint(_in("status", ("pending", "accepted")), name="status"),
        Index(None, "user_b", "status"),
    )

    user_a: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    user_b: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    requested_by: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    status: Mapped[str] = mapped_column(String(8), default="pending", nullable=False)
    created_at: Mapped[datetime] = _created()
    accepted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


# ───────────────────────────── Комментарии ─────────────────────────────

COMMENT_TARGETS = ("place", "route")


class Comment(Base):
    """Комментарий к месту или маршруту, с ответами (parent_id) и голосами (score = сумма comment_votes).
    visible — виден всем; hidden — скрыт модератором; deleted — удалён автором (текст стёрт, ветка остаётся)."""

    __tablename__ = "comments"
    __table_args__ = (
        CheckConstraint(_in("target_type", COMMENT_TARGETS), name="target_type"),
        CheckConstraint(_in("status", ("visible", "hidden", "deleted")), name="status"),
        CheckConstraint("depth BETWEEN 0 AND 5", name="depth"),
        Index(None, "target_type", "target_id", "created_at"),
        Index(None, "author_id", "created_at"),
        Index(None, "parent_id"),
    )

    id: Mapped[uuid.UUID] = _id()
    target_type: Mapped[str] = mapped_column(String(8), nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"))
    depth: Mapped[int] = mapped_column(SmallInteger, default=0, nullable=False)
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"))
    body: Mapped[str | None] = mapped_column(Text)  # NULL у удалённых
    score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(8), default="visible", nullable=False)
    created_at: Mapped[datetime] = _created()
    edited_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class CommentVote(Base):
    __tablename__ = "comment_votes"
    __table_args__ = (CheckConstraint("value IN (-1, 1)", name="value"),)

    comment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True, index=True)
    value: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    created_at: Mapped[datetime] = _created()
