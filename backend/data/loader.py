"""load_prices: source selection, retries, cleaning, caching, sample fallback."""
from __future__ import annotations

import time
from datetime import date, datetime

import pandas as pd
import requests

from core.types import PriceData

from . import cache, clean, sources
from .errors import DataError, InvalidRequest, NoData, RetryableSourceError, SourceUnavailable, UpstreamError
from .sample import SAMPLE_WARNING, make_sample
from .symbols import classify

INTERVAL = "1d"
BACKOFF_S = (0.5, 1.0, 2.0)
REAL_SOURCES = ("yfinance", "twelvedata", "ccxt")
VALID_SOURCES = ("auto", "sample") + REAL_SOURCES
_FETCHERS = {"yfinance": "fetch_yfinance", "twelvedata": "fetch_twelvedata", "ccxt": "fetch_ccxt"}
_sleep = time.sleep  # monkeypatched in tests
_TRANSIENT = (RetryableSourceError, requests.RequestException, ConnectionError, TimeoutError)


def _as_date(d) -> date:
    return d.date() if isinstance(d, datetime) else d


def _fetch_with_retries(source: str, symbol: str, start: date, end: date) -> pd.DataFrame:
    """Call a fetcher, retrying transient errors 3x (0.5s, 1s, 2s). An empty result counts as a
    failure; it is retried once (providers sometimes return empty on a hiccup) then given up."""
    fn = getattr(sources, _FETCHERS[source])  # looked up at call time (patchable)
    last = "unknown error"
    empties = 0
    for attempt in range(len(BACKOFF_S) + 1):
        try:
            raw = fn(symbol, start, end)
            if raw is not None and len(raw) > 0:
                return raw
            last = "empty result"
            empties += 1
            if empties > 1:
                break
        except _TRANSIENT as e:
            last = f"{type(e).__name__}: {e}"
        if attempt < len(BACKOFF_S):
            _sleep(BACKOFF_S[attempt])
    if last == "empty result":
        raise NoData(f"no data returned for {symbol} between {start} and {end}")
    raise UpstreamError(f"{last} (gave up after {attempt + 1} attempt(s))")


def _load_real(source: str, symbol: str, start: date, end: date, refresh: bool) -> PriceData:
    asset = classify(symbol)
    path = cache.cache_path(source, symbol, INTERVAL, start, end)
    if not refresh and cache.is_fresh(path, end):
        cached = cache.read(path)
        if cached is not None and not cached.empty:
            warns = list(cached.attrs.get("warnings", []))
            frame = cached.copy()
            frame.attrs = {}
            return PriceData(symbol, asset, source, frame, False, warns)

    raw = _fetch_with_retries(source, symbol, start, end)
    frame, warns = clean.finalize(raw, symbol, start, end)
    raw_warns = list(getattr(raw, "attrs", {}).get("warnings", []))
    if source == "twelvedata":
        raw_warns.append("twelvedata: prices not dividend-adjusted")
    warns = raw_warns + warns
    cache.write(path, frame, warns)
    return PriceData(symbol, asset, source, frame, False, warns)


def _load_sample(symbol: str, start: date, end: date, extra: list[str]) -> PriceData:
    frame, warns = clean.finalize(make_sample(symbol, start, end), symbol, start, end)
    return PriceData(symbol, classify(symbol), "sample", frame, True, [SAMPLE_WARNING] + extra + warns)


def load_prices(symbol: str, start: date, end: date, source: str = "auto",
                refresh: bool = False) -> PriceData:
    """Load daily prices for [start, end] inclusive as a PriceData (see core.types contract).

    source="auto": equity -> yfinance, twelvedata; crypto -> yfinance, ccxt; if every real source
    is UNAVAILABLE (network / rate limit / outage), falls back to deterministic SAMPLE data
    (is_sample=True, warnings list each failure). If the sources answered "no such symbol / no rows"
    it raises DataError ("unknown symbol X (tried ...)") instead of inventing data.
    An explicit real source never falls back: its error is raised (DataError / SourceUnavailable).
    """
    symbol = symbol.strip().upper()
    start, end = _as_date(start), _as_date(end)
    if source not in VALID_SOURCES:
        raise InvalidRequest(f"unknown source {source!r}; use one of {', '.join(VALID_SOURCES)}")
    if start > end:
        raise InvalidRequest(f"start {start} is after end {end}")

    if source == "sample":
        return _load_sample(symbol, start, end, [])

    if source == "auto":
        order = ("yfinance", "ccxt") if classify(symbol) == "crypto" else ("yfinance", "twelvedata")
    else:
        order = (source,)

    errors: list[str] = []
    all_unavailable = True  # every failure so far was upstream/unavailable, not "no data"
    not_found = 0           # sources that definitively answered "no such symbol / no rows"
    blocked = False         # something transient/unexpected happened: cannot claim "not found"
    for s in order:
        try:
            return _load_real(s, symbol, start, end, refresh)
        except DataError as e:  # includes SourceUnavailable / UpstreamError
            if source != "auto":
                raise type(e)(f"{s}: {e}") from e
            all_unavailable &= isinstance(e, SourceUnavailable)
            if isinstance(e, UpstreamError):
                blocked = True      # network / rate limit: the symbol may well exist
            elif not isinstance(e, SourceUnavailable):
                not_found += 1      # plain DataError: the source answered "no data"
            # else: permanent config gap (missing key, unsupported asset class): abstains
            errors.append(f"{s}: {e}")
        except Exception as e:  # defensive: a fetcher bug must not kill auto mode
            if source != "auto":
                raise DataError(f"{s}: {type(e).__name__}: {e}") from e
            all_unavailable = False
            blocked = True
            errors.append(f"{s}: {type(e).__name__}: {e}")

    if not_found and not blocked:
        # every source that could answer said it has no such symbol / no rows: do NOT invent data
        raise NoData(f"unknown symbol {symbol} (tried {', '.join(order)}), or no trading data in "
                     f"{start} to {end}, or the provider returned nothing (rate limit?): "
                     + " | ".join(errors))

    lead = ("upstream data sources unavailable, using sample data instead: " if all_unavailable
            else "all real sources failed, using sample data instead: ")
    return _load_sample(symbol, start, end, [lead + " | ".join(errors)])

