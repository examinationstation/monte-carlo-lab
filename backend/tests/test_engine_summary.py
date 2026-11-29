"""Tests for engines.summary."""
import json

import numpy as np
import pytest

import time

from engines.summary import regime_share, summarise, summarise_assets, variance_fan

KEYS = {"quantiles", "display_paths", "terminal_hist", "terminal_kde", "stats", "convergence", "notes"}
STAT_KEYS = {"mean_terminal", "median_terminal", "std_terminal", "expected_return", "var95", "cvar95",
             "var99", "cvar99", "p_up", "p_touch_target", "p_touch_stop", "max_drawdown_quantiles"}


def rw(n=2000, h=60, seed=0, drift=0.0, sig=0.02):
    rng = np.random.default_rng(seed)
    lp = np.cumsum(drift + sig * rng.standard_normal((n, h)), axis=1)
    return np.concatenate([np.full((n, 1), 100.0), 100 * np.exp(lp)], axis=1).astype(np.float32)


def test_shape_and_json_safe():
    out = summarise(rw(), 100.0, target=120, stop=80, display_paths=50, seed=1)
    assert set(out) == KEYS and set(out["stats"]) == STAT_KEYS
    assert set(out["quantiles"]) == {"p01", "p05", "p25", "p50", "p75", "p95", "p99"}
    assert len(out["display_paths"]) == 50 and len(out["display_paths"][0]) == 61
    assert len(out["terminal_hist"]["counts"]) == len(out["terminal_hist"]["bin_edges"]) - 1 <= 60
    assert sum(out["terminal_hist"]["counts"]) == 2000
    json.dumps(out)


def test_quantiles_monotone_every_step():
    q = summarise(rw(), 100.0)["quantiles"]
    arr = np.array([q[k] for k in ["p01", "p05", "p25", "p50", "p75", "p95", "p99"]])
    assert (np.diff(arr, axis=0) >= 0).all()
    assert (arr[:, 0] == 100.0).all()


def test_display_includes_median_path_and_deterministic():
    p = rw()
    a = summarise(p, 100.0, display_paths=20, seed=3)["display_paths"]
    b = summarise(p, 100.0, display_paths=20, seed=3)["display_paths"]
    assert a == b
    term = p[:, -1].astype(float)
    med = p[np.argmin(np.abs(term - np.median(term)))].astype(float).tolist()
    assert med in a
    assert summarise(p, 100.0, display_paths=0)["display_paths"] == []
    assert len(summarise(p[:5], 100.0, display_paths=300)["display_paths"]) == 5


def test_var_sign_lossy():
    p = rw(drift=-0.01)
    s = summarise(p, 100.0)["stats"]
    assert s["var95"] > 0 and s["cvar95"] >= s["var95"] and s["cvar99"] >= s["var99"]


def test_var_cvar_hand_computed():
    # terminals 50..149 -> R = -0.50, -0.49, ..., +0.49 (k = 0..99, R = 0.01k - 0.5)
    term = np.arange(50, 150, dtype=np.float32)
    p = np.stack([np.full_like(term, 100.0), term], axis=1)
    s = summarise(p, 100.0)["stats"]
    # linear-interp 5% quantile sits at k = 4.95 -> R = -0.4505; tail = k 0..4 -> mean R = -0.48
    assert s["var95"] == pytest.approx(0.4505)
    assert s["cvar95"] == pytest.approx(0.48)
    assert s["p_up"] == pytest.approx(0.49)       # terminals 101..149


def test_touch_probabilities():
    p = rw()
    s = summarise(p, 100.0, target=90.0, stop=110.0)["stats"]
    assert s["p_touch_target"] == 1.0 and s["p_touch_stop"] == 1.0
    s = summarise(p, 100.0)["stats"]
    assert s["p_touch_target"] is None and s["p_touch_stop"] is None
    s = summarise(p, 100.0, target=1e9, stop=1e-9)["stats"]
    assert s["p_touch_target"] == 0.0 and s["p_touch_stop"] == 0.0


def test_drawdown_monotone_up_zero_and_known():
    up = np.tile(100.0 * 1.01 ** np.arange(11), (5, 1)).astype(np.float32)
    dq = summarise(up, 100.0)["stats"]["max_drawdown_quantiles"]
    assert dq == {"p05": 0.0, "p50": 0.0, "p95": 0.0}
    one = np.array([[100, 120, 60, 90]], dtype=np.float32)
    assert summarise(one, 100.0)["stats"]["max_drawdown_quantiles"]["p50"] == pytest.approx(0.5)


def test_single_path_and_single_step():
    out = summarise(np.array([[100.0, 105.0, 99.0]], dtype=np.float32), 100.0)
    assert out["convergence"] == [{"n": 1, "mean": pytest.approx(99.0), "std_error": 0.0}]
    assert out["terminal_kde"] == {"x": [], "y": []}
    assert out["stats"]["std_terminal"] == 0.0
    out = summarise(rw(n=300, h=1), 100.0)
    assert len(out["quantiles"]["p50"]) == 2
    json.dumps(out)


def test_constant_paths():
    p = np.full((50, 11), 100.0, dtype=np.float32)
    out = summarise(p, 100.0, target=100.0)
    assert out["terminal_kde"] == {"x": [], "y": []}
    assert out["terminal_hist"]["counts"] == [50]
    assert out["stats"]["var95"] == 0.0 and out["stats"]["p_up"] == 0.0
    assert out["stats"]["p_touch_target"] == 1.0
    json.dumps(out)


def test_convergence_points():
    c = summarise(rw(n=1000), 100.0)["convergence"]
    assert [x["n"] for x in c] == [100, 200, 400, 800, 1000]
    assert all(x["std_error"] > 0 for x in c)


# ---------------------------------------------------------------- rev 3 additions
def test_3d_rejected_by_summarise():
    with pytest.raises(ValueError, match="summarise_assets"):
        summarise(np.ones((2, 5, 4), dtype=np.float32), 1.0)


def test_subsample_note_and_exact_stats():
    p = rw(n=25_000, h=10)
    out = summarise(p, 100.0, display_paths=10)
    assert not any("subsample" in n for n in out["notes"])      # fan uses every path now
    R = p[:, -1].astype(float) / 100 - 1
    assert out["stats"]["var95"] == pytest.approx(-np.quantile(R, 0.05))      # all paths used
    assert sum(out["terminal_hist"]["counts"]) == 25_000
    # the fan is exact (all paths)
    exact = np.quantile(p[:, -1].astype(float), 0.5)
    assert out["quantiles"]["p50"][-1] == pytest.approx(exact)
    assert summarise(rw(n=500), 100.0)["notes"] == []


def test_summarise_assets_portfolio():
    rng = np.random.default_rng(1)
    n, h = 3000, 20
    assets = np.stack([rw(n, h, seed=i, sig=0.01) * (s / 100) for i, s in enumerate([100, 50, 20])]).astype(np.float32)
    S0s = [100.0, 50.0, 20.0]
    out = summarise_assets(assets, S0s, ["A", "B", "C"], display_paths=15, seed=2)
    json.dumps(out)
    assert [a["name"] for a in out["assets"]] == ["A", "B", "C"]
    assert out["assets"][1]["S0"] == 50.0 and set(out["assets"][1]["stats"]) == STAT_KEYS
    assert out["portfolio"]["S0"] == 1.0 and out["weights"] == pytest.approx([1 / 3] * 3)
    assert all(v == pytest.approx(1.0) for v in [out["portfolio"]["quantiles"][k][0] for k in ("p01", "p50", "p99")])
    assert out["primary"]["quantiles"] == out["assets"][0]["quantiles"]
    assert len(out["primary"]["display_paths"]) == 15
    assert out["primary"]["stats"] == summarise(assets[0], 100.0, display_paths=15, seed=2)["stats"]
    # equal-weight buy-and-hold portfolio mean terminal value = average of asset growth means
    growth = np.mean([assets[i][:, -1].astype(float).mean() / S0s[i] for i in range(3)])
    assert out["portfolio"]["stats"]["mean_terminal"] == pytest.approx(growth, rel=1e-4)
    # concentrated weights reproduce the single asset
    solo = summarise_assets(assets, S0s, ["A", "B", "C"], weights=[2, 0, 0])
    assert solo["weights"] == [1.0, 0.0, 0.0]
    assert np.allclose(solo["portfolio"]["quantiles"]["p50"], np.array(solo["assets"][0]["quantiles"]["p50"]) / 100, rtol=1e-5)
    with pytest.raises(ValueError):
        summarise_assets(assets, S0s[:2], ["A", "B", "C"])
    with pytest.raises(ValueError):
        summarise_assets(assets, S0s, ["A", "B", "C"], weights=[0, 0, 0])


def test_summarise_assets_explicit_portfolio_paths():
    a = np.stack([rw(200, 5, seed=1), rw(200, 5, seed=2)])
    port = np.ones((200, 6), dtype=np.float32)
    out = summarise_assets(a, [100.0, 100.0], ["X", "Y"], portfolio_paths=port)
    assert out["portfolio"]["stats"]["mean_terminal"] == 1.0
    assert out["portfolio"]["stats"]["var95"] == 0.0


def test_variance_fan_known_answer():
    v = np.tile(np.array([0.0001, 0.0004, 0.0009], dtype=np.float32), (50, 1))
    fan = variance_fan(v, 252)
    assert set(fan) == {"p05", "p25", "p50", "p75", "p95"}
    assert fan["p50"] == pytest.approx([0.01 * np.sqrt(252), 0.02 * np.sqrt(252), 0.03 * np.sqrt(252)], rel=1e-6)
    v2 = np.random.default_rng(0).uniform(0, 1e-3, (40, 8)).astype(np.float32)
    f2 = variance_fan(v2, 365)
    assert all(f2["p05"][i] <= f2["p50"][i] <= f2["p95"][i] for i in range(8))
    json.dumps(f2)


def test_regime_share():
    r = np.array([[0, 0, 1], [1, 0, 1], [1, 1, 2], [0, 0, 2]], dtype=np.int8)
    sh = regime_share(r, 3)
    assert sh == [[0.5, 0.75, 0.0], [0.5, 0.25, 0.5], [0.0, 0.0, 0.5]]
    assert np.allclose(np.sum(sh, axis=0), 1.0)
    with pytest.raises(ValueError):
        regime_share(r, 2)


def test_performance_100k_x_500():
    rng = np.random.default_rng(0)
    lp = np.cumsum(0.0004 + 0.012 * rng.standard_normal((100_000, 500), dtype=np.float32), axis=1, dtype=np.float32)
    p = np.concatenate([np.full((100_000, 1), 100.0, np.float32), 100 * np.exp(lp)], axis=1).astype(np.float32)
    t = time.perf_counter()
    out = summarise(p, 100.0, target=110, stop=90, display_paths=300)
    dt = time.perf_counter() - t
    print(f"PERF summarise 100k x 500: {dt:.3f}s")
    assert dt < 2.5 and len(out["quantiles"]["p50"]) == 501