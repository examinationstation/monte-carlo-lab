"""Baselines: calibration on a GBM DGP with known (mu, sigma), drift recovery, option handling."""
import time

import numpy as np
import pandas as pd
import pytest

from core.types import FORECAST_QUANTILES
from model_conformance import make_frame
from models.baselines import Drift, HistMean, RandomWalk
from models.evaluate import rolling_origin
from models.registry import get_model

MU, SIGMA = 0.0004, 0.012


def gbm_frame(n, mu=MU, sigma=SIGMA, seed=0, sigma_path=None):
    rng = np.random.default_rng(seed)
    s = sigma if sigma_path is None else sigma_path
    c = 100 * np.exp(np.cumsum(mu - 0.5 * np.square(s) + s * rng.standard_normal(n)))
    idx = pd.bdate_range("2005-01-03", periods=n, tz="UTC")
    return pd.DataFrame({"open": c, "high": c, "low": c, "close": c, "adj_close": c, "volume": 1.0}, index=idx)


def _cov_pit(recs, k):
    y = np.array([r.actual[k] for r in recs])
    lo = np.array([r.quantiles[0.05][k] for r in recs])
    hi = np.array([r.quantiles[0.95][k] for r in recs])
    pit = np.array([np.mean(r.samples[:, k] <= r.actual[k]) for r in recs])
    ok = np.isfinite(y)
    return np.mean((y[ok] >= lo[ok]) & (y[ok] <= hi[ok])), pit[ok].mean(), int(ok.sum())


@pytest.mark.parametrize("name,opts", [("random_walk", {}), ("drift", {}), ("random_walk", {"dist": "bootstrap"})])
def test_calibration_on_gbm(name, opts):
    h = 5
    f = gbm_frame(1700)
    # step = h: NON-overlapping targets so the binomial / uniform SEs below are exact.
    recs = rolling_origin(f, 252, name, h, holdout_days=1300, step=h, n_samples=1000, seed=7,
                          max_origins=400, model_options=opts, keep_samples=500)
    assert len(recs) >= 200
    for k in (0, h - 1):
        cov, pit, n = _cov_pit(recs, k)
        # coverage SE = sqrt(.9*.1/n) ~ 1.9% at n=260 (+ ~sigma-estimation noise): band [0.85, 0.95]
        assert 0.85 <= cov <= 0.95, (name, k, cov)
        # mean PIT of uniforms: SE = sqrt(1/12/n); allow 3 SE
        assert abs(pit - 0.5) <= 3 * np.sqrt(1 / 12 / n), (name, k, pit)
        print(f"{name}{opts} y_{k + 1}: n={n} coverage90={cov:.3f} meanPIT={pit:.3f}")


def test_random_walk_point_is_zero_and_dist_options():
    f = gbm_frame(600)
    rw = RandomWalk().fit(f, 252)
    out = rw.predict(10, 2000, 1)
    assert (out.point == 0).all() and out.notes["point"] == "median"
    # sigma: last 252 returns, ddof=1, computed independently
    r = np.diff(np.log(f["adj_close"].to_numpy()))[-252:]
    assert rw.sigma_ == pytest.approx(r.std(ddof=1))
    assert out.notes["window"] == 252 and out.notes["sigma_daily"] == pytest.approx(r.std(ddof=1))
    # sd of y_k = sigma sqrt(k); SE of a sd ~ sd/sqrt(2n) = 1.6% -> 5%
    assert np.allclose(out.samples.std(0), rw.sigma_ * np.sqrt(np.arange(1, 11)), rtol=0.05)
    # window option and fewer-than-window data
    short = RandomWalk(window=60).fit(f, 252)
    assert short.n_used_ == 60
    assert RandomWalk(window=252).fit(f.iloc[:100], 252).n_used_ == 99
    # bootstrap: samples are sums of demeaned window returns (mean ~ 0), sd close to sigma sqrt(k)
    b = RandomWalk(dist="bootstrap").fit(f, 252).predict(10, 5000, 2)
    assert np.allclose(b.samples.std(0), rw.sigma_ * np.sqrt(np.arange(1, 11)), rtol=0.06)
    assert (b.point == 0).all()
    with pytest.raises(ValueError):
        RandomWalk(dist="laplace")


def test_drift_recovers_mu_within_se():
    n = 20000
    f = gbm_frame(n, seed=3)
    d = Drift(window=10**6).fit(f, 252)
    # arithmetic log-return mean of the GBM is mu - sigma^2/2; SE = sigma / sqrt(n) = 8.5e-5 -> 3 SE
    target = MU - 0.5 * SIGMA**2
    assert abs(d.mu_log_ - target) <= 3 * SIGMA / np.sqrt(n)
    assert abs(d.sigma_ - SIGMA) <= 4 * SIGMA / np.sqrt(2 * n)
    out = d.predict(5, 1000, 0)
    assert np.allclose(out.point, d.mu_log_ * np.arange(1, 6)) and out.notes["mu_daily"] == pytest.approx(d.mu_log_)
    # mean of mean-return in the sample paths: SE sigma sqrt(k)/sqrt(1000) -> 5 SE
    k = np.arange(1, 6)
    assert np.all(np.abs(out.samples.mean(0) - d.mu_log_ * k) < 5 * SIGMA * np.sqrt(k) / np.sqrt(1000))


def test_drift_vs_histmean_window_difference():
    # volatility/mean change: first 700 rows calm with negative drift, last 300 volatile with positive drift
    rng = np.random.default_rng(0)
    r = np.r_[rng.normal(-0.001, 0.005, 700), rng.normal(0.002, 0.02, 300)]
    c = 100 * np.exp(np.cumsum(r))
    idx = pd.bdate_range("2015-01-05", periods=1000, tz="UTC")
    f = pd.DataFrame({"open": c, "high": c, "low": c, "close": c, "adj_close": c, "volume": 1.0}, index=idx)
    rets = np.diff(np.log(c))
    d, hm = Drift().fit(f, 252), HistMean().fit(f, 252)
    assert d.mu_log_ == pytest.approx(rets[-252:].mean()) and d.sigma_ == pytest.approx(rets[-252:].std(ddof=1))
    assert hm.mu_log_ == pytest.approx(rets.mean()) and hm.sigma_ == pytest.approx(rets.std(ddof=1))
    assert d.sigma_ > 3 * 0.005 and hm.sigma_ < d.sigma_ and hm.mu_log_ < d.mu_log_
    assert hm.name == "hist_mean" and hm.predict(3, 50, 0).model == "hist_mean"


def test_baseline_properties_and_errors():
    f = make_frame(500)
    for name in ("random_walk", "drift", "hist_mean"):
        m = get_model(name)
        assert m.uses_features is False and m.min_obs == 30
        with pytest.raises(ValueError, match="before fit"):
            m.predict(5, 10, 0)
        with pytest.raises(ValueError, match="need >= 30"):
            m.fit(f.iloc[:29], 252)
        m.fit(f.iloc[:30], 252)                         # exactly min_obs works
        o = m.predict(1, 2, 0)
        assert o.samples.shape == (2, 1) and set(o.quantiles) == set(FORECAST_QUANTILES)
    flat = f.copy()
    flat[["open", "high", "low", "close", "adj_close"]] = 100.0
    o = RandomWalk().fit(flat, 252).predict(3, 20, 0)
    assert (o.samples == 0).all() and o.warnings
    bad = f.copy()
    bad.iloc[10, bad.columns.get_loc("adj_close")] = -1.0
    with pytest.raises(ValueError, match="> 0"):
        Drift().fit(bad, 252)


def test_baseline_fit_is_linear_and_fast():
    f = make_frame(1500)
    t0 = time.perf_counter()
    for _ in range(200):
        Drift().fit(f, 252)
    per = (time.perf_counter() - t0) / 200
    print(f"Drift.fit on 1500 rows: {per * 1e3:.3f} ms")
    assert per < 0.01
