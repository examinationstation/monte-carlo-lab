"""Tests for models.deep: LSTM, GRU, TFTLite (needs torch; the file is skipped without it).

Independent anchors: simulated DGPs with known truth (iid Student-t, GARCH(1,1) with the closed-form
conditional variance recursion), the model-independent window builder, and the registry fallback
when torch is missing (simulated by sys.modules["torch"] = None).
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from scipy import stats

pytest.importorskip("torch")

import models.deep as deep  # noqa: E402
from core.types import FORECAST_QUANTILES  # noqa: E402
from models import registry  # noqa: E402
from models.evaluate import origin_seed, rolling_origin  # noqa: E402
from models.registry import get_model  # noqa: E402

NAMES = ("lstm", "gru", "tft_lite")
BACKEND = Path(__file__).resolve().parents[1]


# ----------------------------------------------------------------------------- helpers
def frame_from_returns(r: np.ndarray) -> pd.DataFrame:
    close = 100.0 * np.exp(np.concatenate([[0.0], np.cumsum(r)]))
    idx = pd.bdate_range("2010-01-04", periods=close.size, tz="UTC")
    return pd.DataFrame({"open": close, "high": close, "low": close, "close": close,
                         "adj_close": close, "volume": 1.0}, index=idx)


def t_returns(n: int, seed: int, df: float = 5.0, sd: float = 0.01) -> np.ndarray:
    """iid Student-t(df) returns rescaled to standard deviation sd."""
    rng = np.random.default_rng(seed)
    return sd * rng.standard_t(df, n) * np.sqrt((df - 2) / df)


SBAR, ALPHA, BETA = 0.01, 0.12, 0.86            # persistence 0.98: strong, predictable vol clustering


def garch_returns(n: int, seed: int):
    """Normal GARCH(1,1). Returns (r, sigma2_next) where sigma2_next[t] = TRUE Var(r[t+1] | r[:t+1])."""
    rng = np.random.default_rng(seed)
    omega = SBAR ** 2 * (1 - ALPHA - BETA)
    s2 = np.empty(n + 1)
    r = np.empty(n)
    s2[0] = SBAR ** 2
    for t in range(n):
        r[t] = np.sqrt(s2[t]) * rng.standard_normal()
        s2[t + 1] = omega + ALPHA * r[t] ** 2 + BETA * s2[t]
    return r, s2[1:]


def true_sd_yh(s2_next: float, h: int) -> float:
    j = np.arange(h)
    return float(np.sqrt(np.sum(SBAR ** 2 + (ALPHA + BETA) ** j * (s2_next - SBAR ** 2))))


def pit_value(samples: np.ndarray, y: float) -> float:
    return float(np.mean(samples < y) + 0.5 * np.mean(samples == y))


def small_frame(n: int = 700, seed: int = 1) -> pd.DataFrame:
    return frame_from_returns(t_returns(n - 1, seed))


# ----------------------------------------------------------------------------- 1. contract
@pytest.mark.parametrize("name", NAMES)
def test_contract(name):
    f = small_frame()
    m = get_model(name)
    assert m.name == name and isinstance(m.min_obs, int) and m.uses_features is False
    assert isinstance(registry.describe(name)["description"], str) and registry.describe(name)["description"]
    assert m.fit(f, 252) is m
    for h, n in ((1, 200), (10, 500)):
        out = m.predict(h, n, 3)
        s = out.samples
        assert s.dtype == np.float64 and s.shape == (n, h) and np.isfinite(s).all()
        assert out.point.shape == (h,) and out.point.dtype == np.float64
        assert list(out.quantiles) == list(FORECAST_QUANTILES)          # exact float keys, in order
        for q in FORECAST_QUANTILES:                                    # exact empirical quantiles
            assert out.quantiles[q].dtype == np.float64
            assert np.allclose(out.quantiles[q], np.quantile(s, q, axis=0))
        assert out.notes["point"] == "median" and np.allclose(out.point, np.quantile(s, 0.5, axis=0))
        assert out.model == name
        json.dumps(out.notes, allow_nan=False)                          # JSON-safe
        for k in ("epochs_run", "best_val_pinball", "window", "train_rows"):
            assert k in out.notes
        steps = np.diff(s, axis=1, prepend=0.0)                         # cumulative paths: steps finite
        assert np.isfinite(steps).all()
    out = m.predict(10, 400, 3)
    assert np.all(np.diff(out.samples[np.argsort(out.samples[:, -1])], axis=0)[:, -1] >= 0)


@pytest.mark.parametrize("name", NAMES)
def test_bad_arguments_and_short_frames(name):
    f = small_frame()
    with pytest.raises(ValueError, match="before fit"):
        get_model(name).predict(5, 100, 0)
    with pytest.raises(ValueError, match="need >= 400"):
        get_model(name).fit(f.iloc[:399], 252)
    m = get_model(name).fit(f, 252)
    with pytest.raises(ValueError):
        m.predict(0, 100, 0)
    with pytest.raises(ValueError):
        m.predict(5, 1, 0)
    with pytest.raises(ValueError, match="training rows"):
        m.predict(600, 100, 0)                                          # horizon leaves no training rows
    bad = f.copy()
    bad.iloc[10, bad.columns.get_loc("adj_close")] = -1.0
    with pytest.raises(ValueError):
        get_model(name).fit(bad, 252)
    with pytest.raises(ValueError):
        get_model(name, max_epochs=0)
    with pytest.raises(ValueError):
        get_model("tft_lite", hidden=15)
    # constant prices: zero variance is reported, not a NaN forecast
    flat = frame_from_returns(np.zeros(500))
    with pytest.raises(ValueError):
        get_model(name).fit(flat, 252).predict(5, 50, 0)


# ----------------------------------------------------------------------------- 2. determinism
@pytest.mark.parametrize("name", NAMES)
def test_deterministic_in_process_and_global_rng_untouched(name):
    import torch

    f = small_frame(600, 2)
    torch.manual_seed(123)
    before = torch.get_rng_state().clone()
    threads = torch.get_num_threads()
    np.random.seed(5)
    nstate = np.random.get_state()[1].copy()
    a = get_model(name).fit(f, 252)
    oa = a.predict(5, 300, 9)
    assert torch.equal(before, torch.get_rng_state())                   # global torch RNG untouched
    assert torch.get_num_threads() == threads                           # thread count restored
    assert np.array_equal(nstate, np.random.get_state()[1])              # global numpy RNG untouched
    ob = get_model(name).fit(f, 252).predict(5, 300, 9)
    assert np.array_equal(oa.samples, ob.samples)                       # bit-identical across fits
    assert not np.array_equal(oa.samples, a.predict(5, 300, 10).samples)    # seed only drives sampling
    assert set(a._cache) == {5}
    a.predict(10, 100, 1)
    assert set(a._cache) == {5, 10}


_CHILD = """
import sys, hashlib
sys.path.insert(0, {tests!r})
import numpy as np
from test_models_deep import small_frame
from models.registry import get_model
f = small_frame(600, 2)
o = get_model({name!r}).fit(f, 252).predict(5, 300, 9)
print(hashlib.sha256(o.samples.tobytes()).hexdigest())
"""


@pytest.mark.parametrize("name", NAMES)
def test_deterministic_in_fresh_subprocess(name):
    import hashlib

    f = small_frame(600, 2)
    here = hashlib.sha256(get_model(name).fit(f, 252).predict(5, 300, 9).samples.tobytes()).hexdigest()
    code = _CHILD.format(tests=str(Path(__file__).resolve().parent), name=name)
    res = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, capture_output=True, text=True,
                         env={**__import__("os").environ, "PYTHONPATH": str(BACKEND)}, timeout=300)
    assert res.returncode == 0, res.stderr[-2000:]
    assert res.stdout.strip().splitlines()[-1] == here


# ----------------------------------------------------------------------------- 3. no lookahead
def test_window_builder_never_touches_rows_after_origin():
    rng = np.random.default_rng(0)
    lp = np.cumsum(rng.normal(0, 0.01, 300))
    knots, L, h = (1, 5, 10), 24, 10
    R, Y, ts = deep.build_windows(lp, L, h, knots)
    assert ts[-1] + h == len(lp) - 1 and ts[0] == L                     # last training target IS the origin
    assert len(R) == len(Y) == len(ts) == len(lp) - L - h
    # known answer: first row
    assert np.allclose(R[0], np.diff(lp)[:L])
    assert np.allclose(Y[0], [lp[L + k] - lp[L] for k in knots])
    # prefix property: building on lp[:T+1] equals the rows of a longer series with t + h <= T
    T = 200
    R2, Y2, ts2 = deep.build_windows(lp[: T + 1], L, h, knots)
    R3, Y3, ts3 = deep.build_windows(lp, L, h, knots)
    keep = ts3 + h <= T
    assert np.array_equal(R2, R3[keep]) and np.array_equal(Y2, Y3[keep]) and np.array_equal(ts2, ts3[keep])
    # garbage after T does not change the prefix build (inputs and targets only read rows <= T)
    lp_bad = lp.copy()
    lp_bad[T + 1:] = 1e6 * rng.standard_normal(len(lp) - T - 1)
    R4, Y4, _ = deep.build_windows(lp_bad[: T + 1], L, h, knots)
    assert np.array_equal(R4, R2) and np.array_equal(Y4, Y2)
    # too short -> empty, not an error
    assert len(deep.build_windows(lp[:20], L, h, knots)[0]) == 0


@pytest.mark.parametrize("name", NAMES)
def test_poison_after_origin(name):
    """Forecast at origin t uses frame.iloc[:t + 1] only: replacing every row after t by garbage
    (huge, random, negative-return) changes nothing, through the real rolling_origin path too."""
    base = small_frame(800, 4)
    kw = dict(ppy=252, model_name=name, horizon=5, holdout_days=300, step=60, n_samples=200,
              seed=11, max_origins=2, keep_samples=200)
    r1 = rolling_origin(base, **kw)[0]
    t = base.index.get_loc(r1.origin)                    # first origin, strictly inside the frame
    assert t < len(base) - 50
    poisoned = base.copy()
    rng = np.random.default_rng(1)
    garbage = np.exp(rng.normal(0, 3.0, len(base) - t - 1)) * 1e3
    for c in ("open", "high", "low", "close", "adj_close"):
        poisoned.iloc[t + 1:, poisoned.columns.get_loc(c)] = garbage
    poisoned.iloc[t + 1:, poisoned.columns.get_loc("volume")] = 1e12
    a = get_model(name).fit(base.iloc[: t + 1], 252).predict(5, 200, 3)
    b = get_model(name).fit(poisoned.iloc[: t + 1], 252).predict(5, 200, 3)
    assert np.array_equal(a.samples, b.samples)
    r2 = rolling_origin(poisoned, **kw)[0]
    assert r1.origin == r2.origin
    assert np.array_equal(r1.samples, r2.samples) and np.array_equal(r1.point, r2.point)
    man = get_model(name).fit(base.iloc[: t + 1], 252).predict(5, 200, origin_seed(11, t))
    assert np.array_equal(r1.samples, man.samples)


@pytest.mark.parametrize("name", NAMES)
def test_training_windows_inside_frame_in_real_fit(name, monkeypatch):
    seen = []
    real = deep.build_windows

    def spy(lp, window, h, knots):
        out = real(lp, window, h, knots)
        seen.append((len(lp), h, int(out[2].max())))
        return out

    monkeypatch.setattr(deep, "build_windows", spy)
    f = small_frame(600, 6)
    get_model(name).fit(f, 252).predict(7, 50, 0)
    n_rows, h, tmax = seen[0]
    assert n_rows == 600 and tmax + h == n_rows - 1


# ----------------------------------------------------------------------------- 4. calibration
def _origins(name, r, h, n_or, window, stride, seed0=100):
    f = frame_from_returns(r)
    cum = np.log(f["adj_close"].to_numpy())
    cover, pits, widths, t_list = [], [], [], []
    for i in range(n_or):
        t = window + i * stride                               # origin row (last visible row)
        out = get_model(name).fit(f.iloc[t - window + 1: t + 1], 252).predict(h, 500, seed0 + i)
        y = cum[t + h] - cum[t]
        lo, hi = out.quantiles[0.05][-1], out.quantiles[0.95][-1]
        cover.append(lo <= y <= hi)
        pits.append(pit_value(out.samples[:, -1], y))
        widths.append(hi - lo)
        t_list.append(t)
    return np.array(cover, float), np.array(pits), np.array(widths), np.array(t_list)


@pytest.mark.slow
@pytest.mark.timeout(1200)
@pytest.mark.parametrize("name", NAMES)
def test_calibration_on_iid_student_t(name):
    """iid Student-t(5) daily returns (sd 1%): a conditional-quantile net is correctly specified
    (the right answer is the constant unconditional quantile). h = 5, 200 origins spaced 5 rows
    apart (non-overlapping targets, so binomial/PIT SEs apply), each refit on the trailing 1000
    rows. coverage90 in [0.85, 0.95] (binomial SE sqrt(.9*.1/200) = 2.1%, so +-2.4 SE); mean PIT
    within 3 SE of 0.5 (SE = sqrt(1/12/200) = 0.0204)."""
    h, n_or, window, stride = 5, 200, 1000, 5
    r = t_returns(window + n_or * stride + h + 5, 31)
    t0 = time.perf_counter()
    cover, pits, _, _ = _origins(name, r, h, n_or, window, stride)
    sec = time.perf_counter() - t0
    cov, mp = cover.mean(), pits.mean()
    se_c, se_p = np.sqrt(0.9 * 0.1 / n_or), np.sqrt(1 / 12 / n_or)
    print(f"\nCAL iid-t {name}: coverage90={cov:.3f} (SE {se_c:.3f}) meanPIT={mp:.3f} (SE {se_p:.3f}) "
          f"origins={n_or} {sec / n_or:.2f}s/origin")
    assert 0.85 <= cov <= 0.95, (name, cov)
    assert abs(mp - 0.5) < 3 * se_p, (name, mp)


@pytest.mark.slow
@pytest.mark.timeout(1200)
@pytest.mark.parametrize("name", NAMES)
def test_calibration_and_vol_tracking_on_garch(name):
    """GARCH(1,1) (alpha .12, beta .86, persistence .98): sigma_t is a function of the observed return
    history, so the 24-return window carries it. h = 5, 200 origins 5 rows apart, trailing 1500-row
    refit. Checks: coverage90 in [0.85, 0.95] (SE 2.1%), mean PIT = 0.5 +- 3 SE (0.0204), and the
    5-95 width tracks the TRUE sd of y_5: Spearman > 0.3 (the null SE of a rank correlation at
    n = 200 is 1/sqrt(199) = 0.071, so 0.3 is > 4 SE)."""
    h, n_or, window, stride = 5, 200, 1500, 5
    r, s2n = garch_returns(window + n_or * stride + h + 5, 11)
    t0 = time.perf_counter()
    cover, pits, widths, ts = _origins(name, r, h, n_or, window, stride)
    sec = time.perf_counter() - t0
    truth = np.array([true_sd_yh(s2n[t - 1], h) for t in ts])         # r[t-1] is the last return seen
    cov, mp = cover.mean(), pits.mean()
    rho = float(stats.spearmanr(widths, truth).statistic)
    print(f"\nCAL garch {name}: coverage90={cov:.3f} (SE {np.sqrt(.09 / n_or):.3f}) meanPIT={mp:.3f} "
          f"(SE {np.sqrt(1 / 12 / n_or):.3f}) spearman(width, true sd)={rho:.3f} {sec / n_or:.2f}s/origin")
    assert 0.85 <= cov <= 0.95, (name, cov)
    assert abs(mp - 0.5) < 3 * np.sqrt(1 / 12 / n_or), (name, mp)
    assert rho > 0.3, (name, rho)


# ----------------------------------------------------------------------------- registry
def test_registry_lists_deep_models():
    registry.available.cache_clear()
    assert {"lstm", "gru", "tft_lite"} <= set(registry.available())
    for n in NAMES:
        d = registry.describe(n)
        assert d["available"] is True and d["uses_features"] is False and d["min_obs"] == 400


def test_registry_marks_deep_unavailable_without_torch(monkeypatch):
    """With torch not importable, models.deep fails to import and the three models degrade to
    'unavailable' exactly as before; the other models stay available; everything is restored after."""
    registry.available.cache_clear()
    try:
        monkeypatch.delitem(sys.modules, "models.deep", raising=False)
        monkeypatch.setitem(sys.modules, "torch", None)
        registry.available.cache_clear()
        avail = registry.available()
        assert not ({"lstm", "gru", "tft_lite"} & set(avail))
        assert "random_walk" in avail and "quantile_reg" in avail
        for n in NAMES:
            with pytest.raises(NotImplementedError):
                registry.get_model(n)
            assert registry.describe(n)["available"] is False
    finally:
        monkeypatch.undo()
        registry.available.cache_clear()
    assert {"lstm", "gru", "tft_lite"} <= set(registry.available())
    assert registry.get_model("lstm").__class__.__name__ == "LSTM"


# ----------------------------------------------------------------------------- performance
def test_performance_2500_rows():
    """Budget: fit + first predict <= 3 s per origin (2,500 rows, h = 20), later predicts <= 0.5 s at
    n_samples = 1000. Real numbers are printed; the first-call assert uses 6 s (2x the budget) as
    margin for a loaded machine and the ~1 s cold torch warm-up."""
    from model_conformance import make_frame

    f = make_frame(2500)
    get_model("gru").fit(f.iloc[:600], 252).predict(5, 50, 0)           # warm up torch
    for name in NAMES:
        m = get_model(name)
        t0 = time.perf_counter()
        m.fit(f, 252)
        out = m.predict(20, 1000, 1)
        first = time.perf_counter() - t0
        t1 = time.perf_counter()
        m.predict(20, 1000, 2)
        later = time.perf_counter() - t1
        print(f"\nPERF {name}: first fit+predict {first:.2f}s, later predict {later:.3f}s, "
              f"epochs {out.notes['epochs_run']}")
        assert first < 6.0 and later < 0.5
        assert out.samples.shape == (1000, 20)
