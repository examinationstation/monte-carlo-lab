"""Deterministic synthetic prices. Never real; always flagged by the loader."""
from __future__ import annotations

import zlib
from datetime import date

import numpy as np
import pandas as pd

from .symbols import classify

SAMPLE_WARNING = "SAMPLE data — not real prices"
_ANCHOR = date(1970, 1, 1)  # series always generated from here, so overlapping ranges agree


def _trading_days(first: date, last: date, crypto: bool) -> pd.DatetimeIndex:
    if crypto:
        days = pd.date_range(first, last, freq="D")
    else:
        try:
            import pandas_market_calendars as pmc
            days = pmc.get_calendar("NYSE").valid_days(first.isoformat(), last.isoformat())
            days = pd.DatetimeIndex(days)
            if days.tz is not None:
                days = days.tz_localize(None)
        except Exception:
            days = pd.bdate_range(first, last)
    return days.normalize().tz_localize("UTC").as_unit("ns")


def make_sample(symbol: str, start: date, end: date) -> pd.DataFrame:
    """GBM-like daily OHLCV for `symbol` over [start, end] (inclusive). Stable across runs
    and processes (seed = zlib.crc32 of the symbol)."""
    crypto = classify(symbol) == "crypto"
    seed = zlib.crc32(symbol.encode("utf-8"))
    rng = np.random.default_rng(seed)
    # independent streams per component, so a series is a prefix-stable function of the date
    r_ret, r_gap, r_wick, r_vol = (np.random.default_rng(c) for c in np.random.SeedSequence(seed).spawn(4))
    ppy = 365 if crypto else 252
    mu = 0.10 if not crypto else 0.20
    sigma = (0.50 + 0.30 * rng.random()) if crypto else (0.15 + 0.20 * rng.random())
    p0 = 20.0 + 480.0 * rng.random()

    days = _trading_days(min(_ANCHOR, start), end, crypto)
    n = len(days)
    dt = 1.0 / ppy
    rets = (mu - 0.5 * sigma**2) * dt + sigma * np.sqrt(dt) * r_ret.standard_normal(n)
    gap = 0.15 * sigma * np.sqrt(dt) * r_gap.standard_normal(n)       # open vs prior close
    wick = np.abs(r_wick.standard_normal((n, 2))) * 0.35 * sigma * np.sqrt(dt)
    vol = np.exp(r_vol.normal(15.0, 0.4, n))

    close = p0 * np.exp(np.cumsum(rets))
    prev = np.concatenate([[p0], close[:-1]])
    open_ = prev * np.exp(gap)
    high = np.maximum(open_, close) * np.exp(wick[:, 0])
    low = np.minimum(open_, close) * np.exp(-wick[:, 1])
    frame = pd.DataFrame(
        {"open": open_, "high": high, "low": low, "close": close, "adj_close": close, "volume": vol},
        index=days,
    )
    lo, hi = pd.Timestamp(start, tz="UTC"), pd.Timestamp(end, tz="UTC")
    return frame[(frame.index >= lo) & (frame.index <= hi)]

