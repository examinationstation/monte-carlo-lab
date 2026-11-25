"""Parquet price cache under backend/.cache/prices/{source}/."""
from __future__ import annotations

import os
import re
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from .errors import DataError
from .symbols import classify

# Computed from this file's location, never from cwd. Tests monkeypatch CACHE_ROOT.
CACHE_ROOT: Path = Path(__file__).resolve().parent.parent / ".cache" / "prices"
STALE_AFTER_S = 12 * 3600

_SLUG_BAD = re.compile(r"[^A-Z0-9.^=\-]")
_SOURCE_BAD = re.compile(r"[^a-z0-9_]")


def slugify(symbol: str) -> str:
    slug = _SLUG_BAD.sub("", symbol.upper().replace("/", "-"))
    if not slug.strip(".-"):
        raise DataError(f"symbol {symbol!r} has no cacheable characters")
    return slug


def cache_path(source: str, symbol: str, interval: str, start: date, end: date) -> Path:
    """backend/.cache/prices/{source}/{slug}_{interval}_{start}_{end}.parquet (guarded)."""
    src = _SOURCE_BAD.sub("", source.lower())
    ivl = re.sub(r"[^a-z0-9]", "", interval.lower())
    if not src or not ivl:
        raise DataError(f"invalid cache source/interval: {source!r}/{interval!r}")
    root = CACHE_ROOT.resolve()
    # asset class in the name: crypto "BTC/USD" and equity "BTC-USD" must not share a file
    name = f"{classify(symbol)}_{slugify(symbol)}_{ivl}_{start.isoformat()}_{end.isoformat()}.parquet"
    path = (root / src / name).resolve()
    if not path.is_relative_to(root):  # path-traversal guard
        raise DataError(f"cache path escapes cache dir: {path}")
    return path


def is_fresh(path: Path, end: date, now: float | None = None) -> bool:
    """Fresh iff written after the end day was complete (mtime >= end+1 day 00:00 UTC), or the
    range reaches today and the file is younger than 12 h. A file written during day `end`
    may hold a partial last bar, so it stops being trusted once that day is over."""
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return False
    now_s = time.time() if now is None else now
    day_done = datetime(end.year, end.month, end.day, tzinfo=timezone.utc) + timedelta(days=1)
    if mtime >= day_done.timestamp():
        return True
    return end >= date.today() and (now_s - mtime) <= STALE_AFTER_S


def read(path: Path) -> pd.DataFrame | None:
    try:
        return pd.read_parquet(path)
    except Exception:  # corrupt / unreadable -> treat as miss
        return None


def write(path: Path, frame: pd.DataFrame, warnings: list[str]) -> bool:
    """Atomic write; returns False (never raises) if the disk write fails."""
    tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        out = frame.copy()
        out.attrs = {"warnings": list(warnings)}
        out.to_parquet(tmp)
        os.replace(tmp, path)
        return True
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        return False
