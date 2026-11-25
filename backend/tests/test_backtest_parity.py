"""Vectorised vs event engine parity: they must agree to 1e-12 on every output."""
from __future__ import annotations

import time

import numpy as np
import pandas as pd
import pytest

from backtest.engine import run_strategy
from backtest.event import run_event
from core.types import CostModel
from tests.test_backtest_engine import make_frame

COSTS = CostModel(commission_bps=1, slippage_bps=2, spread_bps=1, impact_coef=8,
                  borrow_bps_annual=300, funding_bps_daily=4)


class _Base:
    defaults: dict = {}
    space: dict = {}

    def warmup(self, params):
        return 0


class SmaCross(_Base):
    name = "inline_sma"
    uses_short = False
    defaults = {"fast": 10, "slow": 40}

    def positions(self, frame, params, ppy):
        c = frame["adj_close"]
        f = c.rolling(params["fast"]).mean()
        s = c.rolling(params["slow"]).mean()
        return (f > s).astype(float)


class RandomTargets(_Base):
    name = "inline_random"
    uses_short = True

    def positions(self, frame, params, ppy):
        # the first m draws of a seeded stream do not depend on the stream length -> causal
        u = np.random.default_rng(params["seed"]).uniform(-1, 1, len(frame))
        return pd.Series(u, index=frame.index)


class Flipper(_Base):
    name = "inline_flipper"
    uses_short = True

    def positions(self, frame, params, ppy):
        return np.sign(frame["adj_close"].diff()).fillna(0.0)


def registry_strategies():
    try:
        from backtest.strategies import registry
    except Exception:
        return []
    out = []
    for nm in registry.names():
        s = registry.get(nm)
        out.append((s, registry.validate_params(s, {})))
    return out


def assert_parity(a, b):
    for field in ("equity", "returns", "gross_returns", "costs", "positions", "target"):
        np.testing.assert_allclose(getattr(a, field).to_numpy(), getattr(b, field).to_numpy(),
                                   rtol=0, atol=1e-12, err_msg=field)
        assert getattr(a, field).index.equals(getattr(b, field).index)
    assert a.n_nan_opens == b.n_nan_opens
    assert list(a.trades.columns) == list(b.trades.columns)
    assert len(a.trades) == len(b.trades)
    assert (a.trades["time"].to_numpy() == b.trades["time"].to_numpy()).all()
    assert (a.trades["side"].to_numpy() == b.trades["side"].to_numpy()).all()
    for c in ("qty", "price", "cost"):
        np.testing.assert_allclose(a.trades[c].to_numpy(), b.trades[c].to_numpy(), rtol=0, atol=1e-12)


INLINE = [(SmaCross(), {"fast": 10, "slow": 40}, False),
          (RandomTargets(), {"seed": 7}, True),
          (Flipper(), {}, True)]


@pytest.mark.parametrize("sizing", ["fixed", "vol_target", "half_kelly"])
@pytest.mark.parametrize("strat,params,short", INLINE, ids=[i[0].name for i in INLINE])
def test_inline_parity(strat, params, short, sizing):
    f = make_frame(220, seed=11)
    sp = {"target_vol": 0.15, "lookback": 15} if sizing == "vol_target" else {"lookback": 30}
    sp = None if sizing == "fixed" else sp
    for ac, ppy in (("equity", 252), ("crypto", 365)):
        a = run_strategy(f, strat, params, COSTS, ppy, ac, short, sizing, sp)
        b = run_event(f, strat, params, COSTS, ppy, ac, short, sizing, sp)
        assert_parity(a, b)


def test_parity_with_nan_open_and_stride():
    f = make_frame(200, seed=2)
    f.iloc[60, f.columns.get_loc("open")] = np.nan
    s = SmaCross()
    a = run_strategy(f, s, s.defaults, COSTS, 252, "equity")
    assert a.n_nan_opens == 2
    assert_parity(a, run_event(f, s, s.defaults, COSTS, 252, "equity"))
    assert_parity(a, run_event(f, s, s.defaults, COSTS, 252, "equity", stride=16))


class FitFailing(_Base):
    name = "mc_signal"
    uses_short = False

    def __init__(self, nf):
        self.nf = nf

    def positions(self, frame, params, ppy):
        s = pd.Series(1.0, index=frame.index)
        s.attrs["fit_failures"] = self.nf
        s.attrs["n_refits"] = 96
        return s


@pytest.mark.parametrize("stride", [1, 7])
def test_fit_failure_warning(stride):
    f = make_frame(60, seed=3)
    z = CostModel(0, 0, 0, 0, 0, 0)
    msg = "mc_signal: 3 of 96 refits failed and were held flat"
    assert msg in run_strategy(f, FitFailing(3), {}, z, 252, "equity").meta["warnings"]
    assert msg in run_event(f, FitFailing(3), {}, z, 252, "equity", stride=stride).meta["warnings"]
    assert not run_strategy(f, FitFailing(0), {}, z, 252, "equity").meta["warnings"]
    assert not run_event(f, FitFailing(0), {}, z, 252, "equity").meta["warnings"]


def test_registry_strategies_parity():
    items = registry_strategies()
    if not items:
        pytest.skip("backtest.strategies.registry not available yet")
    f = make_frame(260, seed=4)
    for s, params in items:
        short = bool(getattr(s, "uses_short", False))
        a = run_strategy(f, s, params, COSTS, 252, "equity", short)
        b = run_event(f, s, params, COSTS, 252, "equity", short)
        assert_parity(a, b)


@pytest.mark.slow
def test_event_perf_2500_rows():
    f = make_frame(2500, seed=5)
    s = SmaCross()
    t0 = time.perf_counter()
    a = run_strategy(f, s, s.defaults, COSTS, 252, "equity", False, "vol_target", None)
    tv = time.perf_counter() - t0
    t0 = time.perf_counter()
    b = run_event(f, s, s.defaults, COSTS, 252, "equity", False, "vol_target", None)
    te = time.perf_counter() - t0
    t0 = time.perf_counter()
    c = run_event(f, s, s.defaults, COSTS, 252, "equity", False, "vol_target", None, stride=25)
    ts = time.perf_counter() - t0
    print(f"2500 rows: vectorised {tv * 1000:.1f} ms, event stride=1 {te:.2f} s, event stride=25 {ts:.2f} s")
    assert_parity(a, b)
    assert_parity(a, c)


class _Slow(_Base):
    name = "slow_fake"
    uses_short = False

    def __init__(self):
        self.calls = 0

    def positions(self, frame, params, ppy):
        self.calls += 1
        time.sleep(0.01)
        return pd.Series(1.0, index=frame.index)


def test_event_cancel_and_progress():
    from backtest import Cancelled
    f = make_frame(300, seed=8)
    z = CostModel(0, 0, 0, 0, 0, 0)
    s = _Slow()
    state = {"n": 0}

    def cancel():
        state["n"] += 1
        return s.calls >= 5

    t0 = time.perf_counter()
    with pytest.raises(Cancelled):
        run_event(f, s, {}, z, 252, "equity", cancel=cancel)
    assert time.perf_counter() - t0 < 1.0     # full run would take ~3 s
    assert s.calls == 5
    # progress is reported, monotone, <= ~51 calls; defaults (None) keep parity
    seen = []
    a = run_event(f, SmaCross(), SmaCross.defaults, COSTS, 252, "equity",
                  cancel=lambda: False, progress=lambda p, st: seen.append(p))
    assert seen == sorted(seen) and 0 < len(seen) <= 51
    assert_parity(run_strategy(f, SmaCross(), SmaCross.defaults, COSTS, 252, "equity"), a)
