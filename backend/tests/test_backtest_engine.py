"""Engine, costs and sizing tests. Anchors are closed forms / hand computation, not the implementation."""
from __future__ import annotations

import math
import time

import numpy as np
import pandas as pd
import pytest

from backtest import Cancelled
from backtest.costs import bar_costs
from backtest.engine import run_strategy, run_vectorised
from backtest.sizing import apply_sizing
from core.align import strategy_gross_returns
from core.types import CostModel

ZERO = CostModel(0, 0, 0, 0, 0, 0)


def make_frame(n=600, seed=1, volume=True):
    rng = np.random.default_rng(seed)
    close = 100 * np.exp(np.cumsum(rng.normal(0.0003, 0.012, n)))
    open_ = np.empty(n)
    open_[0] = close[0]
    open_[1:] = close[:-1] * np.exp(rng.normal(0, 0.002, n - 1))
    idx = pd.date_range("2018-01-01", periods=n, freq="B", tz="UTC")
    df = pd.DataFrame({"open": open_, "high": np.maximum(open_, close) * 1.002,
                       "low": np.minimum(open_, close) * 0.998, "adj_close": close}, index=idx)
    if volume:
        df["volume"] = rng.uniform(5e5, 2e6, n)
    return df


def test_cancelled_is_exception():
    assert issubclass(Cancelled, Exception)


def test_buy_and_hold_known_answer():
    f = make_frame()
    out = run_vectorised(f, pd.Series(1.0, index=f.index), ZERO, 252, "equity")
    # first executed open is row 1; the last row earns nothing (no next open)
    expected = f["open"].iloc[-1] / f["open"].iloc[1]
    assert abs(out.equity.iloc[-1] - expected) < 1e-12 * expected
    assert out.positions.iloc[0] == 0.0 and (out.positions.iloc[1:] == 1.0).all()
    assert len(out.trades) == 1 and out.trades.iloc[0]["side"] == "buy"
    assert out.trades.iloc[0]["time"] == f.index[1]


def test_zero_cost_equals_gross_and_costs_nonneg():
    f = make_frame()
    rng = np.random.default_rng(3)
    tgt = pd.Series(rng.uniform(-1, 1, len(f)), index=f.index)
    out = run_vectorised(f, tgt, ZERO, 252, "equity", allow_short=True)
    pd.testing.assert_series_equal(out.returns, strategy_gross_returns(f, tgt), check_names=False)
    assert (out.costs == 0).all()
    paid = run_vectorised(f, tgt, CostModel(1, 2, 1, 5, 100, 0), 252, "equity", allow_short=True)
    assert (paid.costs >= 0).all() and paid.costs.sum() > 0
    assert (paid.equity.iloc[-1] < out.equity.iloc[-1])


def test_allow_short_false_clips_to_unit_long():
    f = make_frame()
    tgt = pd.Series(-0.5, index=f.index)
    out = run_vectorised(f, tgt, ZERO, 252, "equity", allow_short=False)
    assert (out.positions == 0).all() and len(out.trades) == 0
    tgt2 = pd.Series(3.0, index=f.index)
    out2 = run_vectorised(f, tgt2, ZERO, 252, "equity", allow_short=True)
    assert out2.positions.max() == 1.0


def test_cost_formula_hand_computed():
    n = 40
    idx = pd.date_range("2020-01-01", periods=n, freq="B", tz="UTC")
    f = pd.DataFrame({"open": 100.0, "high": 100.0, "low": 100.0, "adj_close": 100.0,
                      "volume": 1000.0}, index=idx)
    c = CostModel(commission_bps=1, slippage_bps=2, spread_bps=1, impact_coef=10,
                  borrow_bps_annual=252, funding_bps_daily=5, notional=1.0)
    held = pd.Series(0.0, index=idx)
    held.iloc[25] = 0.5          # trade 0.5 at bar 25, then flat again at 26
    # ADV = 1000 * 100 = 1e5 (constant), notional 1
    d = 0.5
    expected_trade = (1 + 2 + 0.5) / 1e4 * d + 10 / 1e4 * d * math.sqrt(d * 1.0 / 1e5)
    got = bar_costs(f, held, c, 252, "equity")
    assert got.iloc[25] == pytest.approx(expected_trade, rel=1e-12)
    assert got.iloc[26] == pytest.approx(expected_trade, rel=1e-12)   # closing trade, same |d|
    assert got.iloc[27] == 0.0
    assert got.iloc[5] == 0.0
    # ADV needs 20 prior rows: before row 20 impact is 0, only the linear part is charged
    h2 = pd.Series(0.0, index=idx)
    h2.iloc[10] = 1.0
    assert bar_costs(f, h2, c, 252, "equity").iloc[10] == pytest.approx(3.5e-4, rel=1e-12)
    # borrow: short -1 for one bar = 252 bps / 252 = 1 bp per bar (equity)
    h3 = pd.Series(0.0, index=idx)
    h3.iloc[30:32] = -1.0
    b = bar_costs(f, h3, CostModel(0, 0, 0, 0, 252, 5), 252, "equity")
    assert b.iloc[30] == pytest.approx(1e-4, rel=1e-12) and b.iloc[31] == pytest.approx(1e-4, rel=1e-12)
    # crypto: funding 5 bps/day on |exposure| plus borrow on shorts
    bc = bar_costs(f, h3, CostModel(0, 0, 0, 0, 365, 5), 365, "crypto")
    assert bc.iloc[31] == pytest.approx(1e-4 + 5e-4, rel=1e-12)
    # no volume -> impact 0
    nv = f.drop(columns="volume")
    assert bar_costs(nv, h2, c, 252, "equity").iloc[10] == pytest.approx(3.5e-4, rel=1e-12)


def test_adv_is_causal():
    f = make_frame(80)
    c = CostModel(0, 0, 0, 10, 0, 0)
    held = pd.Series(0.0, index=f.index)
    held.iloc[40] = 1.0
    base = bar_costs(f, held, c, 252, "equity").iloc[40]
    g = f.copy()
    g.iloc[40:, g.columns.get_loc("volume")] = 1e12      # current/future volume must not matter
    assert bar_costs(g, held, c, 252, "equity").iloc[40] == base
    g2 = f.copy()
    g2.iloc[39, g2.columns.get_loc("volume")] *= 100     # the previous row does matter
    assert bar_costs(g2, held, c, 252, "equity").iloc[40] != base


def test_nan_opens_counted_and_gap_move_kept():
    f = make_frame()
    f.iloc[50, f.columns.get_loc("open")] = np.nan
    out = run_vectorised(f, pd.Series(1.0, index=f.index), ZERO, 252, "equity")
    assert out.n_nan_opens == 2                # r[49] and r[50] are undefined
    assert out.meta["warnings"]
    # forward-filled open: bar 49 earns 0, bar 50 earns the whole move open[51]/open[49]
    assert out.gross_returns.iloc[49] == 0.0
    assert out.gross_returns.iloc[50] == pytest.approx(f["open"].iloc[51] / f["open"].iloc[49] - 1, rel=1e-12)
    # known answer: the gap move is preserved, so buy&hold still equals open[-1]/open[1]
    exp = f["open"].iloc[-1] / f["open"].iloc[1]
    assert out.equity.iloc[-1] == pytest.approx(exp, rel=1e-12)
    assert np.isfinite(out.equity.to_numpy()).all()


def test_impact_hand_computed_and_sqrt_notional():
    n = 40
    idx = pd.date_range("2020-01-01", periods=n, freq="B", tz="UTC")
    # ADV = volume * price = 1e6 * 100 = 1e8
    f = pd.DataFrame({"open": 100.0, "high": 100.0, "low": 100.0, "adj_close": 100.0,
                      "volume": 1e6}, index=idx)
    held = pd.Series(0.0, index=idx)
    held.iloc[30] = 1.0
    c = CostModel(0, 0, 0, impact_coef=100, notional=1e5)
    # 100 bps * 1 * sqrt(1 * 1e5 / 1e8) = 100e-4 * sqrt(1e-3) ~ 3.162 bps
    assert bar_costs(f, held, c, 252, "equity").iloc[30] == pytest.approx(100e-4 * math.sqrt(1e-3), rel=1e-12)
    c4 = CostModel(0, 0, 0, impact_coef=100, notional=4e5)
    assert bar_costs(f, held, c4, 252, "equity").iloc[30] == pytest.approx(
        2 * 100e-4 * math.sqrt(1e-3), rel=1e-12)
    out = run_vectorised(f, pd.Series(1.0, index=idx), c, 252, "equity")
    assert out.meta["notional"] == 1e5


@pytest.mark.parametrize("sizing,params", [
    ("vol_target", {"target_vol": 0.0}), ("vol_target", {"target_vol": 2.5}),
    ("vol_target", {"lookback": 1}), ("vol_target", {"lookback": 2521}),
    ("vol_target", {"lookback": 20.5}), ("kelly", {"cap": 0.0}), ("kelly", {"cap": 1.5}),
    ("half_kelly", {"lookback": 5000}), ("kelly", {"lookback": 1}),
])
def test_sizing_params_rejected(sizing, params):
    f = make_frame(100)
    with pytest.raises(ValueError):
        apply_sizing(f, pd.Series(1.0, index=f.index), sizing, params, 252)


@pytest.mark.parametrize("sizing", ["fixed", "vol_target", "kelly", "half_kelly"])
def test_sizing_causal_and_bounded(sizing):
    f = make_frame(500)
    rng = np.random.default_rng(5)
    tgt = pd.Series(rng.choice([-1.0, 0.0, 1.0], len(f)), index=f.index)
    full = apply_sizing(f, tgt, sizing, None, 252)
    assert full.between(-1, 1).all()
    t = 300
    g = f.copy()
    junk = np.random.default_rng(9).uniform(1, 1000, (len(f) - t - 1, 5))
    cols = ["open", "high", "low", "adj_close", "volume"]
    g.iloc[t + 1:, [g.columns.get_loc(c) for c in cols]] = junk
    tg = tgt.copy()
    tg.iloc[t + 1:] = 1.0
    again = apply_sizing(g, tg, sizing, None, 252)
    np.testing.assert_array_equal(full.iloc[:t + 1].to_numpy(), again.iloc[:t + 1].to_numpy())


def test_vol_target_known_answer():
    # constant-magnitude alternating returns +-1%: std(ddof=1) over 20 rows of +-0.01 (10 each) is
    # 0.01 * sqrt(20/19); target_vol 0.05 -> scale = 0.05 / (that * sqrt(252)) (< 1 so uncapped)
    n = 60
    idx = pd.date_range("2020-01-01", periods=n, freq="B", tz="UTC")
    r = np.where(np.arange(n) % 2 == 0, 0.01, -0.01)
    close = 100 * np.cumprod(1 + r)
    f = pd.DataFrame({"open": close, "high": close, "low": close, "adj_close": close}, index=idx)
    s = apply_sizing(f, pd.Series(1.0, index=idx), "vol_target", {"target_vol": 0.05, "lookback": 20}, 252)
    # window ending at row 40: returns rows 21..40 (row 0 has NaN return) -> 10 up, 10 down
    vol = 0.01 * math.sqrt(20 / 19) * math.sqrt(252)
    assert s.iloc[40] == pytest.approx(0.05 / vol, rel=1e-9)
    assert s.iloc[5] == 0.0      # warm-up -> flat
    big = apply_sizing(f, pd.Series(1.0, index=idx), "vol_target", {"target_vol": 2.0, "lookback": 20}, 252)
    assert big.iloc[40] == 1.0   # capped at 1


def test_kelly_known_answer_and_unknown_params():
    n = 100
    idx = pd.date_range("2020-01-01", periods=n, freq="B", tz="UTC")
    # returns = 0.0001 +- 0.02 alternating: over a 40-row window mean = 1e-4 exactly,
    # sample variance = (0.02^2 * 40 / 39), so kelly = mu/var = 1e-4 / (4e-4 * 40/39) ~ 0.244
    r = 0.0001 + 0.02 * np.where(np.arange(n) % 2 == 0, 1.0, -1.0)
    close = 100 * np.cumprod(1 + r)
    f = pd.DataFrame({"open": close, "high": close, "low": close, "adj_close": close}, index=idx)
    lb = 40
    expected = 1e-4 / (4e-4 * 40 / 39)
    k = apply_sizing(f, pd.Series(1.0, index=idx), "kelly", {"lookback": lb, "cap": 1.0}, 252)
    assert k.iloc[99] == pytest.approx(expected, rel=1e-6)
    kk = apply_sizing(f, pd.Series(1.0, index=idx), "kelly", {"lookback": lb, "cap": 0.1}, 252)
    assert kk.iloc[99] == pytest.approx(0.1)
    hk = apply_sizing(f, pd.Series(1.0, index=idx), "half_kelly", {"lookback": lb, "cap": 1.0}, 252)
    assert hk.iloc[99] == pytest.approx(0.5 * expected, rel=1e-6)
    sk = apply_sizing(f, pd.Series(-1.0, index=idx), "kelly", {"lookback": lb, "cap": 1.0}, 252)
    assert sk.iloc[99] == pytest.approx(-expected, rel=1e-6)
    with pytest.raises(ValueError):
        apply_sizing(f, pd.Series(1.0, index=idx), "nope", None, 252)
    with pytest.raises(ValueError):
        apply_sizing(f, pd.Series(1.0, index=idx), "kelly", {"bogus": 1}, 252)


class _AlwaysLong:
    name = "always_long"
    defaults: dict = {}
    space: dict = {}
    uses_short = False

    def warmup(self, params):
        return 0

    def positions(self, frame, params, ppy):
        return pd.Series(1.0, index=frame.index)


def test_run_strategy_matches_vectorised_and_empty_input():
    f = make_frame(200)
    a = run_strategy(f, _AlwaysLong(), {}, ZERO, 252, "equity")
    b = run_vectorised(f, pd.Series(1.0, index=f.index), ZERO, 252, "equity")
    pd.testing.assert_series_equal(a.equity, b.equity)
    tiny = make_frame(3)
    o = run_vectorised(tiny, pd.Series(1.0, index=tiny.index), CostModel(), 252, "equity")
    assert len(o.equity) == 3


def test_vectorised_perf():
    f = make_frame(2500)
    tgt = pd.Series((np.arange(len(f)) // 7 % 2).astype(float), index=f.index)
    c = CostModel(1, 2, 1, 5, 50, 0)
    best = 1e9
    for _ in range(30):
        t0 = time.perf_counter()
        run_vectorised(f, tgt, c, 252, "equity")
        best = min(best, time.perf_counter() - t0)
    print(f"vectorised 2500 rows best-of-30: {best * 1000:.2f} ms")
    assert best <= 0.020
