"""Regression tests for the frozen Wave 0 contracts (from the Wave 0 verifier review)."""
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest
from pydantic import ValidationError

from api import schemas as s
from core import align, types


# ------------------------------------------------------------- symbols
@pytest.mark.parametrize("raw,norm", [("spy", "SPY"), (" SPY ", "SPY"), ("btc/usd", "BTC/USD"),
                                      ("BRK-B", "BRK-B"), ("^VIX", "^VIX"), ("ETH/USDT", "ETH/USDT")])
def test_symbol_normalised(raw, norm):
    assert s.DataSpec(symbol=raw).symbol == norm


@pytest.mark.parametrize("bad", ["   ", "../../x", "SP Y", "A/B/C", "x\\y", "", "BTC/"])
def test_symbol_rejected(bad):
    with pytest.raises(ValidationError):
        s.DataSpec(symbol=bad)


# ------------------------------------------------------------- dates
def test_dates():
    with pytest.raises(ValidationError):
        s.DataSpec(symbol="SPY", start=date(2020, 1, 1), end=date(2020, 1, 1))
    with pytest.raises(ValidationError):
        s.DataSpec(symbol="SPY", end=date.today() + timedelta(days=2))
    with pytest.raises(ValidationError):
        s.DataSpec(symbol="SPY", start=date(1900, 1, 1))
    with pytest.raises(ValidationError):  # default end (today) before start
        s.DataSpec(symbol="SPY", start=date.today() + timedelta(days=1))
    st, en = s.DataSpec(symbol="SPY").resolved()
    assert en == date.today() and st.year == en.year - 10


# ------------------------------------------------------------- simulate
def test_sim_limits_and_flags():
    s.SimRequest(data={"symbol": "SPY"}, n_paths=1, horizon_days=1)
    s.SimRequest(data={"symbol": "SPY"}, n_paths=20_000, horizon_days=2500)       # exactly 50M
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, n_paths=20_001, horizon_days=2500)
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, seed=-1)
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, target=float("inf"))
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, qmc=True, antithetic=True)
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, unknown_field=1)
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, engine="copula")
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, copula_symbols=["QQQ"])
    with pytest.raises(ValidationError):
        s.SimRequest(data={"symbol": "SPY"}, engine="copula", copula_symbols=["qqq", "QQQ"])
    with pytest.raises(ValidationError):  # assets count toward the cell cap
        s.SimRequest(data={"symbol": "SPY"}, engine="copula", copula_symbols=["QQQ"],
                     n_paths=20_000, horizon_days=2500)


def test_inf_serialises_as_null():
    h = s.Histogram(bin_edges=[float("nan"), float("inf")], counts=[1])
    assert h.model_dump_json() == '{"bin_edges":[null,null],"counts":[1]}'


# ------------------------------------------------------------- forecast / backtest / optimise
def test_forecast_validators():
    with pytest.raises(ValidationError):
        s.ForecastRequest(data={"symbol": "SPY"}, models=[])
    with pytest.raises(ValidationError):
        s.ForecastRequest(data={"symbol": "SPY"}, models=["arima", "arima"])
    with pytest.raises(ValidationError):
        s.ForecastRequest(data={"symbol": "SPY"}, horizon_days=100, holdout_days=100)


def test_backtest_and_costs():
    s.BacktestRequest(data={"symbol": "BTC/USD"}, benchmark=None)
    assert s.BacktestRequest(data={"symbol": "SPY"}, benchmark="qqq").benchmark == "QQQ"
    with pytest.raises(ValidationError):
        s.Costs(commission_bps=float("inf"))
    assert types.CostModel(**s.Costs().model_dump()).slippage_bps == 2.0   # fields stay in sync


def test_optimise_validators():
    s.OptimiseRequest(data={"symbol": "SPY"}, space={"fast": [5, 10], "slow": [50, 100]})
    for bad in ({}, {"a": []}):
        with pytest.raises(ValidationError):
            s.OptimiseRequest(data={"symbol": "SPY"}, space=bad)
    with pytest.raises(ValidationError):
        s.OptimiseRequest(data={"symbol": "SPY"}, space={"a": [10, 1]}, method="random")
    with pytest.raises(ValidationError):
        s.OptimiseRequest(data={"symbol": "SPY"}, space={"a": list(range(100)), "b": list(range(100))})
    with pytest.raises(ValidationError):
        s.OptimiseRequest(data={"symbol": "SPY"}, space={"a": [1, 2]}, x_param="zzz")


# ------------------------------------------------------------- core.types
def test_core_helpers():
    assert types.periods_per_year("crypto") == 365 and types.periods_per_year("equity") == 252
    with pytest.raises(ValueError):
        types.periods_per_year("bond")
    with pytest.raises(ValueError):
        types.log_returns(pd.Series([1.0, 0.0, 2.0]))
    r = types.log_returns(pd.Series([100.0, 110.0]))
    assert r.iloc[0] == pytest.approx(np.log(1.1))


# ------------------------------------------------------------- core.align
def _frame(opens):
    idx = pd.date_range("2024-01-01", periods=len(opens), tz="UTC")
    return pd.DataFrame({"open": opens}, index=idx)


def test_next_bar_and_returns():
    f = _frame([100.0, 110.0, 121.0, 121.0])
    pos = pd.Series([1.0, 1.0, 0.0, 0.0], index=f.index)          # long decided at close of bar 0
    held = align.next_bar(pos)
    assert held.tolist() == [0.0, 1.0, 1.0, 0.0]
    g = align.strategy_gross_returns(f, pos)
    # held from open[1]=110 -> open[2]=121 (+10%), then open[2] -> open[3] (0%)
    assert g.tolist() == pytest.approx([0.0, 0.1, 0.0, 0.0])
    assert align.next_bar(pd.Series([5.0, -5.0], index=f.index[:2])).tolist() == [0.0, 1.0]  # clipped


def test_align_rejects_bad_index():
    f = _frame([1.0, 2.0, 3.0]).iloc[::-1]
    with pytest.raises(ValueError):
        align.next_bar(pd.Series([1.0, 1.0, 1.0], index=f.index))
