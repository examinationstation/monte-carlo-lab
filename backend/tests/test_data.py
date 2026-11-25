"""Tests for backend/data. Offline tests fake the fetchers; `network` tests hit real APIs."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

import data
from core.types import PRICE_COLUMNS
from data import cache, clean, loader, sources
from data.errors import DataError, InvalidRequest, RetryableSourceError, SourceUnavailable, UpstreamError
from data.sample import SAMPLE_WARNING, make_sample

START, END = date(2021, 1, 4), date(2021, 1, 29)
REAL_TWELVEDATA = sources.fetch_twelvedata
REAL_CCXT = sources.fetch_ccxt


def raw_frame(n=10, start="2021-01-04", tz=None, freq="B", close0=100.0, adj_ratio=1.0, **over):
    idx = pd.date_range(start, periods=n, freq=freq, tz=tz)
    close = close0 + np.arange(n, dtype=float)
    df = pd.DataFrame({
        "open": close - 0.5, "high": close + 1.0, "low": close - 1.0, "close": close,
        "adj_close": close * adj_ratio, "volume": np.full(n, 1000.0),
    }, index=idx)
    for k, v in over.items():
        df[k] = v
    return df


@pytest.fixture(autouse=True)
def isolated(request, tmp_path, monkeypatch):
    monkeypatch.setattr(cache, "CACHE_ROOT", tmp_path / "prices")
    if request.node.get_closest_marker("network"):
        return  # real fetchers, real backoff sleeps, but still an isolated cache dir
    monkeypatch.setattr(loader, "_sleep", lambda s: None)
    # make sure no test accidentally touches the network
    def boom(*a, **k):
        raise RetryableSourceError("network blocked in offline test")
    for name in ("fetch_yfinance", "fetch_twelvedata", "fetch_ccxt"):
        monkeypatch.setattr(sources, name, boom)


def patch(monkeypatch, name, fn):
    monkeypatch.setattr(sources, name, fn)


def check_contract(f: pd.DataFrame):
    assert tuple(f.columns) == PRICE_COLUMNS
    assert isinstance(f.index, pd.DatetimeIndex)
    assert str(f.index.tz) == "UTC"
    assert (f.index == f.index.normalize()).all()
    assert f.index.is_monotonic_increasing and f.index.is_unique
    assert (f.dtypes == "float64").all()
    assert (f["adj_close"] > 0).all()


# ------------------------------------------------------------------ classify / search
def test_classify():
    assert data.classify("BTC/USD") == "crypto"
    assert data.classify("ETH/USDT") == "crypto"
    assert data.classify("SPY") == "equity"
    assert data.classify("BRK-B") == "equity"
    assert data.classify("^VIX") == "equity"


def test_search_symbols():
    hits = data.search_symbols("spy")
    assert hits[0] == {"symbol": "SPY", "name": "SPDR S&P 500 ETF Trust", "asset_class": "equity", "valid": True}
    assert all(set(h) == {"symbol", "name", "asset_class", "valid"} for h in hits)
    assert [h["symbol"] for h in data.search_symbols("btc")][:1] == ["BTC/USD"]
    assert any(h["symbol"] == "AAPL" for h in data.search_symbols("apple"))
    assert len(data.search_symbols("", limit=5)) == 5
    assert len(data.search_symbols("A", limit=3)) == 3
    unknown = data.search_symbols("ZZZQ")
    assert unknown == [{"symbol": "ZZZQ", "name": "Unverified symbol", "asset_class": "equity", "valid": False}]
    assert data.search_symbols("!!bad!!") == []


# ------------------------------------------------------------------ frame contract
def test_contract_and_timezone_handling(monkeypatch):
    # tz-aware exchange-local index (like yfinance) with shuffled rows and a duplicate
    raw = raw_frame(tz="America/New_York")
    raw = pd.concat([raw.iloc[5:], raw.iloc[:5], raw.iloc[[2]]])
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    pd_ = data.load_prices("SPY", START, END, source="yfinance")
    check_contract(pd_.frame)
    assert len(pd_.frame) == 10
    assert pd_.frame.index[0] == pd.Timestamp("2021-01-04", tz="UTC")
    assert pd_.source == "yfinance" and pd_.is_sample is False and pd_.asset_class == "equity"
    assert any("duplicate" in w for w in pd_.warnings)


def test_adjustment_scaling_of_ohl(monkeypatch):
    raw = raw_frame(adj_ratio=0.5)
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    f = data.load_prices("SPY", START, END, source="yfinance").frame
    np.testing.assert_allclose(f["close"].to_numpy(), raw["close"].to_numpy())  # close stays RAW
    np.testing.assert_allclose(f["adj_close"].to_numpy(), raw["adj_close"].to_numpy())
    for c in ("open", "high", "low"):
        np.testing.assert_allclose(f[c].to_numpy(), raw[c].to_numpy() * 0.5)


def test_split_like_jump_warns(monkeypatch):
    raw = raw_frame()
    raw.iloc[5:, raw.columns.get_indexer(["adj_close"])] *= 0.4  # -60% overnight, unadjusted split
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    p = data.load_prices("SPY", START, END, source="yfinance")
    assert any("beyond" in w and "split" in w for w in p.warnings)


def test_nan_rows_dropped_with_warning(monkeypatch):
    raw = raw_frame()
    raw.iloc[2, raw.columns.get_loc("adj_close")] = np.nan
    raw.iloc[7, raw.columns.get_loc("adj_close")] = np.nan
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    p = data.load_prices("SPY", START, END, source="yfinance")
    assert len(p.frame) == 8
    assert not p.frame.isna().any().any()
    assert any("dropped 2 row(s) with NaN adj_close" in w for w in p.warnings)


def test_range_clipped_inclusive(monkeypatch):
    raw = raw_frame(n=40)
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    f = data.load_prices("SPY", date(2021, 1, 6), date(2021, 1, 8), source="yfinance").frame
    assert list(f.index.date) == [date(2021, 1, 6), date(2021, 1, 7), date(2021, 1, 8)]


def test_empty_raises_dataerror(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())
    with pytest.raises(DataError, match="no data"):
        data.load_prices("SPY", START, END, source="yfinance")


def test_all_nan_after_cleaning_raises(monkeypatch):
    raw = raw_frame(adj_close=np.nan)
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    with pytest.raises(DataError, match=r"no data for SPY between 2021-01-04 and 2021-01-29"):
        data.load_prices("SPY", START, END, source="yfinance")


def test_single_row_and_nonpositive_raise(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw_frame(n=1))
    with pytest.raises(DataError, match="fewer than 2"):
        data.load_prices("SPY", START, END, source="yfinance")
    bad = raw_frame()
    bad.iloc[3, bad.columns.get_loc("adj_close")] = 0.0
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: bad)
    with pytest.raises(DataError, match="non-positive"):
        data.load_prices("SPY", START, END, source="yfinance")


def test_start_after_end_and_unknown_source():
    with pytest.raises(DataError):
        data.load_prices("SPY", END, START)
    with pytest.raises(DataError, match="unknown source"):
        data.load_prices("SPY", START, END, source="bloomberg")


def test_datetime_inputs_accepted(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw_frame())
    p = data.load_prices("SPY", datetime(2021, 1, 4, 15), datetime(2021, 1, 29, 1), source="yfinance")
    assert len(p.frame) == 10


# ------------------------------------------------------------------ sources / auto
def test_twelvedata_warning_and_no_key(monkeypatch):
    patch(monkeypatch, "fetch_twelvedata", lambda s, a, b: raw_frame())
    p = data.load_prices("SPY", START, END, source="twelvedata")
    assert "twelvedata: prices not dividend-adjusted" in p.warnings
    monkeypatch.setattr(sources, "fetch_twelvedata", REAL_TWELVEDATA)  # real fetcher, no key
    monkeypatch.delenv("TWELVEDATA_API_KEY", raising=False)
    monkeypatch.setattr(sources, "load_env", lambda: None)
    with pytest.raises(SourceUnavailable, match="TWELVEDATA_API_KEY"):
        sources.fetch_twelvedata("SPY", START, END)


def test_ccxt_rejects_equity(monkeypatch):
    monkeypatch.setattr(sources, "fetch_ccxt", REAL_CCXT)
    with pytest.raises(SourceUnavailable):
        sources.fetch_ccxt("SPY", START, END)


def test_auto_equity_order_and_fallback(monkeypatch):
    calls = []

    def yf_fail(s, a, b):
        calls.append("yfinance")
        raise RetryableSourceError("yahoo down")

    def td_ok(s, a, b):
        calls.append("twelvedata")
        return raw_frame()

    patch(monkeypatch, "fetch_yfinance", yf_fail)
    patch(monkeypatch, "fetch_twelvedata", td_ok)
    p = data.load_prices("SPY", START, END)
    assert p.source == "twelvedata" and not p.is_sample
    assert calls.count("yfinance") == 4  # 1 try + 3 retries
    assert calls[-1] == "twelvedata"


def test_auto_crypto_order(monkeypatch):
    calls = []

    def ccxt_ok(s, a, b):
        calls.append("ccxt")
        return raw_frame(n=10, freq="D")

    def yf_ok(s, a, b):
        calls.append("yfinance")
        return raw_frame(n=10, freq="D")

    def yf_fail(s, a, b):
        calls.append("yfinance")
        raise RetryableSourceError("yahoo down")

    # yfinance is tried first; ccxt is not touched when it succeeds
    patch(monkeypatch, "fetch_ccxt", ccxt_ok)
    patch(monkeypatch, "fetch_yfinance", yf_ok)
    p = data.load_prices("BTC/USD", START, END)
    assert p.source == "yfinance" and p.asset_class == "crypto"
    assert calls == ["yfinance"]
    assert any(d.weekday() >= 5 for d in p.frame.index)  # weekends kept

    # ccxt is the fallback
    calls.clear()
    patch(monkeypatch, "fetch_yfinance", yf_fail)
    q = data.load_prices("BTC/USD", START, END, refresh=True)
    assert q.source == "ccxt"
    assert calls == ["yfinance"] * 4 + ["ccxt"]


def test_auto_falls_back_to_flagged_sample(monkeypatch):
    p = data.load_prices("SPY", START, END)  # every fake fetcher raises
    assert p.is_sample is True and p.source == "sample"
    assert SAMPLE_WARNING in p.warnings
    joined = " ".join(p.warnings)
    assert "yfinance:" in joined and "twelvedata:" in joined
    check_contract(p.frame)


def test_explicit_real_source_never_falls_back(monkeypatch):
    with pytest.raises(DataError, match="yfinance"):
        data.load_prices("SPY", START, END, source="yfinance")


def test_retry_backoff_schedule(monkeypatch):
    sleeps = []
    monkeypatch.setattr(loader, "_sleep", sleeps.append)
    with pytest.raises(DataError):
        data.load_prices("SPY", START, END, source="yfinance")
    assert sleeps == [0.5, 1.0, 2.0]


def test_empty_result_is_a_failure_and_not_retried_forever(monkeypatch):
    n = {"c": 0}

    def empty(s, a, b):
        n["c"] += 1
        return pd.DataFrame()

    patch(monkeypatch, "fetch_yfinance", empty)
    with pytest.raises(DataError, match="no data"):
        data.load_prices("SPY", START, END, source="yfinance")
    assert n["c"] == 2
    p = data.load_prices("SPY", START, END)  # auto: yfinance empty, twelvedata raises -> sample
    assert p.is_sample


def test_transient_then_success(monkeypatch):
    n = {"c": 0}

    def flaky(s, a, b):
        n["c"] += 1
        if n["c"] < 3:
            raise RetryableSourceError("blip")
        return raw_frame()

    patch(monkeypatch, "fetch_yfinance", flaky)
    p = data.load_prices("SPY", START, END, source="yfinance")
    assert n["c"] == 3 and not p.is_sample


class _FakeKraken:
    """Serves daily candles from `first_day`, 5 per page, like a paginated exchange."""
    first_day = pd.Timestamp("2024-01-01", tz="UTC")

    def __init__(self, cfg=None):
        pass

    def fetch_ohlcv(self, symbol, tf, since=None, limit=None):
        day = 86_400_000
        t0 = int(self.first_day.timestamp() * 1000)
        t = max(since, t0)
        last = int(pd.Timestamp("2024-02-29", tz="UTC").timestamp() * 1000)
        out = []
        while t <= last and len(out) < 5:
            i = (t - t0) // day
            c = 100.0 + i
            out.append([t, c - 1, c + 2, c - 2, c, 10.0])
            t += day
        return out


def test_ccxt_pagination_and_history_gap(monkeypatch):
    import ccxt
    monkeypatch.setattr(sources, "fetch_ccxt", REAL_CCXT)
    monkeypatch.setattr(sources, "load_env", lambda: None)
    monkeypatch.setenv("CCXT_EXCHANGE", "kraken")
    monkeypatch.setattr(ccxt, "kraken", _FakeKraken)
    p = data.load_prices("BTC/USD", date(2024, 1, 1), date(2024, 1, 31), source="ccxt")
    assert len(p.frame) == 31 and p.source == "ccxt"  # 7 pages stitched, no dupes
    assert (p.frame.index.day_of_week >= 5).any()
    # requested start earlier than the exchange can serve -> clear error, auto falls through
    with pytest.raises(DataError, match="starts 2024-01-01"):
        data.load_prices("BTC/USD", date(2023, 6, 1), date(2024, 1, 31), source="ccxt")
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: raw_frame(n=10, freq="D", start=str(a)))
    q = data.load_prices("BTC/USD", date(2023, 6, 1), date(2023, 6, 10), source="auto")
    assert q.source == "yfinance"


def test_yf_symbol_map():
    assert sources.yf_symbol("BTC/USD") == "BTC-USD"
    assert sources.yf_symbol("ETH/USDT") == "ETH-USD"
    assert sources.yf_symbol("BRK-B") == "BRK-B"


def test_token_bucket_limits_rate():
    t = {"now": 0.0}
    slept = []

    def sleep(s):
        slept.append(s)
        t["now"] += s

    b = sources.TokenBucket(8, clock=lambda: t["now"], sleep=sleep)
    for _ in range(8):
        b.acquire()
    assert slept == []          # burst of 8 is free
    b.acquire()                 # 9th must wait 60/8 = 7.5 s
    assert slept and sum(slept) == pytest.approx(7.5)


# ------------------------------------------------------------------ sample
def test_sample_deterministic_and_flagged():
    a = data.load_prices("SPY", date(2020, 1, 1), date(2020, 12, 31), source="sample")
    b = data.load_prices("SPY", date(2020, 1, 1), date(2020, 12, 31), source="sample")
    pd.testing.assert_frame_equal(a.frame, b.frame)
    assert a.is_sample and a.source == "sample" and SAMPLE_WARNING in a.warnings
    check_contract(a.frame)
    other = data.load_prices("QQQ", date(2020, 1, 1), date(2020, 12, 31), source="sample")
    assert not np.allclose(a.frame["adj_close"].to_numpy()[:50], other.frame["adj_close"].to_numpy()[:50])


def test_sample_stable_across_ranges_and_valid_ohlc():
    a = make_sample("SPY", date(2020, 1, 1), date(2020, 12, 31))
    b = make_sample("SPY", date(2020, 6, 1), date(2021, 6, 30))
    common = a.index.intersection(b.index)
    pd.testing.assert_frame_equal(a.loc[common], b.loc[common])
    assert (a["high"] >= a[["open", "close"]].max(axis=1) - 1e-9).all()
    assert (a["low"] <= a[["open", "close"]].min(axis=1) + 1e-9).all()


def test_sample_calendars():
    eq = data.load_prices("SPY", date(2024, 1, 1), date(2024, 1, 31), source="sample").frame
    cr = data.load_prices("BTC/USD", date(2024, 1, 1), date(2024, 1, 31), source="sample").frame
    assert (eq.index.day_of_week < 5).all()
    assert len(eq) == 21  # Jan 2024: 23 weekdays minus New Year + MLK
    assert len(cr) == 31 and (cr.index.day_of_week >= 5).any()


def test_sample_not_cached():
    data.load_prices("SPY", START, END, source="sample")
    assert not list(cache.CACHE_ROOT.rglob("*.parquet"))


# ------------------------------------------------------------------ cache
def test_cache_path_slug_and_location():
    p = data.cache_path("ccxt", "BTC/USD", "1d", date(2024, 1, 1), date(2024, 1, 31))
    assert p.name == "crypto_BTC-USD_1d_2024-01-01_2024-01-31.parquet"
    assert p.parent.name == "ccxt"
    assert p.is_relative_to(cache.CACHE_ROOT.resolve())
    assert data.cache_path("yfinance", "^VIX", "1d", START, END).name.startswith("equity_^VIX_")
    assert data.cache_path("yfinance", "brk b!", "1d", START, END).name.startswith("equity_BRKB_")


def test_default_cache_root_independent_of_cwd():
    import importlib
    from pathlib import Path
    src = Path(cache.__file__).resolve()
    mod = importlib.reload(cache)  # re-evaluates the unpatched default
    assert mod.CACHE_ROOT == src.parent.parent / ".cache" / "prices"


def test_cache_path_traversal_guard():
    for bad in ("../../etc/passwd", "..", "../x", "/", "..\\..\\x"):
        try:
            p = data.cache_path("yfinance", bad, "1d", START, END)
        except DataError:
            continue
        assert p.is_relative_to(cache.CACHE_ROOT.resolve())
        assert "/" not in p.name and "\\" not in p.name
    p = data.cache_path("../../evil", "SPY", "1d", START, END)
    assert p.is_relative_to(cache.CACHE_ROOT.resolve())
    with pytest.raises(DataError):
        data.cache_path("yfinance", "!!!", "1d", START, END)


def test_cache_round_trip_and_no_refetch(monkeypatch):
    n = {"c": 0}

    def fetch(s, a, b):
        n["c"] += 1
        return raw_frame(adj_close=raw_frame().close * 0.9)

    patch(monkeypatch, "fetch_yfinance", fetch)
    first = data.load_prices("SPY", START, END, source="yfinance")
    path = data.cache_path("yfinance", "SPY", "1d", START, END)
    assert path.exists()
    second = data.load_prices("SPY", START, END, source="yfinance")
    assert n["c"] == 1
    pd.testing.assert_frame_equal(first.frame, second.frame)
    assert second.warnings == first.warnings and not second.is_sample
    data.load_prices("SPY", START, END, source="yfinance", refresh=True)
    assert n["c"] == 2


def test_cache_serves_auto_when_network_down(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw_frame())
    data.load_prices("SPY", START, END, source="yfinance")
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: (_ for _ in ()).throw(RetryableSourceError("x")))
    p = data.load_prices("SPY", START, END)
    assert p.source == "yfinance" and not p.is_sample


def test_cache_staleness_when_end_is_today(monkeypatch):
    import os
    import time
    today = date.today()
    start = today - timedelta(days=20)
    n = {"c": 0}

    def fetch(s, a, b):
        n["c"] += 1
        return raw_frame(n=14, start=str(a))

    patch(monkeypatch, "fetch_yfinance", fetch)
    data.load_prices("SPY", start, today, source="yfinance")
    data.load_prices("SPY", start, today, source="yfinance")
    assert n["c"] == 1
    path = data.cache_path("yfinance", "SPY", "1d", start, today)
    old = time.time() - 13 * 3600
    os.utime(path, (old, old))
    data.load_prices("SPY", start, today, source="yfinance")
    assert n["c"] == 2
    # historical end: a file written AFTER the end day finished stays fresh forever...
    n["c"] = 0
    data.load_prices("SPY", START, END, source="yfinance")
    p2 = data.cache_path("yfinance", "SPY", "1d", START, END)
    os.utime(p2, (old - 10**7, old - 10**7))  # still long after END (2021)
    data.load_prices("SPY", START, END, source="yfinance")
    assert n["c"] == 1
    # ...but one written during the end day itself may hold a partial bar -> refetched
    midday = datetime(END.year, END.month, END.day, 15, tzinfo=timezone.utc).timestamp()
    os.utime(p2, (midday, midday))
    data.load_prices("SPY", START, END, source="yfinance")
    assert n["c"] == 2
    # direct unit check of the rule
    next_day = datetime(END.year, END.month, END.day, tzinfo=timezone.utc) + timedelta(days=1)
    os.utime(p2, (next_day.timestamp(), next_day.timestamp()))
    assert cache.is_fresh(p2, END)
    os.utime(p2, (next_day.timestamp() - 1, next_day.timestamp() - 1))
    assert not cache.is_fresh(p2, END)


def test_cache_path_separates_crypto_and_equity():
    a = data.cache_path("yfinance", "BTC/USD", "1d", START, END)
    b = data.cache_path("yfinance", "BTC-USD", "1d", START, END)
    assert a != b and a.name.startswith("crypto_BTC-USD_") and b.name.startswith("equity_BTC-USD_")


def test_nonpositive_ohl_rows_dropped(monkeypatch):
    raw = raw_frame()
    raw.iloc[1, raw.columns.get_loc("open")] = 0.0
    raw.iloc[4, raw.columns.get_loc("low")] = -1.0
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw)
    p = data.load_prices("SPY", START, END, source="yfinance")
    assert len(p.frame) == 8 and (p.frame[["open", "high", "low"]] > 0).all().all()
    assert any("dropped 2 row(s) with non-positive open/high/low" in w for w in p.warnings)


def test_error_hierarchy_and_classification(monkeypatch):
    assert issubclass(InvalidRequest, DataError) and issubclass(UpstreamError, SourceUnavailable)
    assert issubclass(SourceUnavailable, DataError)
    with pytest.raises(InvalidRequest):
        data.load_prices("SPY", END, START)
    with pytest.raises(InvalidRequest):
        data.load_prices("SPY", START, END, source="bloomberg")
    # transient failures (fake fetchers raise RetryableSourceError) -> UpstreamError, not plain DataError
    with pytest.raises(UpstreamError):
        data.load_prices("SPY", START, END, source="yfinance")
    # empty result stays a plain DataError ("no data"), not upstream
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())
    with pytest.raises(DataError) as ei:
        data.load_prices("SPY", START, END, source="yfinance")
    assert not isinstance(ei.value, SourceUnavailable)


def test_auto_sample_warning_distinguishes_upstream_outage(monkeypatch):
    p = data.load_prices("SPY", START, END)  # both fake fetchers raise transient errors
    assert p.is_sample and any("upstream data sources unavailable" in w for w in p.warnings)
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())
    q = data.load_prices("SPY", START, END)  # yfinance: no data -> generic wording
    assert q.is_sample
    assert not any("upstream data sources unavailable" in w for w in q.warnings)
    assert any("all real sources failed" in w for w in q.warnings)


def test_corrupt_cache_is_refetched(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw_frame())
    data.load_prices("SPY", START, END, source="yfinance")
    path = data.cache_path("yfinance", "SPY", "1d", START, END)
    path.write_bytes(b"not parquet")
    p = data.load_prices("SPY", START, END, source="yfinance")
    assert len(p.frame) == 10


def test_cache_write_failure_does_not_break_load(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: raw_frame())
    monkeypatch.setattr(cache, "write", lambda *a, **k: False)
    assert len(data.load_prices("SPY", START, END, source="yfinance").frame) == 10


def test_clean_helpers_direct():
    f, w = clean.finalize(raw_frame(), "SPY", START, END)
    check_contract(f)
    assert w == []


# ------------------------------------------------------------------ network
@pytest.mark.network
def test_network_spy_yfinance_2020():
    p = data.load_prices("SPY", date(2020, 1, 1), date(2020, 12, 31), source="yfinance", refresh=True)
    assert p.source == "yfinance" and not p.is_sample
    assert 250 <= len(p.frame) <= 256
    assert (p.frame["adj_close"] > 0).all()
    check_contract(p.frame)
    # SPY paid dividends: adj_close below raw close early in 2020, open scaled accordingly
    assert p.frame["adj_close"].iloc[0] < p.frame["close"].iloc[0]


@pytest.mark.network
def test_network_btc_auto_january_2024():
    p = data.load_prices("BTC/USD", date(2024, 1, 1), date(2024, 1, 31), source="auto", refresh=True)
    assert not p.is_sample, p.warnings
    assert len(p.frame) == 31
    assert (p.frame.index.day_of_week >= 5).any()
    check_contract(p.frame)





# ------------------------------------------------------------------ unknown symbol vs outage (auto)
def test_auto_unknown_symbol_raises_not_sample(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())

    def td_nf(s, a, b):
        raise DataError("twelvedata error 400: symbol not found")

    patch(monkeypatch, "fetch_twelvedata", td_nf)
    with pytest.raises(DataError, match=r"unknown symbol ZZZQ \(tried yfinance, twelvedata\)"):
        data.load_prices("ZZZQ", START, END)


def test_auto_unknown_symbol_missing_td_key_still_not_found(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())

    def td_nokey(s, a, b):
        raise SourceUnavailable("TWELVEDATA_API_KEY is not set")

    patch(monkeypatch, "fetch_twelvedata", td_nokey)
    with pytest.raises(DataError, match="unknown symbol ZZZQ"):
        data.load_prices("ZZZQ", START, END)


def test_auto_empty_plus_upstream_outage_still_samples(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())  # twelvedata: transient boom
    p = data.load_prices("SPY", START, END)
    assert p.is_sample and SAMPLE_WARNING in p.warnings


def test_auto_crypto_unknown_pair_raises(monkeypatch):
    patch(monkeypatch, "fetch_yfinance", lambda s, a, b: pd.DataFrame())

    def ccxt_nf(s, a, b):
        raise DataError("kraken has no market ZZZ/USD")

    patch(monkeypatch, "fetch_ccxt", ccxt_nf)
    with pytest.raises(DataError, match="unknown symbol ZZZ/USD"):
        data.load_prices("ZZZ/USD", START, END)


def test_explicit_sample_still_works_for_unknown_symbol():
    p = data.load_prices("ZZZQ", START, END, source="sample")
    assert p.is_sample
