"""Проверка текста от игроков (комментарии): ссылки, контакты, оскорбления, спам.

Без внешних сервисов: правила и списки слов здесь же, дополнения — в rules.toml [comments].blocked_words.
Цель — отсечь очевидное до публикации; остальное ловят жалобы (автоскрытие) и модераторы.
Причину отказа фронт показывает человеку, само найденное слово не возвращаем.
"""

import re
import unicodedata

# Невидимые и управляющие символы: ими разбивают слова («f\u200buck») и прячут текст (RTL-override).
_INVISIBLE = re.compile(r"[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0]")
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")

# ── ссылки ──
_TLDS = ("com|net|org|ru|ae|io|me|ly|gg|xyz|info|biz|co|app|site|online|shop|store|link|click|top|tk|ml|ga|cf|"
         "uk|de|in|pk|sa|qa|kw|om|bh|eg|tv|cc|ws|su|рф|ua|by|kz|uz|cn|vip|live|win|bet|casino|porn|sex|dev|ai|club|pro")
_LINK = re.compile(
    r"(?:https?://|hxxps?://|www\.|\b(?:t\.me|wa\.me|bit\.ly|tinyurl|goo\.gl|discord\.gg|chat\.whatsapp)\b"
    rf"|\b[a-z0-9][a-z0-9-]{{1,62}}\s*(?:\.|\[\.\]|\(\.\)|\s(?:dot|точка)\s)\s*(?:{_TLDS})\b)",
    re.IGNORECASE,
)

# ── контакты ──
_EMAIL = re.compile(r"[\w.+-]+\s*(?:@|\(at\)|\[at\])\s*[\w-]+\s*(?:\.|\sdot\s)\s*[a-z]{2,}", re.IGNORECASE)
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_PHONE = re.compile(r"(?:\+|00)?\d(?:[\s\-.()/]{0,3}\d){7,}")  # 8+ цифр с разделителями
_HANDLE = re.compile(r"(?:^|\s)@[a-z0-9_]{4,}|\b(?:whats\s?app|telegram|телеграм|телега|snap(?:chat)?|insta(?:gram)?|инст[аы])\b"
                     r"[\s:\-]*(?:@|\+|\d)", re.IGNORECASE)

# ── оскорбления ──
# Корни ищутся внутри слова (их не встретить в обычных словах); слова — только целиком (иначе «Scunthorpe»).
_ROOTS = (
    # en
    "fuck", "fuk", "fck", "motherf", "cunt", "nigger", "nigga", "faggot", "whore", "bitch", "asshole", "dickhead",
    "slut", "wanker", "bullshit", "shithead", "jerkoff", "cocksuck",
    # ru (только корни, которых нет внутри обычных слов)
    "пизд", "нахуй", "похуй", "нихуя", "заеб", "выеб", "долбоеб", "бляд", "блят", "мудак", "мудил", "гандон", "пидор", "пидар",
    "шлюх", "залуп", "уебок", "уебан",
    # ar
    "شرموط", "منيوك", "قحب", "متناك", "كسمك", "كس امك", "كس اختك", "يلعن", "ابن الكلب", "ابن كلب",
)
# Начало слова: «хуй» есть внутри «страхуй», «ебал» — внутри «хлебал», «колебаться».
_PREFIXES = ("хуй", "хуе", "хуя", "ебан", "ебат", "ебал", "ебло", "ебну", "сук", "мраз", "дебил", "дибил", "педик", "retard", "bastard", "pussy")
_WORDS = (
    "shit", "dick", "cock", "twat", "prick", "idiot", "moron", "dumbass", "kys", "kill yourself", "fag", "nazi",
    "бля", "нах", "нахер", "лох", "тварь", "урод", "чмо", "сдохни",
    "زب", "زبي", "طيز", "خول", "عرص",
)
_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i", "|": "i",
                       # латиница, похожая на кириллицу, — чтобы «xyй», «cукa» не прошли
                       })
_LAT_TO_CYR = str.maketrans("aceopxyk", "асеорхук")
_CYR_TO_LAT = str.maketrans("асеорхук", "aceopxyk")


def clean(text: str) -> str:
    """Приводит текст к виду для хранения: без невидимых символов, без лишних пустых строк и пробелов."""
    text = unicodedata.normalize("NFC", text)
    text = _INVISIBLE.sub("", _CONTROL.sub("", text.replace("\r\n", "\n")))
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return "\n".join(line.strip() for line in text.split("\n")).strip()


def _squash(s: str) -> str:
    s = s.translate(_LEET)
    s = re.sub(r"(.)\1{2,}", r"\1", s)  # «fuuuuck» → «fuck»
    return s


def _forms(text: str) -> list[str]:
    """Варианты текста для поиска слов: обычный, без «обфускации» и в обе стороны латиница↔кириллица."""
    base = unicodedata.normalize("NFKC", text).casefold().replace("ё", "е").translate(_DIGITS)
    squashed = _squash(base)
    # «f.u.c.k», «х у й»: склеиваем только цепочки из одиночных букв
    joined = re.sub(r"(?<!\w)\w(?:[\s.\-_*]+\w(?!\w)){2,}", lambda m: re.sub(r"[\s.\-_*]+", "", m.group()), squashed)
    forms = {base, squashed, joined}
    for f in list(forms):
        forms.add(f.translate(_LAT_TO_CYR))
        forms.add(f.translate(_CYR_TO_LAT))
    return list(forms)


def _abusive(text: str, extra: tuple[str, ...]) -> bool:
    for form in _forms(text):
        if any(root in form for root in _ROOTS + extra):
            return True
        if any(re.search(rf"(?<!\w){re.escape(w)}", form) for w in _PREFIXES):
            return True
        if any(re.search(rf"(?<!\w){re.escape(w)}(?!\w)", form) for w in _WORDS):
            return True
    return False


def _shouting(text: str) -> bool:
    letters = [ch for ch in text if ch.isalpha() and ch.lower() != ch.upper()]  # в арабском нет заглавных
    return len(letters) >= 20 and sum(ch.isupper() for ch in letters) / len(letters) > 0.7


def _spammy(text: str) -> bool:
    if re.search(r"(.)\1{9,}", text):  # «!!!!!!!!!!», «аааааааааа»
        return True
    words = re.findall(r"\w+", text.casefold())
    if len(words) >= 8 and len(set(words)) / len(words) < 0.3:  # одно и то же слово по кругу
        return True
    return bool(len(re.findall(r"[^\w\s]", text)) > max(40, len(text) * 0.5))


def check(text: str, extra_words: tuple[str, ...] = ()) -> str | None:
    """None — текст можно публиковать; иначе причина: contact | link | abuse | caps | spam."""
    plain = unicodedata.normalize("NFKC", text)
    if _EMAIL.search(plain) or _PHONE.search(plain.translate(_DIGITS)) or _HANDLE.search(plain):
        return "contact"
    if _LINK.search(plain):
        return "link"
    if _abusive(text, tuple(w.casefold() for w in extra_words)):
        return "abuse"
    if _shouting(text):
        return "caps"
    if _spammy(text):
        return "spam"
    return None
