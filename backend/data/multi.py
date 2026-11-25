"""Multi-asset helpers for the copula engine: parallel loading and return alignment."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date

import numpy as np
import pandas as pd

from core.types import PriceData

from .errors import DataError, InvalidRequest
from .loader import load_prices

MIN_RETURNS_ERROR = 30
MIN_RETURNS_WARN = 250
MIN_OVERLAP_FRACTION = 0.80


def load_many(symbols: list[str], start: date, end: date, source: str = "auto",
              refresh: bool = False, max_workers: int = 4) -> list[PriceData]:
    """Load several symbols in parallel; result order == input order.

    Each symbol follows load_prices semantics (cache, fallback, sample flagging). If any symbol
    fails, the first failure in INPUT order is re-raised with the same exception class and the
    message prefixed "SYMBOL: ". Nothing is silently dropped.
    """
    syms = [s.strip().upper() for s in symbols]
    if not syms:
        raise InvalidRequest("symbols is empty")
    if len(set(syms)) != len(syms):
        raise InvalidRequest("duplicate symbols: " + ", ".join(sorted({s for s in syms if syms.count(s) > 1})))

    def one(sym: str):
        try:
            return load_prices(sym, start, end, source=source, refresh=refresh)
        except Exception as e:  # captured so every worker finishes; re-raised below in input order
            return e

    with ThreadPoolExecutor(max_workers=max(1, min(int(max_workers), len(syms)))) as ex:
        results = list(ex.map(one, syms))
    for sym, r in zip(syms, results):
        if isinstance(r, Exception):
            try:
                err = type(r)(f"{sym}: {r}")
            except Exception:  # exotic exception signature
                err = DataError(f"{sym}: {type(r).__name__}: {r}")
            raise err from r
    return results  # type: ignore[return-value]


def asset_class_mix(datas: list[PriceData]) -> str:
    """"equity", "crypto" or "mixed"."""
    classes = {d.asset_class for d in datas}
    if classes == {"equity"}:
        return "equity"
    if classes == {"crypto"}:
        return "crypto"
    return "mixed"


def align_returns(datas: list[PriceData], how: str = "inner") -> tuple[pd.DataFrame, list[str]]:
    """Daily LOG returns of adj_close, one column per symbol (input order), plus warnings.

    Prices are first joined on the dates common to ALL series ("inner"), then differenced, so
    when calendars differ (equity 5-day vs crypto 7-day) weekend crypto moves accumulate into
    the next common day.

    The asset-class mix is returned in `df.attrs["asset_class_mix"]` ("equity"|"crypto"|"mixed")
    together with `df.attrs["periods_per_year"]` (252 for equity and mixed, since the common
    calendar is equity days; 365 for all-crypto); `asset_class_mix(datas)` gives the same value
    from the inputs. Warnings cover overlap < 80% of the shortest series, fewer than 250 common
    returns, and sample inputs. DataError if fewer than 30 common returns remain.
    """
    if how != "inner":
        raise InvalidRequest(f"align_returns: unsupported how={how!r}; only 'inner'")
    if not datas:
        raise InvalidRequest("align_returns: no data")
    names = [d.symbol for d in datas]
    if len(set(names)) != len(names):
        raise InvalidRequest("align_returns: duplicate symbols")

    warnings: list[str] = []
    prices = pd.concat([d.frame["adj_close"].rename(d.symbol) for d in datas], axis=1, join="inner")
    prices = prices.sort_index()
    shortest = min(len(d.frame) for d in datas)
    if len(prices) < MIN_OVERLAP_FRACTION * shortest:
        warnings.append(
            f"calendar overlap is only {len(prices)} of {shortest} bars in the shortest series "
            f"({len(prices) / shortest:.0%}, below {MIN_OVERLAP_FRACTION:.0%})"
        )
    n_ret = len(prices) - 1
    if n_ret < MIN_RETURNS_ERROR:
        raise DataError(f"only {max(n_ret, 0)} common returns across {', '.join(names)}; need at least "
                        f"{MIN_RETURNS_ERROR}")
    if n_ret < MIN_RETURNS_WARN:
        warnings.append(f"only {n_ret} common returns (< {MIN_RETURNS_WARN}); dependence estimates are noisy")

    rets = np.log(prices.astype("float64")).diff().iloc[1:]
    rets.index.name = None
    mix = asset_class_mix(datas)
    if mix == "mixed":
        warnings.append("mixed equity/crypto: aligned on common (equity) days; crypto weekend moves are "
                        "accumulated into the next common day; use 252 periods per year")
    samples = [d.symbol for d in datas if d.is_sample]
    if samples:
        warnings.append("SAMPLE data — not real prices: " + ", ".join(samples))
    rets.attrs["asset_class_mix"] = mix
    rets.attrs["periods_per_year"] = 365 if mix == "crypto" else 252
    return rets, warnings
