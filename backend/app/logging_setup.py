"""Логи: в консоль и в файл logs/liwago.log, файл меняется в полночь, хранятся последние N дней."""

import logging
from logging.handlers import TimedRotatingFileHandler
from pathlib import Path

FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"


def setup_logging(log_dir: str, retention_days: int) -> None:
    root = logging.getLogger()
    if any(getattr(h, "_liwago", False) for h in root.handlers):
        return  # уже настроено (uvicorn --reload, повторный create_app в тестах)
    root.setLevel(logging.INFO)
    handlers: list[logging.Handler] = [logging.StreamHandler()]
    if log_dir:
        Path(log_dir).mkdir(parents=True, exist_ok=True)
        # when="midnight" + backupCount=7 → liwago.log (сегодня) + 7 файлов liwago.log.YYYY-MM-DD; старше удаляются сами
        handlers.append(TimedRotatingFileHandler(Path(log_dir) / "liwago.log", when="midnight",
                                                 backupCount=retention_days, encoding="utf-8"))
    for h in handlers:
        h.setFormatter(logging.Formatter(FORMAT))
        h._liwago = True  # type: ignore[attr-defined]
        root.addHandler(h)
    # access-лог uvicorn тоже пишем в файл (у него свой обработчик — отключаем, чтобы не дублировать)
    for name in ("uvicorn", "uvicorn.access", "uvicorn.error"):
        lg = logging.getLogger(name)
        lg.handlers.clear()
        lg.propagate = True
