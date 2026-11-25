"""backtest.optimise.run_optimise: methods, surface/plateau, overfit flags, determinism, cancel."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).parent))
from strategy_conformance import make_frame  # noqa: E402
from test_backtest_modes import LagMom, ar_frame  # noqa: E402

from backtest import Cancelled  # noqa: E402
from backtest.engine import run_strategy  # noqa: E402
from backtest.optimise import OptimiseOut, plateau_score, run_optimise  # noqa: E402
from backtest.strategies import registry  # noqa: E402
from core.types import CostModel  # noqa: E402
from metrics import backtest as bm  # noqa: E402

PPY = 252
COSTS = CostModel()
SPACE = {"fast": [5, 10, 20], "slow": [30, 50, 80]}


def opt(frame, space=SPACE, method="grid", n_iter=20, objective="sharpe", oos=0.3, strategy="sma_cross", **kw):
    return run_optimise(frame, strategy, space, method, n_iter, objective, oos, costs=COSTS, ppy=PPY,
                        asset_class="equity", seed=kw.pop("seed", 1), **kw)


@pytest.fixture(scope="module")
def frame():
    return make_frame(1500, seed=5, mu=0.0003)


# ----------------------------------------------------------------------------- plateau vs spike (hand-built)
def test_plateau_vs_spike_hand_built():
    spike = np.full((5, 5), 0.1)
    spike[2, 2] = 1.0
    assert plateau_score(spike) == pytest.approx(0.1)
    hill = np.array([[0.6, 0.7, 0.7, 0.6, 0.5],
                     [0.7, 0.9, 0.95, 0.9, 0.6],
                     [0.7, 0.95, 1.0, 0.92, 0.6],
                     [0.6, 0.9, 0.93, 0.9, 0.5],
                     [0.5, 0.6, 0.6, 0.5, 0.4]])
    # neighbours of (2,2): .9 .95 .9 .95 .92 .9 .93 .9 -> sorted median of 8 = (0.92+0.93)/2... computed by hand:
    nb = sorted([0.9, 0.95, 0.9, 0.95, 0.92, 0.9, 0.93, 0.9])
    assert plateau_score(hill) == pytest.approx((nb[3] + nb[4]) / 2)
    assert plateau_score(hill) > 0.9 > 0.5 > plateau_score(spike)


def test_plateau_edges_nan_and_nonpositive():
    z = np.array([[1.0, 0.5], [np.nan, 0.25]])          # best in the corner: 3 neighbours, one undefined
    assert plateau_score(z) == pytest.approx(0.375)      # median(0.5, 0.25)
    assert plateau_score(np.array([[-1.0, -2.0], [-3.0, -4.0]])) is None
    assert plateau_score(np.array([[np.nan, np.nan]])) is None
    assert plateau_score(np.array([[1.0]])) is None      # no neighbour
    assert plateau_score(np.array([0.2, 1.0, 0.8])) == pytest.approx(0.5)   # 1-D: neighbours .2 and .8


# ----------------------------------------------------------------------------- grid
def test_grid_shape_and_contract(frame):
    out = opt(frame)
    assert isinstance(out, OptimiseOut)
    assert out.n_trials == len(out.trials) == 9 == out.trial_matrix.returns.shape[1] == len(out.trial_matrix.params)
    assert all(set(t) == {"params", "value"} for t in out.trials)
    assert out.best_params in [t["params"] for t in out.trials]
    assert out.best_value == max(t["value"] for t in out.trials if t["value"] is not None)
    s = out.surface
    assert set(s) == {"x_param", "y_param", "xs", "ys", "z"}
    assert s["x_param"] == "fast" and s["y_param"] == "slow"
    assert s["xs"] == [5.0, 10.0, 20.0] and s["ys"] == [30.0, 50.0, 80.0]
    assert len(s["z"]) == 3 and all(len(r) == 3 for r in s["z"])      # z[y][x]
    # independent: z cell equals the trial value at (fast, slow)
    for t in out.trials:
        v = s["z"][s["ys"].index(t["params"]["slow"])][s["xs"].index(t["params"]["fast"])]
        assert v == t["value"]
    # in-sample value equals a direct re-computation on the purged IS rows
    n = len(frame)
    is_end = n - round(0.3 * n) - 2
    ref = run_strategy(frame, registry.get("sma_cross"), {**registry.get("sma_cross").defaults, **out.best_params},
                       COSTS, PPY, "equity").returns.to_numpy()
    assert out.best_value == pytest.approx(bm.sharpe(ref[:is_end], PPY), rel=1e-9)
    assert out.oos_value == pytest.approx(bm.sharpe(ref[n - round(0.3 * n):], PPY), rel=1e-9)


def test_invalid_cells_skipped_and_x_y_params(frame):
    out = opt(frame, {"fast": [10, 60], "slow": [30, 50]}, x_param="slow", y_param="fast")   # (60, 30/50) invalid
    assert out.n_trials == 2 and any("skipped" in w for w in out.warnings)       # fast=60 is invalid with both slows
    assert out.surface["x_param"] == "slow" and out.surface["z"][1] == [None, None]
    with pytest.raises(ValueError):
        opt(frame, {"nope": [1, 2]})
    with pytest.raises(ValueError):
        opt(frame, SPACE, x_param="zzz")


def test_single_param_has_no_surface_but_plateau(frame):
    out = run_optimise(frame, "sma_cross", {"fast": [5, 8, 10, 12, 15]}, "grid", 5, "sharpe", 0.3, costs=COSTS,
                     ppy=PPY, asset_class="equity", seed=1, base_params={"slow": 60})
    assert out.surface is None and out.n_trials == 5


def test_three_params_projection_warning(frame):
    out = run_optimise(frame, "bollinger", {"period": [10, 20], "k": [1.5, 2.0], "mode": ["breakout", "reversion"]},
                     "grid", 1, "sharpe", 0.3, costs=COSTS, ppy=PPY, asset_class="equity", seed=1)
    assert out.n_trials == 8 and any("hidden" in w for w in out.warnings)
    z = np.array(out.surface["z"], dtype=float)
    assert np.nanmax(z) == pytest.approx(out.best_value)             # projection keeps the best


# ----------------------------------------------------------------------------- overfitting read-out
def test_noise_grid_dsr_below_psr_and_low_dsr():
    f = make_frame(1500, seed=33, mu=0.0, sigma=0.01)
    out = opt(f, {"fast": [3, 5, 8, 10, 15, 20], "slow": [30, 40, 50, 60, 80, 100]})
    assert out.n_trials == 36
    assert out.deflated_sharpe < out.probabilistic_sharpe
    # Best of 36 correlated noise trials: DSR should not look significant. SE: the best-of-36 per-bar SR
    # on ~1000 bars sits ~E[max]; deflating by it puts DSR near/below 0.5 for most draws, bound at 0.95.
    assert out.deflated_sharpe < 0.95


def test_planted_edge_dsr_high_and_oos_positive():
    f = ar_frame(2500, phi=0.3, sigma=0.01, seed=14)
    out = opt(f, {"k": [1, 2, 3, 5, 10, 20]}, strategy=LagMom())
    assert out.best_params["k"] in (1, 2)          # AR(1) persistence makes the 2-bar rule nearly as good
    assert out.deflated_sharpe > 0.95 and out.oos_value > 0


def test_overfit_flags(frame, monkeypatch):
    import backtest.optimise as O
    # spike: monkeypatch the score vector via a strategy whose neighbours are bad is hard to stage, so test
    # the flag logic on a crafted objective surface through plateau_score + a degraded OOS tail:
    f = ar_frame(2000, phi=0.3, sigma=0.01, seed=15)
    # flip the tail: make rows after 70% trend-reversing so IS-best loses money out of sample
    g = ar_frame(2000, phi=-0.35, sigma=0.01, seed=16)
    r_head = np.log(f["adj_close"]).diff().fillna(0).to_numpy()[:1400]
    r_tail = np.log(g["adj_close"]).diff().fillna(0).to_numpy()[1400:]
    adj = 100 * np.exp(np.cumsum(np.concatenate([r_head, r_tail])))
    h = f.copy()
    prev = np.concatenate([[100.0], adj[:-1]])
    h["open"] = prev * np.exp(np.random.default_rng(0).normal(0, 0.001, len(h)))
    h["adj_close"] = h["close"] = adj
    h["high"] = np.maximum(h["open"], adj) * 1.002
    h["low"] = np.minimum(h["open"], adj) * 0.998
    out = opt(h, {"k": [1, 2, 3, 5]}, strategy=LagMom(), oos=0.3)
    assert out.best_value > 0 and out.oos_value < 0 and out.overfit_warning is True
    assert any("held-out" in w for w in out.warnings)


def test_best_and_oos_returns(frame):
    out = opt(frame, {"fast": [3, 30], "slow": [40, 120]}, method="optuna", n_iter=10)
    assert out.trial_matrix.returns.shape[1] == out.n_trials == len(out.trials)
    n = len(frame)
    j = [t["params"] for t in out.trials].index(out.best_params)
    assert len(out.best_returns) == n - round(0.3 * n) - 2 and len(out.oos_returns) == round(0.3 * n)
    np.testing.assert_array_equal(out.best_returns.to_numpy(), out.trial_matrix.returns[j].to_numpy()[:len(out.best_returns)])
    assert out.best_value == pytest.approx(bm.sharpe(out.best_returns.to_numpy(), PPY))
    assert opt(frame, oos=0.0).oos_returns is None


def test_oos_zero(frame):
    out = opt(frame, oos=0.0)
    assert out.oos_value is None and any("oos_fraction" in w for w in out.warnings)
    assert out.trial_matrix.returns.shape[0] == len(frame)


def test_objectives(frame):
    for o in ("sortino", "calmar", "cagr", "deflated_sharpe"):
        out = opt(frame, objective=o)
        assert out.n_trials == 9
        if o == "deflated_sharpe":
            assert out.best_value == pytest.approx(out.deflated_sharpe)
            assert all(t["value"] is None or 0 <= t["value"] <= 1 for t in out.trials)


# ----------------------------------------------------------------------------- random / optuna
@pytest.mark.parametrize("method", ["random", "optuna"])
def test_continuous_methods(frame, method):
    sp = {"fast": [3, 30], "slow": [40, 120]}
    out = opt(frame, sp, method=method, n_iter=15)
    assert 1 <= out.n_trials <= 15
    for t in out.trials:
        assert isinstance(t["params"]["fast"], int) and 3 <= t["params"]["fast"] <= 30
        assert isinstance(t["params"]["slow"], int) and 40 <= t["params"]["slow"] <= 120
    assert out.surface is not None and len(out.surface["xs"]) <= 10
    again = opt(frame, sp, method=method, n_iter=15)
    assert [t["params"] for t in again.trials] == [t["params"] for t in out.trials]       # deterministic
    assert again.best_value == out.best_value
    other = opt(frame, sp, method=method, n_iter=15, seed=2)
    assert [t["params"] for t in other.trials] != [t["params"] for t in out.trials]


def test_float_ranges_are_floats():
    f = make_frame(900, seed=2)
    out = run_optimise(f, "vol_target", {"target_vol": [0.05, 0.3], "lookback": [10, 60]}, "random", 8,
                       "sharpe", 0.2, costs=COSTS, ppy=PPY, asset_class="equity", seed=3)
    assert all(isinstance(t["params"]["target_vol"], float) and isinstance(t["params"]["lookback"], int)
               for t in out.trials)


def test_bad_inputs(frame):
    with pytest.raises(ValueError):
        opt(frame, {"fast": [10, 5]}, method="random")           # lo > hi: accepted by the API schema? caught here
    with pytest.raises(ValueError):
        opt(frame, method="bogus")
    with pytest.raises(ValueError):
        opt(frame, objective="bogus")
    with pytest.raises(ValueError):
        opt(make_frame(30, seed=1))                              # too few in-sample rows


# ----------------------------------------------------------------------------- cancel / progress
@pytest.mark.parametrize("method", ["grid", "random", "optuna"])
def test_cancel(frame, method):
    sp = SPACE if method == "grid" else {"fast": [3, 30], "slow": [40, 120]}
    with pytest.raises(Cancelled):
        opt(frame, sp, method=method, cancel=lambda: True)
    calls = {"n": 0}

    def c():
        calls["n"] += 1
        return calls["n"] > 2

    with pytest.raises(Cancelled):
        opt(frame, sp, method=method, cancel=c)
    assert calls["n"] <= 4


def test_progress(frame):
    seen = []
    opt(frame, progress=lambda p, s: seen.append(p))
    assert seen and seen[-1] == 100.0 and all(0 <= p <= 100 for p in seen)
