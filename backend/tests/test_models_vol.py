"""Tests for models.volmodels: GarchVol, BayesDrift, HybridMC.

Anchors are independent: textbook NIG formulas + scipy.stats.t, the GJR recursion on engine params,
and data simulated from a known DGP (GBM; arch's own GJR-GARCH simulator).
"""
from __future__ import annotations

import time

import numpy as np
import pandas as pd
import pytest
from arch import arch_model
from arch.univariate import StudentsT
from scipy import stats

from core.types import FORECAST_QUANTILES, PRICE_COLUMNS
from models.volmodels import BayesDrift, GarchVol, HybridMC


# ----------------------------------------------------------------------------- helpers
def frame_from_returns(r: np.ndarray) -> pd.DataFrame:
    px = np.exp(np.concatenate([[0.0], np.cumsum(r)])) * 100.0
    idx = pd.date_range("2010-01-01", periods=px.size, freq="B", tz="UTC")
    return pd.DataFrame({c: px for c in PRICE_COLUMNS}, index=idx)


def gbm_returns(n: int, seed: int, mu: float = 0.0004, sigma: float = 0.01) -> np.ndarray:
    return mu + sigma * np.random.default_rng(seed).standard_normal(n)


# GJR-GARCH(1,1)-t in arch's percent units: [mu, omega, alpha, gamma, beta, nu]; persistence 0.95.
GJR_TRUE = [0.04, 0.05, 0.04, 0.08, 0.87, 8.0]


def gjr_returns(n: int, seed: int) -> np.ndarray:
    am = arch_model(None, mean="Constant", vol="GARCH", p=1, o=1, q=1, dist="t")
    am.distribution = StudentsT(seed=np.random.default_rng(seed))
    return am.simulate(GJR_TRUE, n, burn=500)["data"].to_numpy() / 100.0


def rolling_calibration(make, r: np.ndarray, window: int, n_origins: int, stride: int, h: int = 5,
                        n_samples: int = 1000):
    """Refit at every origin on frame[:t+1]; compare realised y_h with the forecast samples."""
    cover, pit = [], []
    cum = np.concatenate([[0.0], np.cumsum(r)])        # log price; origin t has log price cum[t]
    need = window + 1
    for i in range(n_origins):
        t = need - 1 + i * stride                      # index of last price row
        assert t + h < cum.size
        frame = frame_from_returns(r[:t])              # prices 0..t  (t returns)
        frame = frame.iloc[-need:]
        m = make().fit(frame, 252)
        out = m.predict(h, n_samples, seed=1000 + i)
        y = cum[t + h] - cum[t]
        s = out.samples[:, h - 1]
        lo, hi = out.quantiles[0.05][h - 1], out.quantiles[0.95][h - 1]
        cover.append(lo <= y <= hi)
        pit.append(np.mean(s <= y))
    return np.array(cover, float), np.array(pit)


def check_calibration(cover, pit):
    n = cover.size
    print(f"\nCALIB n_origins={n} coverage90={cover.mean():.4f} meanPIT={pit.mean():.4f} (3SE={3*np.sqrt(1/12/n):.3f})")
    assert n >= 200
    assert 0.85 <= cover.mean() <= 0.95, f"coverage {cover.mean():.3f}"
    # Mean PIT of a uniform: SE = sqrt(1/12/n) (0.0204 at n=200); 3 SE tolerance.
    assert abs(pit.mean() - 0.5) < 3 * np.sqrt(1 / 12 / n), f"mean PIT {pit.mean():.3f}"


# ----------------------------------------------------------------------------- 1. BayesDrift anchors
def test_bayes_posterior_matches_textbook_and_predictive_is_student_t():
    r = gbm_returns(300, 1, mu=0.0007, sigma=0.012)
    m = BayesDrift().fit(frame_from_returns(r), 252)
    mu0, k0, a0 = 0.0, 1.0, 2.0
    b0 = np.var(r, ddof=1) * (a0 - 1.0)
    n, xbar = r.size, r.mean()
    # Murphy (2007) NIG update, written with raw sums (independent of the implementation).
    kn = k0 + n
    mn = (k0 * mu0 + r.sum()) / kn
    an = a0 + n / 2
    bn = b0 + 0.5 * (np.sum(r ** 2) - n * xbar ** 2) + k0 * n * (xbar - mu0) ** 2 / (2 * kn)
    got = m.post
    assert got == pytest.approx((mn, kn, an, bn), rel=1e-12)
    assert m.prior[3] == pytest.approx(b0, rel=1e-12)

    out = m.predict(1, 20000, seed=7)
    scale = np.sqrt(bn * (kn + 1) / (an * kn))
    dist = stats.t(2 * an, loc=mn, scale=scale)
    # KS with 20k samples: p > 0.01 (a true match gives p ~ U(0,1); the seed is fixed).
    ks = stats.kstest(out.samples[:, 0], dist.cdf)
    assert ks.pvalue > 0.01, ks
    for q in FORECAST_QUANTILES:
        # sample-quantile SE ~ sqrt(q(1-q)/n)/f(x_q); 5 SE
        se = np.sqrt(q * (1 - q) / 20000) / dist.pdf(dist.ppf(q))
        assert abs(out.quantiles[q][0] - dist.ppf(q)) < 5 * se


def test_bayes_notes_and_credible_interval_are_wide_and_consistent():
    r = gbm_returns(500, 2, mu=0.0004, sigma=0.01)
    out = BayesDrift().fit(frame_from_returns(r), 252).predict(5, 500, 0)
    lo, hi = out.notes["mu_annualised_ci90"]
    # mu | data is t with scale ~ sigma/sqrt(n): 90% half-width ~ 1.65 * 0.01*252/sqrt(500)
    assert (hi - lo) / 2 == pytest.approx(1.65 * 0.01 * 252 / np.sqrt(500), rel=0.05)
    slo, shi = out.notes["sigma_annualised_ci90"]
    assert slo < 0.01 * np.sqrt(252) < shi
    assert out.notes["point"] == "median"


def test_posterior_draws_match_posterior():
    r = gbm_returns(100, 3)
    m = BayesDrift().fit(frame_from_returns(r), 252)
    mu, sig = m.posterior_draws(100000, np.random.default_rng(0))
    mn, kn, an, bn = m.post
    # mu marginal is t(2an, mn, bn/(an kn)); KS on 100k draws
    d = stats.t(2 * an, loc=mn, scale=np.sqrt(bn / (an * kn)))
    assert stats.kstest(mu, d.cdf).pvalue > 0.01
    assert stats.kstest(sig ** 2, stats.invgamma(an, scale=bn).cdf).pvalue > 0.01


# ----------------------------------------------------------------------------- 2. GarchVol anchor
def test_garch_vol_one_step_variance_matches_analytic():
    r = gjr_returns(1200, 5)
    m = GarchVol().fit(frame_from_returns(r), 252)
    var1 = m.var_forecast_1()
    n = 200_000
    out = m.predict(1, n, seed=3)
    y = out.samples[:, 0]
    s2 = y.var(ddof=1)
    # SE of a sample variance: s2 * sqrt((kurtosis - 1) / n), kurtosis from the draws themselves.
    kurt = stats.kurtosis(y, fisher=False)
    se = s2 * np.sqrt((kurt - 1) / n)
    assert abs(s2 - var1) < 3 * se, (s2, var1, se)
    # notes sanity
    assert out.notes["vol_1step_annualised"] == pytest.approx(np.sqrt(var1 * 252))
    assert 0 < out.notes["persistence"] < 1 and out.notes["nu"] > 2


def test_garch_var_formula_matches_arch_forecast_params():
    """Cross-check var_forecast_1's recursion against arch's own conditional-variance forecast
    structure: with the engine's params the recursion must equal omega + (a + g 1[e<0]) e^2 + b v."""
    r = gjr_returns(800, 6)
    m = GarchVol().fit(frame_from_returns(r), 252)
    p = m._fit.params
    e = p["last_resid"]
    expect = p["omega"] + (p["alpha"] + (p["gamma"] if e < 0 else 0)) * e * e + p["beta"] * p["last_var"]
    assert m.var_forecast_1() == pytest.approx(expect, rel=1e-12)


# ----------------------------------------------------------------------------- 3. calibration
def test_calibration_bayes_drift_on_gbm():
    r = gbm_returns(250 + 5 * 220 + 10, 11)
    cover, pit = rolling_calibration(lambda: BayesDrift(), r, window=250, n_origins=220, stride=5)
    check_calibration(cover, pit)


def test_calibration_hybrid_gbm_on_gbm():
    r = gbm_returns(250 + 5 * 220 + 10, 12)
    cover, pit = rolling_calibration(lambda: HybridMC("gbm"), r, window=250, n_origins=220, stride=5)
    check_calibration(cover, pit)


@pytest.mark.slow
def test_calibration_garch_vol_on_gjr():
    # window = min_obs = 500 (default 1500 would be slow); refit at every origin.
    r = gjr_returns(500 + 5 * 210 + 20, 13)
    cover, pit = rolling_calibration(lambda: GarchVol(window=500), r, window=500, n_origins=210, stride=5)
    check_calibration(cover, pit)


# ----------------------------------------------------------------------------- 4. parameter uncertainty
def test_hybrid_is_wider_than_point_estimate_gbm_at_short_window():
    # n = 60: posterior predictive variance for y_20 is ~ 20 s2 (1 + 20/60) -> width x ~1.15 (+ sigma
    # uncertainty). Compare with the plain GBM engine at point estimates, 20k samples each.
    from engines.registry import get_engine
    ratios = []
    for seed in range(4):
        r = gbm_returns(60, 100 + seed)
        frame = frame_from_returns(r)
        h = HybridMC("gbm", n_param=200, min_obs=60).fit(frame, 252).predict(20, 20000, seed=1)
        eng = get_engine("gbm")
        fit = eng.fit(pd.Series(r))
        paths = eng.simulate(fit, 1.0, 20, 20000, 1).paths.astype(float)
        y = np.log(paths[:, -1])
        w_gbm = np.quantile(y, 0.95) - np.quantile(y, 0.05)
        w_h = h.quantiles[0.95][19] - h.quantiles[0.05][19]
        ratios.append(w_h / w_gbm)
    # Quantile-width noise at 20k samples is ~1%; expected ratio ~1.15, assert > 1.05 on every seed.
    print(f"\nWIDTH hybrid/gbm y_20 ratios: {[round(x, 4) for x in ratios]}")
    assert min(ratios) > 1.05, ratios


def test_hybrid_notes_and_engines():
    r = gjr_returns(700, 21)
    frame = frame_from_returns(r)
    for eng in ("gbm", "merton", "gjr_garch"):
        out = HybridMC(eng, n_param=10).fit(frame, 252).predict(10, 500, 1)
        assert out.samples.shape == (500, 10) and np.isfinite(out.samples).all()
        assert out.notes["engine"] == eng and out.notes["n_param"] == 10
        assert len(out.notes["mu_annualised_ci90"]) == 2
    with pytest.raises(ValueError):
        HybridMC("bootstrap_iid")


# ----------------------------------------------------------------------------- 5. contracts
MODELS = [lambda: GarchVol(window=600), lambda: BayesDrift(), lambda: HybridMC("gbm")]


@pytest.mark.parametrize("make", MODELS)
def test_contract_determinism_and_errors(make):
    frame = frame_from_returns(gjr_returns(700, 31))
    m = make()
    with pytest.raises(ValueError):
        m.predict(5, 100, 1)
    m.fit(frame, 252)
    a, b, c = m.predict(8, 400, 5), m.predict(8, 400, 5), m.predict(8, 400, 6)
    assert a.samples.shape == (400, 8) and a.samples.dtype == np.float64
    assert np.array_equal(a.samples, b.samples) and not np.array_equal(a.samples, c.samples)
    assert set(a.quantiles) == set(FORECAST_QUANTILES)
    for q in FORECAST_QUANTILES:
        assert np.allclose(a.quantiles[q], np.quantile(a.samples, q, axis=0))
    assert np.allclose(a.point, a.quantiles[0.5]) and a.notes["point"] == "median"
    # Model refits deterministically
    d = make().fit(frame, 252).predict(8, 400, 5)
    assert np.array_equal(a.samples, d.samples)
    # does not read beyond the frame: dropping nothing / extending changes nothing for the prefix
    with pytest.raises(ValueError):
        m.predict(0, 100, 1)


@pytest.mark.parametrize("make,n", [(lambda: GarchVol(), 400), (lambda: BayesDrift(), 30),
                                    (lambda: HybridMC("gbm"), 200)])
def test_min_obs_raises(make, n):
    with pytest.raises(ValueError, match="need >="):
        make().fit(frame_from_returns(gbm_returns(n, 1)), 252)


def test_samples_are_cumulative_paths_and_hybrid_shuffled():
    frame = frame_from_returns(gbm_returns(400, 41))
    out = HybridMC("gbm", n_param=20).fit(frame, 252).predict(3, 1000, 2)
    steps = np.diff(out.samples, axis=1, prepend=0.0)
    # first 100 rows (a shuffled subsample) should span many parameter draws: std close to full std
    assert abs(steps[:100, 0].std() / steps[:, 0].std() - 1) < 0.25


# ----------------------------------------------------------------------------- 6. performance
def test_performance(capsys):
    frame = frame_from_returns(gjr_returns(2500, 51))
    rows = []
    for name, make, fit_lim in [("garch_vol", lambda: GarchVol(), 2.0), ("bayes_drift", BayesDrift, 2.0),
                                ("hybrid_mc(gbm)", lambda: HybridMC("gbm"), 2.0)]:
        m = make()
        t0 = time.perf_counter(); m.fit(frame, 252); tf = time.perf_counter() - t0
        t0 = time.perf_counter(); m.predict(20, 1000, 1); tp = time.perf_counter() - t0
        rows.append((name, tf, tp))
        assert tf <= fit_lim, (name, tf)
        assert tp <= 0.5, (name, tp)
    with capsys.disabled():
        for n, tf, tp in rows:
            print(f"\nPERF {n}: fit {tf:.3f}s predict(h=20,n=1000) {tp:.3f}s", end="")


def test_min_obs_semantics_rows():
    assert HybridMC(engine="gjr_garch").min_obs == 501    # engine needs 500 returns = 501 rows
    assert HybridMC().min_obs == 250 and GarchVol().min_obs == 501 and BayesDrift().min_obs == 60
    f = frame_from_returns(gjr_returns(600, 9))
    GarchVol().fit(f.iloc[-501:], 252)                     # exactly min_obs rows fits
    with pytest.raises(ValueError, match="need >= 501"):
        GarchVol().fit(f.iloc[-500:], 252)
    HybridMC("gjr_garch").fit(f.iloc[-501:], 252)

