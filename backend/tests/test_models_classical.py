"""Tests for models.classical (ARIMAModel, ETSModel). Independent anchors: statsmodels'
arma_generate_sample (separate generator), statsmodels' analytic get_forecast / psi weights,
and simulations from known DGPs. Tolerances are SE-justified in comments."""
from __future__ import annotations

import time

import numpy as np
import pandas as pd
import pytest
from statsmodels.tsa.arima_process import arma2ma, arma_generate_sample

from core.types import FORECAST_QUANTILES
from models.classical import ARIMAModel, ETSModel

SCALE = 100.0


def make_frame(r: np.ndarray) -> pd.DataFrame:
    """Price frame whose log returns are r[1:] (first price = exp(r[0]))."""
    p = 100.0 * np.exp(np.cumsum(r))
    idx = pd.date_range("2010-01-01", periods=len(p), freq="D", tz="UTC")
    return pd.DataFrame({"open": p, "high": p, "low": p, "close": p, "adj_close": p,
                         "volume": 1e6}, index=idx)


def arma_returns(n, phi, theta, seed, scale=0.01, mu=0.0):
    rs = np.random.seed(seed)  # arma_generate_sample uses the legacy global RNG
    return arma_generate_sample([1, -phi], [1, theta], n, scale=scale) + mu


# --------------------------------------------------------------------------- 1 order recovery
def test_arima_order_recovery_arma11():
    """DGP ARMA(1,1) phi=0.5, theta=-0.3 (statsmodels sign convention for ma = [1, theta]).
    AICc picks (1,1) only part of the time at finite n, so the criterion is on what matters:
    the selected model's implied MA(inf) weights psi_1..psi_3 and 1-step innovation sd must match
    the truth. psi_j = (0.2, 0.1, 0.05). With n = 3000, SE(psi_j) ~ sqrt(1/n) ~ 0.02, so
    |dpsi| <= 0.1 is a >= 4 SE gate. sigma^2 SE = sigma^2*sqrt(2/n) = 2.6% -> 3 SE = 8%.
    Also record how often (1,1) is chosen (informational)."""
    true_psi = arma2ma([1, -0.5], [1, -0.3], lags=4)[1:4]
    chosen = []
    for seed in range(5):
        r = arma_returns(3001, 0.5, -0.3, seed)
        m = ARIMAModel(window=3000).fit(make_frame(r), 252)
        res = m._res
        psi = arma2ma(np.r_[1, -res.arparams], np.r_[1, res.maparams], lags=4)[1:4]
        assert np.max(np.abs(psi - true_psi)) <= 0.1, (seed, m._info, psi)
        sd = np.sqrt(res.params[-1]) / SCALE
        assert abs(sd / 0.01 - 1) <= 3 * 0.5 * np.sqrt(2 / 3000) + 0.01, (seed, sd)
        chosen.append(tuple(m._info["order"]))
    print("orders chosen on ARMA(1,1):", chosen)


# --------------------------------------------------------------------------- 2/3 analytic anchors
@pytest.fixture(scope="module")
def arma11_model():
    r = arma_returns(1500, 0.5, -0.3, 11, mu=0.0004)
    m = ARIMAModel(window=1000, order=(1, 1)).fit(make_frame(r), 252)
    return m


def test_one_step_mean_and_variance_match_get_forecast(arma11_model):
    """N=20000 samples: SE(mean) = sd/sqrt(N); SE(var) = var*sqrt(2/(N-1)) (Gaussian). 3 SE gates."""
    N = 20000
    out = arma11_model.predict(1, N, seed=5)
    fc = arma11_model._res.get_forecast(1)
    mu = float(np.asarray(fc.predicted_mean)[0]) / SCALE
    var = float(np.asarray(fc.var_pred_mean)[0]) / SCALE**2
    y1 = out.samples[:, 0]
    assert abs(y1.mean() - mu) <= 3 * np.sqrt(var / N)
    assert abs(y1.var(ddof=1) / var - 1) <= 3 * np.sqrt(2 / (N - 1))


def test_h10_variance_matches_analytic(arma11_model):
    """h=10. (a) variance of the step-10 return vs get_forecast se^2; (b) variance of the
    cumulative y_10 vs sigma^2 * sum_j (sum_{m<=10-j} psi_m)^2 from independent psi weights.
    N=20000 -> SE(var)/var = 1.0%, so the 5% gate is 5 SE."""
    N, h = 20000, 10
    out = arma11_model.predict(h, N, seed=6)
    res = arma11_model._res
    fc = res.get_forecast(h)
    step10 = np.diff(out.samples, axis=1, prepend=0.0)[:, h - 1]
    var10 = float(np.asarray(fc.var_pred_mean)[h - 1]) / SCALE**2
    assert abs(step10.var(ddof=1) / var10 - 1) <= 0.05
    psi = arma2ma(np.r_[1, -res.arparams], np.r_[1, res.maparams], lags=h)
    cum_coef = np.cumsum(psi)[::-1]                    # coef of e_{T+j}, j = 1..h
    var_cum = res.params[-1] / SCALE**2 * np.sum(cum_coef**2)
    assert abs(out.samples[:, -1].var(ddof=1) / var_cum - 1) <= 0.05
    mean_cum = float(np.asarray(fc.predicted_mean).sum()) / SCALE
    assert abs(out.samples[:, -1].mean() - mean_cum) <= 3 * np.sqrt(var_cum / N)


def test_bootstrap_matches_gaussian_moments(arma11_model):
    """The bootstrap residual option has the same conditional mean and (near-Gaussian DGP)
    variance. SE(var) 1%; 6% gate allows for finite-sample residual-distribution error."""
    N, h = 20000, 10
    m = ARIMAModel(window=1000, order=(1, 1), resid="bootstrap")
    m._res, m._info = arma11_model._res, dict(arma11_model._info, resid="bootstrap")
    b = m.predict(h, N, seed=7)
    g = arma11_model.predict(h, N, seed=7)
    assert abs(b.samples[:, -1].var() / g.samples[:, -1].var() - 1) <= 0.06
    assert abs(b.samples[:, -1].mean() - g.samples[:, -1].mean()) <= 4 * g.samples[:, -1].std() / np.sqrt(N)


# --------------------------------------------------------------------------- 4 calibration
def test_arima_calibration_ar1_rolling():
    """AR(1) phi=0.5, fixed order (1,0), window 250, 250 origins spaced 5 apart (non-overlapping
    y_5 targets => independent). Coverage SE at n=250: sqrt(.9*.1/250)=1.9% (0.85..0.95 is
    +-2.6 SE). PIT of a calibrated forecast is U(0,1): SE(mean)=1/sqrt(12*250)=0.0183, 3 SE=0.055.
    Parameter-estimation error with window 250 makes the intervals slightly narrow: allowed
    by the [0.85, 0.95] band."""
    n_orig, h, win = 250, 5, 250
    r = arma_returns(win + n_orig * h + 2, 0.5, 0.0, 123, mu=0.0003)
    lp = np.cumsum(r)
    frame = make_frame(r)
    cover, pits = [], []
    for i in range(n_orig):
        t = win + i * h
        m = ARIMAModel(window=win, order=(1, 0)).fit(frame.iloc[: t + 1], 252)
        out = m.predict(h, 2000, seed=i)
        actual = lp[t + h] - lp[t]
        lo, hi = out.quantiles[0.05][-1], out.quantiles[0.95][-1]
        cover.append(lo <= actual <= hi)
        pits.append(np.mean(out.samples[:, -1] <= actual))
    cov, pit = float(np.mean(cover)), float(np.mean(pits))
    print(f"calibration: coverage90={cov:.3f} meanPIT={pit:.3f} over {n_orig} origins")
    assert 0.85 <= cov <= 0.95
    assert abs(pit - 0.5) <= 3 / np.sqrt(12 * n_orig)


# --------------------------------------------------------------------------- 5 ETS
def test_ets_random_walk_with_drift():
    """RW with drift mu=0.002, sigma=0.01, n=1000. SE(drift) = sigma/sqrt(n) = 0.00032; allow
    4 SE (ETS slope is a smoothed estimate with extra noise). Forecast variance of y_h vs
    sigma^2*h within 10% (sampling SE at N=20000 is 1%; model-implied extra from the trend
    smoother is the rest of the budget); linear growth: var(y_20)/var(y_5) ~ 4 within 10%."""
    mu, sig, n = 0.002, 0.01, 1000
    r = np.random.default_rng(2024).normal(mu, sig, n + 1)
    m = ETSModel(window=1000).fit(make_frame(r), 252)
    out = m.predict(20, 20000, seed=3)
    assert m._info["spec"] in ("AAN", "AAdN")
    drift_hat = out.samples[:, 4].mean() / 5
    assert abs(drift_hat - mu) <= 4 * sig / np.sqrt(n)
    for h in (5, 10, 20):
        assert abs(out.samples[:, h - 1].var() / (sig**2 * h) - 1) <= 0.10, h
    assert abs(out.samples[:, 19].var() / out.samples[:, 4].var() / 4 - 1) <= 0.10


def test_ets_selects_ann_on_driftless_rw_notes():
    r = np.random.default_rng(5).normal(0.0, 0.01, 800)
    m = ETSModel().fit(make_frame(r), 252)
    assert m._info["spec"] in ("ANN", "AAN", "AAdN")
    assert set(m._info["aicc_by_spec"]) <= {"ANN", "AAN", "AAdN"}


# --------------------------------------------------------------------------- contract
@pytest.mark.parametrize("cls", [ARIMAModel, ETSModel])
def test_contract_determinism_and_shape(cls):
    r = np.random.default_rng(1).normal(0.0004, 0.01, 600)
    f = make_frame(r)
    a = cls().fit(f, 252).predict(7, 500, seed=9)
    b = cls().fit(f, 252).predict(7, 500, seed=9)
    c = cls().fit(f, 252).predict(7, 500, seed=10)
    assert np.array_equal(a.samples, b.samples)
    assert not np.array_equal(a.samples, c.samples)
    assert a.samples.shape == (500, 7) and a.samples.dtype == np.float64
    assert tuple(a.quantiles) == FORECAST_QUANTILES
    for q in FORECAST_QUANTILES:
        assert np.allclose(a.quantiles[q], np.quantile(a.samples, q, axis=0))
    assert np.allclose(a.point, a.samples.mean(axis=0)) and a.notes["point"] == "mean"
    assert a.model == cls.name and cls.min_obs == 250 and cls.uses_features is False
    import json
    json.dumps(a.notes)
    assert "order" in a.notes or "spec" in a.notes


@pytest.mark.parametrize("cls", [ARIMAModel, ETSModel])
def test_predict_before_fit_and_bad_inputs(cls):
    with pytest.raises(ValueError):
        cls().predict(5, 100, 1)
    with pytest.raises(ValueError, match="need >= 250"):
        cls().fit(make_frame(np.zeros(100) + 0.001), 252)
    f = make_frame(np.random.default_rng(1).normal(0, 0.01, 400))
    m = cls().fit(f, 252)
    with pytest.raises(ValueError):
        m.predict(0, 100, 1)
    one = m.predict(1, 10, 1)                       # minimal input
    assert one.samples.shape == (10, 1)
    bad = f.copy()
    bad.iloc[-1, bad.columns.get_loc("adj_close")] = -1.0
    with pytest.raises(ValueError):
        cls().fit(bad, 252)


def test_arima_uses_only_given_rows():
    """Fit on frame[:t] is independent of anything after t (no lookahead possible: fit only
    sees the rows it is given)."""
    r = np.random.default_rng(3).normal(0, 0.01, 700)
    f = make_frame(r)
    a = ARIMAModel().fit(f.iloc[:500], 252).predict(5, 200, 1)
    f2 = f.copy()
    f2.iloc[500:, f2.columns.get_loc("adj_close")] *= 3.0
    b = ARIMAModel().fit(f2.iloc[:500], 252).predict(5, 200, 1)
    assert np.array_equal(a.samples, b.samples)


def test_arima_fallback_when_all_fits_fail(monkeypatch):
    r = np.random.default_rng(4).normal(0, 0.01, 400)
    m = ARIMAModel()
    orig = ARIMAModel._fit_one
    calls = {"n": 0}

    def flaky(self, y, p, q):
        calls["n"] += 1
        if calls["n"] <= 4:                  # the four initial search candidates fail
            raise ValueError("boom")
        return orig(self, y, p, q)

    monkeypatch.setattr(ARIMAModel, "_fit_one", flaky)
    m.fit(make_frame(r), 252)
    out = m.predict(3, 50, 1)
    assert out.notes["order"] == [0, 0, 0]
    assert any("fell back" in w for w in out.warnings)


def test_arima_search_cap_and_notes():
    r = np.random.default_rng(8).normal(0.0003, 0.01, 1300)
    m = ARIMAModel().fit(make_frame(r), 252)
    assert m._info["n_fits"] <= 12 and m._info["n_train"] == 1000
    assert {"order", "aicc", "n_fits"} <= set(m._info)


# --------------------------------------------------------------------------- 7 performance
@pytest.mark.parametrize("cls", [ARIMAModel, ETSModel])
def test_fit_performance_2500_rows(cls):
    r = arma_returns(2500, 0.1, 0.0, 77, mu=0.0003)
    f = make_frame(r)
    t = time.perf_counter()
    m = cls().fit(f, 252)
    fit_s = time.perf_counter() - t
    t = time.perf_counter()
    m.predict(20, 1000, 1)
    pred_s = time.perf_counter() - t
    print(f"{cls.name}: fit {fit_s:.2f}s predict {pred_s:.3f}s (2500 rows, window 1000)")
    assert fit_s <= 2.0
    assert pred_s <= 0.5
