"""Normalise a raw OHLCV frame into the PRICE_COLUMNS contract and validate it."""
from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd

from core.types import PRICE_COLUMNS

from .errors import DataError, NoData

JUMP_THRESHOLD = 0.5


def to_utc_midnight(idx) -> pd.DatetimeIndex:
    """tz-aware -> keep the local wall date; naive -> as-is; result UTC 00:00, ns resolution."""
    idx = pd.DatetimeIndex(idx)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    return idx.normalize().tz_localize("UTC").as_unit("ns")


def finalize(raw: pd.DataFrame, symbol: str, start: date, end: date) -> tuple[pd.DataFrame, list[str]]:
    """Raw frame (lower-case columns open/high/low/close[/adj_close]/volume) -> contract frame.

    Returns (frame, warnings). Raises DataError on no data / <2 rows / non-positive prices.
    Nothing is forward-filled: rows with missing prices are dropped and counted.
    """
    warnings: list[str] = []
    no_data = f"no data for {symbol} between {start} and {end}"
    if raw is None or len(raw) == 0:
        raise NoData(no_data)

    df = raw.copy()
    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]
    if "close" not in df.columns:
        raise DataError(f"source frame for {symbol} has no close column")
    if "adj_close" not in df.columns:
        df["adj_close"] = df["close"]
    for c in ("open", "high", "low"):
        if c not in df.columns:
            df[c] = df["close"]  # source gave no OHL: degenerate bars, flagged below
            warnings.append(f"source has no {c}; using close")
    if "volume" not in df.columns:
        df["volume"] = np.nan
    df = df[list(PRICE_COLUMNS)].apply(pd.to_numeric, errors="coerce").astype("float64")
    df = df.replace([np.inf, -np.inf], np.nan)

    idx = to_utc_midnight(df.index)
    df.index = idx
    df = df[~idx.isna()].sort_index()
    dup = int(df.index.duplicated(keep="last").sum())
    if dup:
        df = df[~df.index.duplicated(keep="last")]
        warnings.append(f"dropped {dup} duplicate timestamp row(s) (kept last)")

    # clip to the requested inclusive range
    lo = pd.Timestamp(start, tz="UTC")
    hi = pd.Timestamp(end, tz="UTC")
    df = df[(df.index >= lo) & (df.index <= hi)]

    n_nan = int(df["adj_close"].isna().sum())
    if n_nan:
        df = df[df["adj_close"].notna()]
        warnings.append(f"dropped {n_nan} row(s) with NaN adj_close")
    n_ohl = int(df[["open", "high", "low", "close"]].isna().any(axis=1).sum())
    if n_ohl:
        df = df.dropna(subset=["open", "high", "low", "close"])
        warnings.append(f"dropped {n_ohl} row(s) with NaN open/high/low/close")

    if len(df):
        bad_ohl = (df[["open", "high", "low"]] <= 0).any(axis=1)
        n_bad = int(bad_ohl.sum())
        if n_bad:
            df = df[~bad_ohl]
            warnings.append(f"dropped {n_bad} row(s) with non-positive open/high/low")

    if len(df) == 0:
        raise NoData(no_data)
    if (df["adj_close"] <= 0).any() or (df["close"] <= 0).any():
        raise DataError(f"non-positive price for {symbol} between {start} and {end}")
    if len(df) < 2:
        raise DataError(f"fewer than 2 rows for {symbol} between {start} and {end} ({len(df)})")

    factor = df["adj_close"] / df["close"]
    for c in ("open", "high", "low"):
        df[c] = df[c] * factor
    df.index = pd.DatetimeIndex(df.index, freq=None)
    df.index.name = None
    warnings.extend(check_jumps(df, symbol))
    return df, warnings


def check_jumps(df: pd.DataFrame, symbol: str) -> list[str]:
    ret = df["adj_close"].pct_change().dropna()
    bad = ret[ret.abs() > JUMP_THRESHOLD]
    if bad.empty:
        return []
    shown = ", ".join(f"{d.date()} ({r:+.0%})" for d, r in list(bad.items())[:3])
    more = f" (+{len(bad) - 3} more)" if len(bad) > 3 else ""
    return [f"{len(bad)} daily adj return(s) beyond +/-{JUMP_THRESHOLD:.0%} in {symbol}: {shown}{more}; "
            "check for unadjusted splits or bad ticks"]

