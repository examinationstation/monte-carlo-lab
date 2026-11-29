"""Tests for data.load_many / data.align_returns."""
from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd
import pytest

import data
from core.types import PriceData
from data import cache, loader, sources
from data.errors import DataError, InvalidRequest, RetryableSourceError, UpstreamError

S, E = date(2020, 1, 1), date(2021, 12, 31)


@pytest.fixture(autouse=True)
def isolated(request, tmp_path, monkeypatch):
    monkeypatch.setattr(cache, "CACHE_ROOT", tmp_path / "prices")
    if request.node.get_closest_marker("network"):
        return
    monkeypatch.setattr(loader, "_sleep", lambda s: None)


def pdata(symbol, dates, closes, asset="equity", sample=False):
    idx = pd.DatetimeIndex(pd.to_datetime(dates), tz="UTC")
    c = np.asarray(closes, dtype=float)
    f = pd.DataFrame({"open": c, "high": c, "low": c, "close": c, "adj_close": c,
                      "volume": np.ones(len(c))}, index=idx)
    return PriceData(symbol, asset, "sample" if sample else "yfinance", f, sample, [])


def test_load_many_order_preserved():
    syms = ["QQQ", "BTC/USD", "SPY", "AAPL", "ETH/USD"]
    out = data.load_many(syms, S, E, source="sample", max_workers=3)
    assert [d.symbol for d in out] == syms
    assert [d.asset_class for d in out] == ["equity", "crypto", "equity", "equity", "crypto"]
    assert all(d.is_sample for d in out)


def test_load_many_failure_names_symbol_and_class(monkeypatch):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: (_ for _ in ()).throw(RetryableSourceError("x")))
    with pytest.raises(UpstreamError, match=r"^SPY: yfinance:"):
        data.load_many(["SPY", "QQQ"], S, E, source="yfinance")
    with pytest.raises(InvalidRequest, match="SPY"):
        data.load_many(["SPY", "SPY"], S, E, source="sample")
    with pytest.raises(InvalidRequest):
        data.load_many([], S, E)


def test_load_many_second_symbol_fails_is_named(monkeypatch):
    good = pdata("SPY", pd.bdate_range("2021-01-04", periods=10).strftime("%Y-%m-%d"), np.linspace(1, 2, 10))

    def fetch(s, a, b):
        if s == "QQQ":
            return pd.DataFrame()  # no data
        return good.frame

    monkeypatch.setattr(sources, "fetch_yfinance", fetch)
    with pytest.raises(DataError, match=r"^QQQ: yfinance: no data") as ei:
        data.load_many(["SPY", "QQQ"], date(2021, 1, 4), date(2021, 1, 29), source="yfinance")
    assert type(ei.value) is data.NoData  # A1-7: empty range is NoData (404); other DataErrors are 422


def test_equity_crypto_alignment_known_example():
    # Fri 100, Sat 110, Sun 121, Mon 121 for crypto; equity trades Fri and Mon only.
    dates_c = ["2024-01-05", "2024-01-06", "2024-01-07", "2024-01-08"]
    # padded with 40 flat common days afterwards so the DataError floor (30 returns) is not hit
    more = pd.bdate_range("2024-01-09", periods=40)
    c2 = pdata("BTC/USD", list(dates_c) + [d.strftime("%Y-%m-%d") for d in pd.date_range("2024-01-09", periods=60)],
               [100, 110, 121, 121] + [121.0] * 60, "crypto")
    e2 = pdata("SPY", ["2024-01-05", "2024-01-08"] + [d.strftime("%Y-%m-%d") for d in more],
               [50, 55] + [55.0] * 40, "equity")
    rets, warns = data.align_returns([e2, c2])
    assert list(rets.columns) == ["SPY", "BTC/USD"]
    first = rets.index[0]
    assert first == pd.Timestamp("2024-01-08", tz="UTC")  # Fri->Mon, crypto Sat/Sun accumulated
    assert rets.loc[first, "BTC/USD"] == pytest.approx(np.log(1.21))
    assert rets.loc[first, "SPY"] == pytest.approx(np.log(1.1))
    assert (rets.index.day_of_week < 5).all()
    assert rets.attrs["asset_class_mix"] == "mixed" and rets.attrs["periods_per_year"] == 252
    assert data.asset_class_mix([e2, c2]) == "mixed"
    assert any("mixed equity/crypto" in w for w in warns)


def test_overlap_warning_fires():
    days = pd.bdate_range("2022-01-03", periods=300)
    a = pdata("AAA", days.strftime("%Y-%m-%d"), np.linspace(100, 130, 300))
    # BBB only trades on every other day of AAA's calendar -> overlap 150 / 150 of shortest: no warning
    b = pdata("BBB", days[::2].strftime("%Y-%m-%d"), np.linspace(10, 20, 150))
    r, w = data.align_returns([a, b])
    assert not any("overlap" in x for x in w)
    # CCC has 150 own dates of which only 100 coincide -> 67% of shortest
    other = list(days[:100]) + list(pd.bdate_range("2023-06-01", periods=50))
    c = pdata("CCC", pd.DatetimeIndex(other).strftime("%Y-%m-%d"), np.linspace(10, 20, 150))
    r, w = data.align_returns([a, c])
    assert len(r) == 99
    assert any("overlap" in x and "67%" in x for x in w)
    assert any("only 99 common returns" in x for x in w)  # also below 250


def test_too_few_returns_raises():
    days = pd.bdate_range("2022-01-03", periods=20).strftime("%Y-%m-%d")
    a, b = pdata("AAA", days, np.linspace(1, 2, 20)), pdata("BBB", days, np.linspace(2, 3, 20))
    with pytest.raises(DataError, match="common returns"):
        data.align_returns([a, b])


def test_sample_flag_propagates_and_log_returns():
    out = data.load_many(["SPY", "QQQ"], S, E, source="sample")
    rets, warns = data.align_returns(out)
    assert any("SAMPLE" in w and "SPY" in w and "QQQ" in w for w in warns)
    assert rets.attrs["asset_class_mix"] == "equity"
    np.testing.assert_allclose(
        rets["SPY"].to_numpy(),
        np.log(out[0].frame["adj_close"]).diff().dropna().to_numpy(), rtol=1e-12)
    assert not rets.isna().any().any() and rets.index.tz is not None
    only_crypto = data.load_many(["BTC/USD", "ETH/USD"], S, E, source="sample")
    r2, _ = data.align_returns(only_crypto)
    assert r2.attrs["periods_per_year"] == 365 and len(r2) == len(only_crypto[0].frame) - 1


def test_align_rejects_bad_input():
    with pytest.raises(InvalidRequest):
        data.align_returns([])
    with pytest.raises(InvalidRequest):
        data.align_returns(data.load_many(["SPY"], S, E, source="sample"), how="outer")


@pytest.mark.network
def test_network_spy_qqq_btc_2023():
    out = data.load_many(["SPY", "QQQ", "BTC/USD"], date(2023, 1, 1), date(2023, 12, 31), refresh=True)
    assert [d.symbol for d in out] == ["SPY", "QQQ", "BTC/USD"]
    rets, warns = data.align_returns(out)
    assert list(rets.columns) == ["SPY", "QQQ", "BTC/USD"]
    assert 245 <= len(rets) <= 252
    assert rets.attrs["asset_class_mix"] == "mixed"
    assert not any(d.is_sample for d in out), [d.warnings for d in out]
    assert np.isfinite(rets.to_numpy()).all()
