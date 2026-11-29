"""Raw fetchers. Each returns a DataFrame with lower-case columns
open/high/low/close/adj_close/volume and a (naive or tz-aware) DatetimeIndex, un-cleaned.

Fetchers raise RetryableSourceError (or requests/OS errors) for transient failures and
SourceUnavailable / DataError for permanent ones. Retrying, cleaning and caching live in loader.py.
"""
from __future__ import annotations

import re

import os
import threading
import time
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

from .errors import DataError, RetryableSourceError, SourceUnavailable
from .symbols import classify

REPO_ROOT = Path(__file__).resolve().parents[2]
TWELVEDATA_URL = "https://api.twelvedata.com/time_series"
TWELVEDATA_MAX_OUTPUT = 5000
HTTP_TIMEOUT = 20


def load_env() -> None:
    """Load repo-root .env (if present). Existing environment variables win."""
    try:
        from dotenv import load_dotenv
        load_dotenv(REPO_ROOT / ".env", override=False)
    except Exception:
        pass


# ----------------------------------------------------------------------- rate limiter
class TokenBucket:
    """Thread-safe token bucket: `capacity` tokens, refilled at `rate_per_min`/60 per second."""

    def __init__(self, rate_per_min: float, capacity: int | None = None,
                 clock=time.monotonic, sleep=time.sleep):
        self.rate = rate_per_min / 60.0
        self.capacity = float(capacity if capacity is not None else max(1, int(rate_per_min)))
        self._tokens = self.capacity
        self._clock, self._sleep = clock, sleep
        self._last = clock()
        self._lock = threading.Lock()

    def acquire(self) -> None:
        while True:
            with self._lock:
                now = self._clock()
                self._tokens = min(self.capacity, self._tokens + (now - self._last) * self.rate)
                self._last = now
                if self._tokens >= 1.0:
                    self._tokens -= 1.0
                    return
                wait = (1.0 - self._tokens) / self.rate
            self._sleep(wait)


_twelvedata_bucket = TokenBucket(8)


# ----------------------------------------------------------------------- yfinance
# A US class share: letters, a dot, then class A or B, e.g. BRK.B. One-letter exchange suffixes such as
# VOD.L or 7203.T are not matched, so they keep the dot Yahoo expects.
_CLASS_SHARE = re.compile(r"^([A-Z]{1,5})\.([AB])$")


def yf_symbol(symbol: str) -> str:
    """BTC/USD -> BTC-USD (USDT/USDC quotes map to USD, which is what Yahoo lists).
    A one-letter class share maps to Yahoo's dash form (BRK.B -> BRK-B, BF.B -> BF-B); exchange
    suffixes keep their dot because Yahoo lists them that way (VOD.L, 7203.T, SHOP.TO)."""
    if "/" not in symbol:
        return _CLASS_SHARE.sub(r"\1-\2", symbol)
    base, quote = symbol.split("/", 1)
    if quote in ("USDT", "USDC", "BUSD", "DAI"):
        quote = "USD"
    return f"{base}-{quote}"


def fetch_yfinance(symbol: str, start: date, end: date) -> pd.DataFrame:
    try:
        import yfinance as yf
    except ImportError as e:  # pragma: no cover
        raise SourceUnavailable(f"yfinance not installed: {e}") from e
    try:
        raw = yf.Ticker(yf_symbol(symbol)).history(
            start=start.isoformat(),
            end=(end + timedelta(days=1)).isoformat(),  # yfinance end is exclusive
            interval="1d",
            auto_adjust=False,
            actions=False,
            raise_errors=False,
            timeout=HTTP_TIMEOUT,
        )
    except Exception as e:
        raise RetryableSourceError(f"{type(e).__name__}: {e}") from e
    if raw is None or len(raw) == 0:
        return pd.DataFrame()
    if isinstance(raw.columns, pd.MultiIndex):  # yf.download-style frames: (field, ticker)
        raw = raw.copy()
        raw.columns = raw.columns.get_level_values(0)
    return _lower(raw)


def _lower(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    out.columns = [str(c).strip().lower().replace(" ", "_") for c in out.columns]
    return out


# ----------------------------------------------------------------------- twelvedata
def fetch_twelvedata(symbol: str, start: date, end: date) -> pd.DataFrame:
    load_env()
    key = os.environ.get("TWELVEDATA_API_KEY", "").strip()
    if not key:
        raise SourceUnavailable("TWELVEDATA_API_KEY is not set (add it to .env)")
    import requests

    frames: list[pd.DataFrame] = []
    cur = start
    for _ in range(50):  # pagination safety cap (50 * 5000 bars)
        _twelvedata_bucket.acquire()
        try:
            resp = requests.get(
                TWELVEDATA_URL,
                params={
                    "symbol": symbol, "interval": "1day", "start_date": cur.isoformat(),
                    "end_date": end.isoformat(), "outputsize": TWELVEDATA_MAX_OUTPUT,
                    "order": "ASC", "timezone": "UTC", "apikey": key,
                },
                timeout=HTTP_TIMEOUT,
            )
        except requests.RequestException as e:
            raise RetryableSourceError(f"{type(e).__name__}: {e}") from e
        if resp.status_code in (429, 500, 502, 503, 504):
            raise RetryableSourceError(f"HTTP {resp.status_code}")
        try:
            body = resp.json()
        except ValueError as e:
            raise RetryableSourceError(f"non-JSON reply (HTTP {resp.status_code})") from e
        if body.get("status") == "error" or "values" not in body:
            code = body.get("code")
            msg = body.get("message", "unknown error")
            if code == 429:
                raise RetryableSourceError(f"rate limited: {msg}")
            if code in (401, 403):
                raise SourceUnavailable(f"twelvedata auth/plan error: {msg}")
            raise DataError(f"twelvedata error {code}: {msg}")
        values = body["values"]
        if not values:
            break
        df = pd.DataFrame(values)
        df.index = pd.to_datetime(df.pop("datetime"))
        frames.append(df)
        if len(values) < TWELVEDATA_MAX_OUTPUT:
            break
        nxt = df.index.max().date() + timedelta(days=1)
        if nxt <= cur or nxt > end:
            break
        cur = nxt
    if not frames:
        return pd.DataFrame()
    out = pd.concat(frames)
    out = out.apply(pd.to_numeric, errors="coerce")
    out["adj_close"] = out["close"]  # not dividend adjusted; loader adds the warning
    return out


# ----------------------------------------------------------------------- ccxt
def fetch_ccxt(symbol: str, start: date, end: date) -> pd.DataFrame:
    if classify(symbol) != "crypto":
        raise SourceUnavailable(f"ccxt only supports crypto pairs like BTC/USD, got {symbol}")
    load_env()
    try:
        import ccxt
    except ImportError as e:  # pragma: no cover
        raise SourceUnavailable(f"ccxt not installed: {e}") from e
    name = os.environ.get("CCXT_EXCHANGE", "kraken").strip().lower() or "kraken"
    if name not in ccxt.exchanges:
        raise SourceUnavailable(f"unknown ccxt exchange {name!r} (env CCXT_EXCHANGE)")
    ex = getattr(ccxt, name)({"enableRateLimit": True, "timeout": HTTP_TIMEOUT * 1000})
    day_ms = 86_400_000
    since = since0 = int(pd.Timestamp(start, tz="UTC").timestamp() * 1000)
    end_ms = int((pd.Timestamp(end, tz="UTC").timestamp() * 1000)) + day_ms - 1
    rows: list[list[float]] = []
    try:
        for _ in range(500):
            batch = ex.fetch_ohlcv(symbol, "1d", since=since)
            if not batch:
                break
            rows.extend(batch)
            last_ts = int(batch[-1][0])
            if last_ts >= end_ms or last_ts + day_ms <= since:
                break
            since = last_ts + day_ms
    except ccxt.NetworkError as e:
        raise RetryableSourceError(f"{type(e).__name__}: {e}") from e
    except ccxt.BadSymbol as e:
        raise DataError(f"{name} has no market {symbol}: {e}") from e
    except ccxt.BaseError as e:
        raise RetryableSourceError(f"{type(e).__name__}: {e}") from e
    if not rows:
        return pd.DataFrame()
    first_ts = min(int(r[0]) for r in rows)
    if first_ts > since0 + 2 * day_ms:
        # e.g. Kraken only serves the latest ~720 daily candles regardless of `since`
        got = pd.Timestamp(first_ts, unit="ms", tz="UTC").date()
        raise DataError(f"{name} history for {symbol} starts {got}, after requested start {start}")
    df = pd.DataFrame(rows, columns=["ts", "open", "high", "low", "close", "volume"])
    df.index = pd.to_datetime(df.pop("ts"), unit="ms", utc=True)
    df = df[~df.index.duplicated(keep="last")]
    df["adj_close"] = df["close"]
    return df
