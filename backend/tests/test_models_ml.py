"""Tests for models.ml: QuantileReg, LightGBMQuantile, RandomForestQuantile.

Independent anchors: simulated DGPs with closed-form truth (GARCH(1,1) variance recursion; an AR(1)
return process whose conditional quantiles are exact), statsmodels/sklearn as separate solvers, and
the leak test (a deliberately un-purged make_supervised must look BETTER on a null DGP).
"""
from __future__ import annotations

import time

import numpy as np
import pandas as pd
import pytest
from scipy import stats

import models.ml as ml
from core.types import FORECAST_QUANTILES
from metrics.forecast import crps_samples, score_records
from models import features as features_mod
from models.evaluate import rolling_origin
from models.features import build_features, make_supervised
from models.ml import (
    LightGBMQuantile, QuantileReg, RandomForestQuantile, inverse_transform_samples,
    interpolate_in_sqrt_k,
)
from models.registry import get_model

NAMES = ("quantile_reg", "lightgbm", "random_forest")
# Small settings so the many-origin tests stay fast (the defaults are exercised by conformance/perf).
FAST = {
    "quantile_reg": dict(horizon_knots=(1, 5)),
    "lightgbm": dict(levels=ml.LEVELS_7, n_estimators=50, learning_rate=0.1, horizon_knots=(1, 5)),   # + default num_leaves 7 / min_child 150
    "random_forest": dict(n_estimators=60, horizon_knots=(1, 5)),
}


# ----------------------------------------------------------------------------- helpers
def ohlcv_from_returns(r: np.ndarray, seed: int = 0) -> pd.DataFrame:
    """OHLCV frame with len(r)+1 rows: close = 100 exp(cumsum r); intraday range tied to |r|."""
    rng = np.random.default_rng(seed)
    close = 100.0 * np.exp(np.concatenate([[0.0], np.cumsum(r)]))
    n = close.size
    rr = np.concatenate([[0.0], r])
    opn = np.concatenate([[100.0], close[:-1]])
    amp = np.abs(rr) + 0.003 * np.abs(rng.standard_normal(n))
    high = np.maximum(opn, close) * np.exp(amp * rng.uniform(0.2, 1.0, n))
    low = np.minimum(opn, close) * np.exp(-amp * rng.uniform(0.2, 1.0, n))
    vol = np.exp(rng.normal(15.0, 0.4, n)) * (1 + 20 * np.abs(rr))
    idx = pd.bdate_range("2010-01-04", periods=n, tz="UTC")
    return pd.DataFrame({"open": opn, "high": high, "low": low, "close": close, "adj_close": close,
                         "volume": vol}, index=idx)


SBAR, ALPHA, BETA = 0.01, 0.10, 0.85


def garch_returns(n: int, seed: int):
    """Normal GARCH(1,1), long-run sd 1%. Returns (r, sigma2_next): sigma2_next[t] is the TRUE
    variance of r[t+1] given r[:t+1] (closed form recursion, the DGP's own state)."""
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
    """sd of y_h = sum of the next h returns given the state: Var = sum_j E[s2_{t+j}],
    E[s2_{t+j}] = Sbar^2 + (alpha+beta)^(j-1) (s2_{t+1} - Sbar^2)."""
    j = np.arange(h)
    return float(np.sqrt(np.sum(SBAR ** 2 + (ALPHA + BETA) ** j * (s2_next - SBAR ** 2))))


def pit_value(samples: np.ndarray, y: float) -> float:
    return float(np.mean(samples < y) + 0.5 * np.mean(samples == y))


# ----------------------------------------------------------------------------- 5. basics
@pytest.mark.parametrize("name", NAMES)
def test_predict_before_fit_and_short_frame(name):
    with pytest.raises(ValueError, match="before fit"):
        get_model(name).predict(5, 100, 0)
    f = ohlcv_from_returns(np.random.default_rng(0).normal(0, 0.01, 400))
    with pytest.raises(ValueError, match="need >= 300"):
        get_model(name).fit(f.iloc[:299], 252)


@pytest.mark.parametrize("name", NAMES)
def test_deterministic_and_cached_per_horizon(name):
    f = ohlcv_from_returns(np.random.default_rng(1).normal(0, 0.01, 700))
    a = get_model(name, **FAST[name]).fit(f, 252)
    b = get_model(name, **FAST[name]).fit(f, 252)
    oa, ob = a.predict(5, 300, 9), b.predict(5, 300, 9)
    assert np.array_equal(oa.samples, ob.samples)                    # fits are deterministic
    assert not np.array_equal(oa.samples, a.predict(5, 300, 10).samples)   # seed only changes sampling
    assert set(a._cache) == {5}                                       # cached, one entry per horizon
    a.predict(10, 100, 1)
    assert set(a._cache) == {5, 10}
    assert oa.notes["point"] == "median" and oa.samples.shape == (300, 5)
    assert a.uses_features and a.min_obs == 300


def test_awkward_inputs():
    # constant-volume frame, tiny horizon, and a horizon that leaves too few training rows
    r = np.random.default_rng(2).normal(0, 0.01, 450)
    f = ohlcv_from_returns(r)
    f["volume"] = 1000.0
    for name in NAMES:
        m = get_model(name, **FAST[name]).fit(f, 252)
        out = m.predict(1, 50, 0)
        assert out.samples.shape == (50, 1) and np.isfinite(out.samples).all()
        with pytest.raises(ValueError, match="training rows"):
            m.predict(300, 50, 0)


# ----------------------------------------------------------------------------- sampling machinery
def test_inverse_transform_matches_normal_and_is_comonotone():
    levels = np.array(ml.LEVELS_13)
    h = 4
    sig = np.array([1.0, 1.5, 2.0, 3.0])
    Q = stats.norm.ppf(levels)[None, :] * sig[:, None]
    u = np.random.default_rng(0).random(200000)
    s = inverse_transform_samples(levels, Q, u)
    # inside the grid the samples are exact linear interpolation of the normal quantile function:
    # sample quantiles at the levels must equal the grid (within MC noise, 4 SE in probability space)
    for j, p in enumerate(levels):
        F = (s <= Q[:, [j]].T).mean(axis=0)
        assert np.all(np.abs(F - p) < 4 * np.sqrt(p * (1 - p) / u.size))
    # comonotone: rank-1 dependence across horizons
    assert all(np.all(np.diff(s[np.argsort(u)][:, k]) >= -1e-12) for k in range(h))
    # tails are bounded by the documented cap
    width = Q[:, -1] - Q[:, 0]
    assert np.all(s.min(axis=0) >= Q[:, 0] - ml.TAIL_CAP * width - 1e-12)
    assert np.all(s.max(axis=0) <= Q[:, -1] + ml.TAIL_CAP * width + 1e-12)
    # crossing fixed by sorting
    bad = Q.copy()
    bad[:, 3], bad[:, 4] = Q[:, 4].copy(), Q[:, 3].copy()
    assert np.allclose(inverse_transform_samples(levels, bad, u[:1000]), s[:1000])


def test_sqrt_k_interpolation_is_exact_for_sqrt_and_linear_scaling():
    ks = [1, 5, 20]
    base = np.array([[-1.0, 0.0, 1.0]])
    for scale in (lambda k: np.sqrt(k), lambda k: k):
        Qk = np.vstack([scale(k) * base for k in ks])
        out = interpolate_in_sqrt_k(ks, Qk, 20)
        want = np.vstack([scale(k) * base for k in range(1, 21)])
        assert np.allclose(out, want)


# ----------------------------------------------------------------------------- 4. linear-quantile DGP
def test_quantile_reg_recovers_true_conditional_quantiles():
    """AR(1) returns r_{t+1} = phi r_t + sig eps, eps ~ N(0,1) iid: the h=1 conditional quantile
    given the features (ret_1d = r_t is a feature) is phi r_t + sig z_tau EXACTLY. Linear QR on
    n ~ 2300 rows must match within its asymptotic SE
        SE(q_hat(x)) = sqrt(tau(1-tau)) / f(q) * sqrt(x~' (X~'X~)^-1 x~)     (Koenker 2005, 4.2),
    f(q) = phi(z_tau) / sig the conditional density at the quantile, x~ = (1, standardised features).
    We allow 4 SE (65 comparisons, none should exceed). An independent statsmodels-free check against
    sklearn's HiGHS LP solution is in the next test."""
    phi, sig, n = 0.3, 0.01, 2700
    rng = np.random.default_rng(5)
    r = np.empty(n)
    prev = 0.0
    for t in range(n):
        prev = phi * prev + sig * rng.standard_normal()
        r[t] = prev
    f = ohlcv_from_returns(r, seed=5)
    levels = np.array(ml.LEVELS_13)
    n_ok = 0
    for end in (len(f) - 1, len(f) - 40, len(f) - 90, len(f) - 150, len(f) - 211):
        fr = f.iloc[: end + 1]
        m = QuantileReg(horizon_knots=(1,)).fit(fr, 252)
        lv, Q = m.quantile_grid(1)
        assert np.allclose(lv, levels)
        X, _ = make_supervised(fr, 252, 1)                       # independent rebuild of the design
        cols = [c for c in X.columns if c != "dow_4"]
        A = X[cols].to_numpy()
        sdv = A.std(axis=0)
        A = A[:, sdv > 1e-12]
        mu, sd = A.mean(axis=0), A.std(axis=0)
        As = np.clip((A - mu) / sd, -5, 5)
        D = np.column_stack([np.ones(len(As)), As])
        x0 = build_features(fr, 252).iloc[-1][cols].to_numpy()[sdv > 1e-12]
        d0 = np.concatenate([[1.0], np.clip((x0 - mu) / sd, -5, 5)])
        lev = float(d0 @ np.linalg.solve(D.T @ D, d0))           # x~'(X~'X~)^-1 x~
        r_t = float(np.log(fr["adj_close"].iloc[-1] / fr["adj_close"].iloc[-2]))
        truth = phi * r_t + sig * stats.norm.ppf(levels)
        se = np.sqrt(levels * (1 - levels)) * sig / stats.norm.pdf(stats.norm.ppf(levels)) * np.sqrt(lev)
        err = np.abs(Q[0] - truth)
        assert np.all(err < 4 * se), (end, (err / se).round(2))
        n_ok += len(levels)
    assert n_ok == 65


def test_quantile_reg_matches_highs_lp_solution():
    """Independent solver: sklearn QuantileRegressor (HiGHS LP, exact) on the same standardised
    design; the IRLS fit (p_tol 1e-4) must agree to 0.02 in z units (z has sd ~1; the sampling SE of
    a quantile estimate is >= 0.03, so the solver tolerance is well below the statistical noise)."""
    from sklearn.linear_model import QuantileRegressor
    r, _ = garch_returns(1500, 3)
    fr = ohlcv_from_returns(r)
    m = QuantileReg(horizon_knots=(5,), levels=(0.05, 0.5, 0.95)).fit(fr, 252)
    _, Q = m.quantile_grid(5)
    X, Y = make_supervised(fr, 252, 5)
    cols = [c for c in X.columns if c != "dow_4"]
    A = X[cols].to_numpy()
    mu, sd = A.mean(0), A.std(0)
    As = np.clip((A - mu) / sd, -5, 5)
    x0 = np.clip((build_features(fr, 252).iloc[-1][cols].to_numpy() - mu) / sd, -5, 5)
    z = 100.0 * Y["y_5"].to_numpy() / np.sqrt(5)
    for j, tau in enumerate((0.05, 0.5, 0.95)):
        s = QuantileRegressor(quantile=tau, alpha=0.0, solver="highs").fit(As, z)
        q_ref = (s.intercept_ + x0 @ s.coef_) / 100.0 * np.sqrt(5)
        assert abs(Q[4, j] - q_ref) < 0.02 / 100.0 * np.sqrt(5), (tau, Q[4, j], q_ref)


# ----------------------------------------------------------------------------- 1. heteroskedastic DGP
@pytest.mark.slow
def test_calibration_and_vol_use_on_garch_dgp():
    """GARCH(1,1) normal returns: sigma_t is a function of the observable return history, so the
    realised-vol features carry it. h = 5, 200 origins spaced 5 rows apart (non-overlapping targets,
    so the binomial/PIT SEs apply), each model refit on the trailing 1000 rows (with 500 rows the 17-feature linear quantile\n    regression under-covers badly, coverage90 ~ 0.7: estimation noise in the tails, a real finding).
    Checks per model: coverage90 in [0.85, 0.95] (SE 2.1% at n = 200); mean PIT = 0.5 +- 3 SE
    (SE = sqrt(1/12/n) = 0.0204); Spearman(width of the 5-95 interval, true sd of y_5) > 0.3."""
    h, n_or, window, stride = 5, 200, 1000, 5
    r, s2n = garch_returns(window + n_or * stride + h + 5, 11)
    f = ohlcv_from_returns(r)
    cum = np.log(f["adj_close"].to_numpy())
    rows = {}
    for name in NAMES:
        cover, pits, widths, truth = [], [], [], []
        for i in range(n_or):
            t = window + i * stride                                  # origin row (last visible row)
            fr = f.iloc[t - window + 1: t + 1]
            m = get_model(name, **FAST[name]).fit(fr, 252)
            out = m.predict(h, 600, 100 + i)
            y = cum[t + h] - cum[t]
            lo, hi = out.quantiles[0.05][-1], out.quantiles[0.95][-1]
            cover.append(lo <= y <= hi)
            pits.append(pit_value(out.samples[:, -1], y))
            widths.append(hi - lo)
            truth.append(true_sd_yh(s2n[t - 1], h))                  # r[t-1] is the last return seen
        cov, mp = float(np.mean(cover)), float(np.mean(pits))
        rho = stats.spearmanr(widths, truth).statistic
        rows[name] = (cov, mp, rho)
        print(f"\nGARCH {name}: coverage90={cov:.3f} meanPIT={mp:.3f} spearman(width, true sd)={rho:.3f}")
        assert 0.85 <= cov <= 0.95, (name, cov)
        assert abs(mp - 0.5) < 3 * np.sqrt(1 / 12 / n_or), (name, mp)
        assert rho > 0.3, (name, rho)


@pytest.mark.slow
def test_lightgbm_self_calibration_widens_toward_nominal_coverage():
    """Before/after of the holdout CQR recalibration on the GARCH DGP (h = 5, 200 origins, 1000-row
    window, seed 12 where the uncalibrated model under-covers). Calibrated coverage90 must lie in
    [0.85, 0.95] and be closer to 0.90 than the uncalibrated one."""
    h, n_or, window, stride = 5, 200, 1000, 5
    r, _ = garch_returns(window + n_or * stride + h + 5, 12)
    f = ohlcv_from_returns(r)
    cum = np.log(f["adj_close"].to_numpy())
    cov = {}
    for flag in (False, True):
        hit = []
        for i in range(n_or):
            t = window + i * stride
            m = get_model("lightgbm", **FAST["lightgbm"], self_calibrate=flag).fit(f.iloc[t - window + 1: t + 1], 252)
            out = m.predict(h, 300, 100 + i)
            y = cum[t + h] - cum[t]
            hit.append(out.quantiles[0.05][-1] <= y <= out.quantiles[0.95][-1])
        cov[flag] = float(np.mean(hit))
    print(f"\nSELFCAL lightgbm coverage90 before={cov[False]:.3f} after={cov[True]:.3f}")
    assert 0.85 <= cov[True] <= 0.95
    assert abs(cov[True] - 0.90) < abs(cov[False] - 0.90)

# ----------------------------------------------------------------------------- 2. null DGP vs random walk
def _null_frame(n: int = 1100, seed: int = 21):
    return ohlcv_from_returns(np.random.default_rng(seed).normal(0.0, 0.01, n), seed=seed)


@pytest.mark.slow
def test_ml_models_do_not_beat_random_walk_on_iid_gbm():
    """iid Gaussian returns (zero drift, constant vol): there is nothing to learn, so no ML model may
    beat the random-walk baseline in CRPS (h = 5, 100 origins). Pass if the DM p-value vs the random
    walk is > 0.01 or the ML CRPS is not lower (SE is what the DM statistic uses). Overfitting
    or leakage would show up as a significantly lower CRPS."""
    f = _null_frame()
    kw = dict(frame=f, ppy=252, horizon=5, holdout_days=500, step=5, n_samples=300, seed=3,
              max_origins=100)
    base = rolling_origin(model_name="random_walk", **kw)
    for name in NAMES:
        recs = rolling_origin(model_name=name, model_options=FAST[name], **kw)
        sc = score_records(recs, baseline_records=base)
        rw = score_records(base)
        print(f"\nNULL {name}: CRPS={sc['crps']:.5f} RW={rw['crps']:.5f} DM p={sc['dm_pvalue']}")
        assert sc["dm_pvalue"] is not None
        assert not (sc["crps"] < rw["crps"] and sc["dm_pvalue"] < 0.01), (name, sc["crps"], rw["crps"])


# ----------------------------------------------------------------------------- 3. lookahead / leakage
@pytest.mark.slow
def test_leak_detection_unpurged_training_is_better(monkeypatch):
    """Spec 9.2: leakage must be detectable. On the null DGP, replace make_supervised by a version
    WITHOUT the purge (it also reads the future rows beyond the origin, so training rows t in
    (origin-h, origin] -- including the query row itself -- carry their true post-origin targets).
    The leaky model's CRPS must be clearly BETTER than the purged one's, which shows both that the
    purge matters and that this test would catch a leak."""
    f = _null_frame(1000, 33)
    real = features_mod.make_supervised
    h = 10

    def leaky(frame, ppy, horizon):
        end = f.index.get_loc(frame.index[-1])
        X, Y = real(f.iloc[: end + int(horizon) + 1], ppy, horizon)   # future rows included
        keep = X.index <= frame.index[-1]                              # no purge of t + h > origin
        return X[keep], Y[keep]

    kw = dict(frame=f, ppy=252, horizon=h, holdout_days=300, step=6, n_samples=300, seed=5, max_origins=50)
    opts = {"quantile_reg": dict(horizon_knots=(1, h)),
            "lightgbm": dict(levels=ml.LEVELS_7, n_estimators=60, learning_rate=0.1, min_child_samples=3,
                             horizon_knots=(1, h)),
            "random_forest": dict(n_estimators=60, min_samples_leaf=3, horizon_knots=(1, h))}
    better = {}
    for name in NAMES:
        good = score_records(rolling_origin(model_name=name, model_options=opts[name], **kw))["crps"]
        monkeypatch.setattr(ml, "make_supervised", leaky)
        bad = score_records(rolling_origin(model_name=name, model_options=opts[name], **kw))["crps"]
        monkeypatch.setattr(ml, "make_supervised", real)
        better[name] = bad / good
        print(f"\nLEAK {name}: purged CRPS={good:.5f} leaky CRPS={bad:.5f} ratio={bad / good:.3f}")
    # the flexible learners memorise the leaked rows; the linear model only needs to move a little
    assert better["random_forest"] < 0.97 and better["lightgbm"] < 0.97
    assert all(v < 1.0 for v in better.values())


@pytest.mark.slow
def test_feature_peek_one_bar_improves_crps_on_vol_dgp(monkeypatch):
    """Spec 9.2, literal: shift the features one bar FORWARD so the row at the origin t carries the
    features of row t+1 (ret_1d = r_{t+1}, rv_5 including r_{t+1}, ...). On a vol-clustering DGP the
    peeking model's CRPS must be clearly better (ratio < 0.95), proving this harness can detect a
    one-bar lookahead. quantile_reg, h = 5, GARCH(1,1) returns, 60 origins; training rows use the
    same shifted features (all inside the frame), only the query peeks past the origin."""
    r, _ = garch_returns(1400, 41)
    full = ohlcv_from_returns(r, seed=41)
    real_ms = features_mod.make_supervised
    shifted = build_features(full, 252).shift(-1)           # row t now holds row t+1's features

    def peek_ms(frame, ppy, horizon):
        X, Y = real_ms(frame, ppy, horizon)
        Xs = shifted.loc[X.index]
        ok = Xs.notna().all(axis=1)
        return Xs[ok], Y[ok]

    def peek_lf(frame, ppy):
        return shifted.loc[frame.index[-1]]

    kw = dict(frame=full, ppy=252, horizon=5, holdout_days=400, step=5, n_samples=300, seed=2,
              max_origins=60, model_options=FAST["quantile_reg"])
    honest = score_records(rolling_origin(model_name="quantile_reg", **kw))["crps"]
    monkeypatch.setattr(ml, "make_supervised", peek_ms)
    monkeypatch.setattr(ml, "latest_features", peek_lf)
    peek = score_records(rolling_origin(model_name="quantile_reg", **kw))["crps"]
    print(f"\nPEEK quantile_reg: honest CRPS={honest:.5f} peeking CRPS={peek:.5f} ratio={peek / honest:.3f}")
    assert peek / honest < 0.95


# ----------------------------------------------------------------------------- purge
def test_purge_rule_in_real_training_set():
    """The real (purged) training set for horizon h never contains a row whose target needs data
    beyond the origin: the last training row is origin - h."""
    f = _null_frame(500, 4)
    h = 7
    X, Y = ml.make_supervised(f, 252, h)
    assert X.index[-1] == f.index[-1 - h]
    m = QuantileReg(horizon_knots=(1, h)).fit(f, 252)
    m.predict(h, 50, 0)
    assert m._cache[h]["n_train"] == len(X)


# ----------------------------------------------------------------------------- performance
def test_performance_h20_on_2500_rows():
    from model_conformance import make_frame
    f = make_frame(2500)
    for name in NAMES:
        m = get_model(name)
        t0 = time.perf_counter()
        m.fit(f, 252)
        out = m.predict(20, 1000, 1)
        sec = time.perf_counter() - t0
        print(f"\nPERF {name}: fit+predict h=20 on 2500 rows = {sec:.2f}s")
        assert sec < 6.0                       # target 3 s; margin for a loaded CI machine
        assert out.samples.shape == (1000, 20)


# ----------------------------------------------------------------------------- real data
@pytest.mark.network
@pytest.mark.slow
def test_real_spy_rolling_origin_report():
    from datetime import date
    from data import load_prices
    pd_ = load_prices("SPY", date(2015, 1, 1), date(2025, 12, 31), source="auto")
    if getattr(pd_, "is_sample", False):
        pytest.skip("only SAMPLE data available")
    f = pd_.frame
    kw = dict(frame=f, ppy=252, horizon=20, holdout_days=1500, step=20, n_samples=500, seed=0, max_origins=30)
    base = rolling_origin(model_name="random_walk", **kw)
    rw = score_records(base)
    print(f"\nSPY random_walk CRPS={rw['crps']:.5f} cov90={rw['coverage90']:.3f}")
    for name in NAMES:
        sc = score_records(rolling_origin(model_name=name, **kw), baseline_records=base)
        print(f"SPY {name}: CRPS={sc['crps']:.5f} cov90={sc['coverage90']:.3f} "
              f"DM stat={sc['dm_stat']} p={sc['dm_pvalue']} beats_rw={sc['beats_random_walk']}")
