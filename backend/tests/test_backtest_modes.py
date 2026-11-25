"""The nine backtest modes (backtest.modes.run_mode) on synthetic frames. Everything is in ROWS."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).parent))
from strategy_conformance import make_frame  # noqa: E402

from api.schemas import MODE_PARAMS  # noqa: E402
from backtest import Cancelled, modes  # noqa: E402
from backtest.engine import run_strategy, run_vectorised  # noqa: E402
from backtest.event import run_event  # noqa: E402
from backtest.modes import run_mode  # noqa: E402
from backtest.strategies import registry  # noqa: E402
from backtest.strategies.builtin import BaseStrategy  # noqa: E402
from core.types import LABEL_SPAN, CostModel, ModeResult  # noqa: E402
from metrics import backtest as bm  # noqa: E402

PPY = 252
COSTS = CostModel()


class LagMom(BaseStrategy):
    """Test strategy: long when adj_close[t] > adj_close[t-k]. Causal."""
    name = "lag_mom"
    defaults = {"k": 1}
    space = {"k": [1, 2, 3, 5, 10, 20]}

    def warmup(self, params):
        return int(params["k"]) + 1

    def raw(self, frame, p, ppy):
        c = frame["adj_close"].astype(float)
        return (c > c.shift(int(p["k"]))).to_numpy(dtype=float)


def ar_frame(n, phi, sigma=0.01, seed=0, start="2015-01-01"):
    """GBM-like frame whose daily log returns are AR(1) with coefficient phi (open = prev close x noise)."""
    rng = np.random.default_rng(seed)
    e = rng.normal(0, sigma, n)
    r = np.empty(n)
    r[0] = e[0]
    for t in range(1, n):
        r[t] = phi * r[t - 1] + e[t]
    adj = 100.0 * np.exp(np.cumsum(r))
    prev = np.concatenate([[100.0], adj[:-1]])
    opn = prev * np.exp(rng.normal(0, 0.001, n))
    idx = pd.date_range(start, periods=n, freq="B", tz="UTC")
    return pd.DataFrame({"open": opn, "high": np.maximum(opn, adj) * 1.002, "low": np.minimum(opn, adj) * 0.998,
                         "close": adj, "adj_close": adj, "volume": np.full(n, 2e6)}, index=idx)


def mp(mode, **kw):
    return MODE_PARAMS[mode].model_validate(kw).model_dump()


def go(mode, frame, strategy="sma_cross", params=None, seed=1, **mode_kw):
    s = registry.get(strategy) if isinstance(strategy, str) else strategy
    return run_mode(mode, frame, s, params or {}, mp(mode, **mode_kw), costs=COSTS, sizing="fixed",
                    sizing_params=None, allow_short=False, ppy=PPY, asset_class="equity", seed=seed)


SMALL = {"fast": [5, 10], "slow": [30, 50]}


@pytest.fixture(scope="module")
def frame():
    return make_frame(1200, seed=3, mu=0.0003, sigma=0.012)


def check_main(res: ModeResult):
    m = res.main
    n = len(m.returns)
    assert n > 10
    for s in (m.equity, m.gross_returns, m.costs, m.positions, m.target):
        assert len(s) == n and s.index.equals(m.returns.index)
    assert np.all(np.isfinite(m.returns.to_numpy()))
    np.testing.assert_allclose(m.equity.to_numpy(), np.cumprod(1 + m.returns.to_numpy()), rtol=1e-12)
    assert (m.costs.to_numpy() >= 0).all()


# ----------------------------------------------------------------------------- every mode runs
def test_split(frame):
    res = go("split", frame, params={"fast": 10, "slow": 50}, train_fraction=0.7)
    check_main(res)
    assert any("least trustworthy" in w for w in res.warnings)
    f = res.folds[0]
    assert len(res.main.returns) == len(f.test_idx) and res.main.returns.index[0] == frame.index[f.test_idx[0]]
    assert f.train_idx.max() < f.test_idx.min() - LABEL_SPAN + 1
    assert len(res.fold_sharpes) == 1


def test_walk_forward(frame):
    res = go("walk_forward", frame, param_grid=SMALL, train_bars=300, test_bars=100, refit_every=50)
    check_main(res)
    n = len(frame)
    assert len(res.main.returns) == n - 300                       # OOS-stitched, starts at the first test row
    assert len(res.folds) == len(res.fold_sharpes) == len(res.main.meta["fold_params"])
    assert res.trials.returns.shape == (n, 4) and len(res.trials.params) == 4
    assert all(set(p) >= {"fast", "slow"} for p in res.trials.params)
    assert {tuple(sorted(s["params"].items())) for s in res.main.meta["selections"]} <= \
        {tuple(sorted(c.items())) for c in modes.expand_grid(SMALL)}


def test_purged_kfold(frame):
    res = go("purged_kfold", frame, param_grid=SMALL, n_splits=4, embargo_bars=5)
    check_main(res)
    assert len(res.main.returns) == len(frame)
    assert len(res.folds) == 4 and res.trials.returns.shape == (len(frame), 4)
    for f, s in zip(res.folds, res.main.meta["selections"]):          # Fold.params = selected config
        assert f.params == res.trials.params[s["config"]]


def test_cpcv(frame):
    from math import comb
    res = go("cpcv", frame, param_grid=SMALL, n_groups=5, n_test_groups=2, embargo_bars=5)
    check_main(res)
    assert len(res.folds) == comb(5, 2) == len(res.fold_sharpes)
    assert len(res.sharpe_distribution) <= comb(4, 1) and len(res.sharpe_distribution) >= 1
    assert res.main.meta["n_paths"] == comb(4, 1)
    assert res.trials.returns.shape[1] == 4


def test_mc_paths(frame):
    res = go("mc_paths", frame, params={"fast": 10, "slow": 50}, engine="gbm", n_paths=30, horizon=120,
             fit_bars=500)
    check_main(res)
    assert set(res.equity_bands) == {"p05", "p25", "p50", "p75", "p95"}
    for b in res.equity_bands.values():
        assert b.shape == (121,) and b[0] == 1.0
    assert (res.equity_bands["p05"] <= res.equity_bands["p50"] + 1e-12).all()
    assert (res.equity_bands["p50"] <= res.equity_bands["p95"] + 1e-12).all()
    assert 0.0 <= res.ruin_probability <= 1.0 and res.sharpe_distribution_kind == "mc_paths"
    loose = go("mc_paths", frame, params={"fast": 10, "slow": 50}, n_paths=30, horizon=120, fit_bars=500,
               ruin_drawdown=0.01)
    assert loose.ruin_probability >= res.ruin_probability
    assert 0 < len(res.sharpe_distribution) <= 30
    assert res.drawdown_quantiles["p05"] <= res.drawdown_quantiles["p95"]


def test_trade_bootstrap_methods(frame):
    for method in ("block_bootstrap", "trade_shuffle"):
        res = go("trade_bootstrap", frame, params={"fast": 10, "slow": 50}, method=method, n_boot=100,
                 block_len=10)
        check_main(res)
        if method == "block_bootstrap":
            assert len(res.sharpe_distribution) == 100 and res.sharpe_distribution_kind == "bootstrap"
        else:
            assert res.sharpe_distribution == [] and res.sharpe_distribution_kind == ""
            assert any("Sharpe is unchanged" in w for w in res.warnings)
        assert res.equity_bands["p50"].shape == (len(frame) + 1,)
        assert 0.0 <= res.ruin_probability <= 1.0 and res.drawdown_quantiles["p50"] >= 0


def test_permutation(frame):
    res = go("permutation", frame, params={"fast": 10, "slow": 50}, n_perm=100, block_len=10)
    check_main(res)
    assert 1 / 101 <= res.p_value <= 1.0


def test_stress(frame):
    f = make_frame(1800, seed=4, start="2019-06-03")           # covers covid_2020 and rates_2022
    res = go("stress", f, params={"fast": 10, "slow": 50})
    names = {s["name"] for s in res.stress}
    assert {"covid_2020", "rates_2022"} <= names and "gfc_2008" not in names
    keys = {"name", "start", "end", "strategy_return", "benchmark_return", "max_drawdown", "n_bars"}
    assert all(set(s) == keys for s in res.stress)
    # independent: buy & hold open-to-open over the covid window
    s = next(x for x in res.stress if x["name"] == "covid_2020")
    m = (f.index >= pd.Timestamp("2020-02-19", tz="UTC")) & (f.index < pd.Timestamp("2020-03-24", tz="UTC"))
    o = f["open"].to_numpy()
    rows = np.flatnonzero(m)
    expect = o[rows[-1] + 1] / o[rows[0]] - 1
    assert s["benchmark_return"] == pytest.approx(expect, rel=1e-9)
    assert s["n_bars"] == m.sum()
    # explicit benchmark series wins
    bm_ret = pd.Series(0.001, index=f.index)
    res2 = run_mode("stress", f, registry.get("sma_cross"), {"fast": 10, "slow": 50},
                    mp("stress", scenarios=["covid_2020"]), costs=COSTS, sizing="fixed", sizing_params=None,
                    allow_short=False, ppy=PPY, asset_class="equity", seed=1, benchmark=bm_ret)
    assert len(res2.stress) == 1
    assert res2.stress[0]["benchmark_return"] == pytest.approx(1.001 ** m.sum() - 1, rel=1e-9)
    with pytest.raises(ValueError):
        go("stress", f, scenarios=["nope"])


def test_event_equals_vectorised(frame):
    res = go("event", frame, params={"fast": 10, "slow": 50})
    check_main(res)
    ref = run_strategy(frame, registry.get("sma_cross"), {"fast": 10, "slow": 50}, COSTS, PPY, "equity")
    np.testing.assert_allclose(res.main.returns.to_numpy(), ref.returns.to_numpy(), atol=1e-12)


def test_unknown_mode_and_bad_grid(frame):
    with pytest.raises(ValueError):
        run_mode("nope", frame, "sma_cross", {}, {}, costs=COSTS, ppy=PPY, asset_class="equity", seed=1)
    with pytest.raises(ValueError):
        go("purged_kfold", frame, param_grid={"bogus": [1, 2]})


# ----------------------------------------------------------------------------- no lookahead in selection
def test_walk_forward_selector_never_sees_test_rows(frame, monkeypatch):
    calls = []
    orig = modes._select_best

    def spy(R, idx, metric, ppy):
        calls.append(np.asarray(idx).copy())
        return orig(R, idx, metric, ppy)

    monkeypatch.setattr(modes, "_select_best", spy)
    res = go("walk_forward", frame, param_grid=SMALL, train_bars=300, test_bars=100, refit_every=50)
    sels = res.main.meta["selections"]
    assert len(calls) == len(sels) > 3
    for idx, s in zip(calls, sels):
        a, b = s["rows"]
        assert idx.max() < a - LABEL_SPAN + 1 and idx.max() <= a - LABEL_SPAN      # purge: label span clear
        assert idx.size > 0
        assert idx.max() < a                                                       # no test (or later) row
        assert idx.min() >= a - 300                                                # rolling window length
    # anchored scheme starts at row 0
    calls.clear()
    go("walk_forward", frame, param_grid=SMALL, train_bars=300, test_bars=100, refit_every=100,
       scheme="anchored")
    assert all(c.min() == 0 for c in calls)


def test_walk_forward_future_change_does_not_change_past_selection():
    """Independent check: rewrite every row after the first test block; the first selection (and the
    first block's stitched P&L) must not change."""
    f1 = make_frame(900, seed=7)
    f2 = f1.copy()
    for c in ("open", "high", "low", "close", "adj_close"):
        f2.iloc[500:, f2.columns.get_loc(c)] = f1[c].iloc[500:].to_numpy() * np.linspace(1, 3, 400)
    kw = dict(param_grid=SMALL, train_bars=300, test_bars=100, refit_every=100)
    r1, r2 = go("walk_forward", f1, **kw), go("walk_forward", f2, **kw)
    s1, s2 = r1.main.meta["selections"], r2.main.meta["selections"]
    assert s1[0]["params"] == s2[0]["params"] and s1[1]["params"] == s2[1]["params"]
    # first two test blocks cover rows 300..499 -> main rows 0..199: identical net returns up to the
    # last row whose open-to-open return still uses rows < 500 (row 498)
    np.testing.assert_allclose(r1.main.returns.to_numpy()[:198], r2.main.returns.to_numpy()[:198], atol=1e-12)


def test_purge_and_embargo_in_cv_selection(frame, monkeypatch):
    calls = []
    orig = modes._select_best
    monkeypatch.setattr(modes, "_select_best", lambda R, idx, m, p: (calls.append(np.asarray(idx).copy()),
                                                                     orig(R, idx, m, p))[1])
    emb = 7
    res = go("purged_kfold", frame, param_grid=SMALL, n_splits=4, embargo_bars=emb)
    for idx, f in zip(calls, res.folds):
        a, b = f.test_idx[0], f.test_idx[-1]
        assert not np.isin(idx, f.test_idx).any()
        # rows j with [j, j+span] touching the block, or within the embargo after it, are gone
        banned = np.arange(max(0, a - LABEL_SPAN), min(len(frame), b + emb + 1))
        assert not np.isin(idx, banned).any()
        # and the rows immediately outside the banned zone ARE present
        if a - LABEL_SPAN - 1 >= 0:
            assert (a - LABEL_SPAN - 1) in idx
        if b + emb + 1 < len(frame):
            assert (b + emb + 1) in idx
    calls.clear()
    res = go("cpcv", frame, param_grid=SMALL, n_groups=5, n_test_groups=2, embargo_bars=emb)
    assert len(calls) == len(res.folds)
    for idx, f in zip(calls, res.folds):
        assert not np.isin(idx, f.test_idx).any()
        assert not np.isin(idx + LABEL_SPAN, f.test_idx).any()       # no train label horizon reaches a test row


def test_stitched_target_matches_independent_config_runs(frame):
    res = go("purged_kfold", frame, param_grid=SMALL, n_splits=4, embargo_bars=5)
    strat = registry.get("sma_cross")
    for s, f in zip(res.main.meta["selections"], res.folds):
        ref = run_strategy(frame, strat, {**strat.defaults, **s["params"]}, COSTS, PPY, "equity")
        np.testing.assert_array_equal(res.main.target.to_numpy()[f.test_idx], ref.target.to_numpy()[f.test_idx])
    # costs are charged once on the stitched target: main equals run_vectorised on it
    ref = run_vectorised(frame, res.main.target, COSTS, PPY, "equity")
    np.testing.assert_allclose(res.main.returns.to_numpy(), ref.returns.to_numpy(), atol=1e-15)


# ----------------------------------------------------------------------------- overfitting statistics
def _trial_pbo(f, seed=0):
    res = go("purged_kfold", f, strategy="sma_cross", n_splits=3, embargo_bars=5, seed=seed)  # default grid
    M = res.trials.returns.to_numpy()
    return bm.pbo_cscv(M, 16)[0], M


def test_noise_grid_pbo_about_half_and_dsr_below_psr():
    """No edge anywhere (zero-drift GBM). Under H0 the IS-best config's OOS rank is uniform on 1..9, so
    P(logit <= 0) = 5/9 = 0.56. One realisation is noisy because the 9 SMA configs are strongly
    correlated (few effective trials): the per-frame PBO has sd ~0.25-0.3, so the mean of 14 frames has
    SE ~0.08 and the bounds [0.30, 0.82] are ~3 SE around 0.56."""
    pbos, best_pairs = [], []
    for s in range(14):
        p, M = _trial_pbo(make_frame(1500, seed=100 + s, mu=0.0, sigma=0.01))
        pbos.append(p)
        best_pairs.append(M)
    assert 0.30 <= float(np.mean(pbos)) <= 0.82, pbos
    # DSR < PSR for the best of the 9 noise configs
    M = best_pairs[0]
    n = M.shape[0]
    sr = M.mean(0) / M.std(0, ddof=1)
    j = int(np.argmax(sr))
    d = M[:, j] - M[:, j].mean()
    sk, ku = (d ** 3).mean() / (d ** 2).mean() ** 1.5, (d ** 4).mean() / (d ** 2).mean() ** 2
    p = bm.psr(sr[j], n, sk, ku, 0.0)
    q = bm.dsr(sr[j], n, sk, ku, 9, float(np.var(sr, ddof=1)))
    assert q < p


def test_planted_edge_selected_and_low_pbo():
    """AR(1) returns, phi = 0.3: the 1-bar momentum rule (k = 1) has a real edge, longer lookbacks do not."""
    f = ar_frame(2000, phi=0.3, sigma=0.01, seed=11)
    res = go("purged_kfold", f, strategy=LagMom(), n_splits=5, embargo_bars=5)
    picked = [s["params"]["k"] for s in res.main.meta["selections"]]
    assert picked.count(1) >= 4, picked                       # chosen on (nearly) every train set
    M = res.trials.returns.to_numpy()
    sh = M.mean(0) / M.std(0, ddof=1) * np.sqrt(PPY)
    assert int(np.argmax(sh)) == 0 and sh[0] > 1.0
    pbo, _ = bm.pbo_cscv(M, 16)
    assert pbo <= 0.15, pbo
    assert bm.sharpe(res.main.returns.to_numpy(), PPY) > 0.5


def test_permutation_p_small_with_planted_edge_and_large_without():
    f = ar_frame(2000, phi=0.3, sigma=0.01, seed=12)
    res = go("permutation", f, strategy=LagMom(), params={"k": 1}, n_perm=200, block_len=1,
             method="shuffle_returns")
    assert res.p_value <= 0.02, res.p_value                   # 1/201 floor
    # no edge: p is ~Uniform(0,1) (SE-wise a single draw can be small; bound at 0.005 = 1/201 * 1)
    g = make_frame(2000, seed=21, mu=0.0, sigma=0.01)
    ps = [go("permutation", g, strategy=LagMom(), params={"k": 5}, n_perm=100, block_len=1,
             method="shuffle_returns", seed=s).p_value for s in range(3)]
    assert max(ps) > 0.05, ps


def test_p_value_formula(frame):
    res = go("permutation", frame, params={"fast": 10, "slow": 50}, n_perm=100, block_len=10)
    null = np.asarray(res.sharpe_distribution)
    obs = bm.sharpe(res.main.returns.to_numpy(), PPY)
    assert res.p_value == pytest.approx((1 + np.sum(null >= obs)) / 101)


# ----------------------------------------------------------------------------- determinism and cancel
@pytest.mark.parametrize("mode,kw", [
    ("trade_bootstrap", dict(n_boot=60, block_len=10)),
    ("permutation", dict(n_perm=60, block_len=10)),
    ("mc_paths", dict(n_paths=12, horizon=60, fit_bars=400)),
    ("cpcv", dict(param_grid=SMALL, n_groups=4, n_test_groups=2)),
])
def test_deterministic_per_seed(frame, mode, kw):
    a = go(mode, frame, params={"fast": 10, "slow": 50}, seed=5, **kw) if mode != "cpcv" else go(mode, frame, seed=5, **kw)
    b = go(mode, frame, params={"fast": 10, "slow": 50}, seed=5, **kw) if mode != "cpcv" else go(mode, frame, seed=5, **kw)
    c = go(mode, frame, params={"fast": 10, "slow": 50}, seed=6, **kw) if mode != "cpcv" else go(mode, frame, seed=6, **kw)
    assert a.sharpe_distribution == b.sharpe_distribution and a.p_value == b.p_value
    if mode in ("trade_bootstrap", "permutation", "mc_paths"):
        assert a.sharpe_distribution != c.sharpe_distribution


@pytest.mark.parametrize("mode,kw", [
    ("split", {}), ("walk_forward", dict(param_grid=SMALL, train_bars=300, test_bars=100)),
    ("purged_kfold", dict(param_grid=SMALL)), ("cpcv", dict(param_grid=SMALL)),
    ("mc_paths", dict(n_paths=10, horizon=30, fit_bars=300)), ("trade_bootstrap", {}),
    ("permutation", {}), ("stress", {}), ("event", {}),
])
def test_cancel_raises(frame, mode, kw):
    with pytest.raises(Cancelled):
        run_mode(mode, frame, registry.get("sma_cross"), {"fast": 10, "slow": 50}, mp(mode, **kw), costs=COSTS,
                 ppy=PPY, asset_class="equity", seed=1, cancel=lambda: True)


def test_event_cancel_flips_immediately_and_midway(frame):
    kw = dict(costs=COSTS, ppy=PPY, asset_class="equity", seed=1)
    s = registry.get("sma_cross")
    with pytest.raises(Cancelled):
        run_mode("event", frame, s, {"fast": 10, "slow": 50}, mp("event"), cancel=lambda: True, **kw)
    n = {"c": 0}

    def cancel():
        n["c"] += 1
        return n["c"] > 50            # flips inside the bar loop, not before it

    with pytest.raises(Cancelled):
        run_mode("event", frame, s, {"fast": 10, "slow": 50}, mp("event"), cancel=cancel, **kw)
    assert n["c"] < len(frame)        # stopped long before the end of the loop


def test_cancel_midway_in_config_loop(frame):
    n = {"c": 0}

    def cancel():
        n["c"] += 1
        return n["c"] > 3

    with pytest.raises(Cancelled):
        run_mode("purged_kfold", frame, registry.get("sma_cross"), {}, mp("purged_kfold"), costs=COSTS,
                 ppy=PPY, asset_class="equity", seed=1, cancel=cancel)
    assert n["c"] <= 6                                          # stopped within a loop step or two


def test_progress_called(frame):
    seen = []
    run_mode("walk_forward", frame, registry.get("sma_cross"), {}, mp("walk_forward", param_grid=SMALL,
             train_bars=300, test_bars=100), costs=COSTS, ppy=PPY, asset_class="equity", seed=1,
             progress=lambda p, s: seen.append((p, s)))
    assert seen and all(0 <= p <= 100 for p, _ in seen)


# ----------------------------------------------------------------------------- awkward inputs
def test_flat_strategy_and_short_frame():
    f = make_frame(300, seed=1)
    res = go("permutation", f, strategy="sma_cross", params={"fast": 10, "slow": 250}, n_perm=50, block_len=5)
    assert res.p_value is None or 0 < res.p_value <= 1                  # may barely trade; must not crash
    with pytest.raises(ValueError):
        go("walk_forward", f, param_grid=SMALL, train_bars=504)          # not enough rows
    one = go("purged_kfold", f, strategy="buy_hold", n_splits=3)         # empty space -> a single config
    assert one.trials.returns.shape[1] == 1 and any("one configuration" in w.lower() for w in one.warnings)


@pytest.mark.slow
def test_timings_2500_rows(capsys):
    import time
    f = make_frame(2500, seed=9)
    rows = []
    for mode in modes.MODES:
        t = time.perf_counter()
        go(mode, f, params={"fast": 20, "slow": 100})
        rows.append((mode, time.perf_counter() - t))
    with capsys.disabled():
        print("\nmode timings, 2500 rows, defaults:", {m: round(s, 2) for m, s in rows})
