"""Known-answer tests for the GARCH family (garch, gjr_garch, egarch).

Independent anchors: arch's own analytic / simulation forecasts, arch's own model simulator
(used as a data generator), and closed-form unconditional variance. The engine's recursion is
never compared with a re-implementation of itself.
"""
from __future__ import annotations

import math
import warnings

import numpy as np
import pytest
from arch import arch_model
from arch.univariate import StudentsT

import engines.garch as garch_mod
from core.types import FitResult
from engine_conformance import make_returns
from engines._arch import SCALE, _single_thread, fit_arch, forecast_variance_1
from engines.garch import EGARCH, GARCH, GJRGARCH

S0 = 100.0


def _log_returns(paths: np.ndarray) -> np.ndarray:
    return np.diff(np.log(paths.astype(np.float64)), axis=1)


def _arch_ref(returns, vol: str, seed: int | None = None):
    """arch's own fit on percent returns (independent reference)."""
    kind = "EGARCH" if vol == "EGARCH" else "GARCH"
    o = 0 if vol == "GARCH" else 1
    am = arch_model(np.asarray(returns) * SCALE, mean="Constant", vol=kind, p=1, o=o, q=1,
                    dist="t", rescale=False)
    if seed is not None:
        am.distribution = StudentsT(seed=np.random.RandomState(seed))
    # pinned to one thread like the shim, so the two fits are bit-comparable
    with warnings.catch_warnings(), _single_thread():
        warnings.simplefilter("ignore")
        return am.fit(disp="off", show_warning=False)


@pytest.fixture(scope="module")
def rets():
    return make_returns()


# ------------------------------------------------------------------ shim
@pytest.mark.parametrize("vol", ["GARCH", "GJR", "EGARCH"])
def test_shim_matches_arch_forecast_over_1e4(rets, vol):
    af = fit_arch(rets.to_numpy(), vol)
    ref = _arch_ref(rets, vol)
    f1 = float(ref.forecast(horizon=1, reindex=False).variance.iloc[-1, 0]) / 1e4
    assert forecast_variance_1(af) == pytest.approx(f1, rel=1e-6)
    # conversion of the level parameter and the last variance
    if vol != "EGARCH":
        assert af.params["omega"] * 1e4 == pytest.approx(float(ref.params["omega"]), rel=1e-9)
    assert af.last_var * 1e4 == pytest.approx(float(np.asarray(ref.conditional_volatility)[-1]) ** 2, rel=1e-9)
    assert af.converged


# ------------------------------------------------------------------ anchor 1: analytic forecast
@pytest.mark.parametrize("cls,vol", [(GARCH, "GARCH"), (GJRGARCH, "GJR")])
def test_variance_matches_arch_analytic_forecast(rets, cls, vol):
    eng = cls()
    fit = eng.fit(rets)
    n, H = 40_000, 20
    res = eng.simulate(fit, S0, H, n, 11)
    r = _log_returns(res.paths)
    ref = _arch_ref(rets, vol)
    fv = ref.forecast(horizon=H, reindex=False).variance.to_numpy()[-1] / 1e4
    v = r.var(axis=0, ddof=1)
    # h = 1: deterministic variance; sample variance within 3 SE (SE = s2 sqrt((kurt-1)/n))
    x = r[:, 0]
    kurt = float(((x - x.mean()) ** 4).mean() / x.var() ** 2)
    se = v[0] * math.sqrt((kurt - 1.0) / n)
    assert abs(v[0] - fv[0]) < 3 * se, (v[0], fv[0], se)
    assert v[0] == pytest.approx(fv[0], rel=0.03)
    # h = 5, 20: 5% (sample-variance SE ~ 1.5-3% for these t(~6) tails with 40k paths)
    for h in (5, 20):
        assert v[h - 1] == pytest.approx(fv[h - 1], rel=0.05), (h, v[h - 1], fv[h - 1])


# ------------------------------------------------------------------ anchor 2: unconditional variance
@pytest.mark.parametrize("cls,extra,pers", [
    (GARCH, {}, 0.95),
    (GJRGARCH, {"gamma": 0.10}, 0.95),
])
def test_long_horizon_variance_matches_unconditional(cls, extra, pers):
    alpha, beta = (0.05, 0.90) if not extra else (0.05, 0.85)
    uv = 1.0e-4
    omega = uv * (1.0 - alpha - beta - extra.get("gamma", 0.0) / 2.0)
    fit = FitResult(params={"mu": 0.0003, "omega": omega, "alpha": alpha, "beta": beta, "nu": 8.0,
                            "last_var": uv, "last_resid": 0.0, **extra})
    res = cls().simulate(fit, S0, 1000, 4000, 5)
    v = res.extra["variance_paths"][:, 300:].astype(np.float64).mean()
    # half-life ~14 days, 700 steps x 4000 paths -> SE well under 1%; tolerance 5%
    assert v == pytest.approx(uv, rel=0.05)
    assert res.params["persistence"] == pytest.approx(pers)


# ------------------------------------------------------------------ anchor 3: GJR leverage
def test_gjr_leverage_negative_corr():
    fit = FitResult(params={"mu": 0.0003, "omega": 2e-6, "alpha": 0.03, "beta": 0.90, "gamma": 0.10,
                            "nu": 8.0, "last_var": 1e-4, "last_resid": 0.0})
    res = GJRGARCH().simulate(fit, S0, 12, 30_000, 8)
    r = _log_returns(res.paths)
    v = res.extra["variance_paths"].astype(np.float64)
    for t in (3, 6):        # r_t vs sigma^2_{t+1} (variance_paths column t+1)
        c = np.corrcoef(r[:, t - 1], v[:, t + 1])[0, 1]
        assert c < -0.05, c
    # symmetric GARCH control: no leverage
    fit0 = FitResult(params={k: v_ for k, v_ in fit.params.items() if k != "gamma"})
    res0 = GARCH().simulate(fit0, S0, 12, 30_000, 8)
    c0 = np.corrcoef(_log_returns(res0.paths)[:, 5], res0.extra["variance_paths"][:, 7])[0, 1]
    assert abs(c0) < 0.03, c0     # SE of a correlation at n=30k is 0.006


# ------------------------------------------------------------------ anchor 4: EGARCH vs arch simulation
def test_egarch_matches_arch_simulation_forecast(rets):
    eng = EGARCH()
    fit = eng.fit(rets)
    res = eng.simulate(fit, S0, 5, 60_000, 21)
    v5 = _log_returns(res.paths)[:, 4].var(ddof=1)
    ref = _arch_ref(rets, "EGARCH", seed=4)
    fc = ref.forecast(horizon=5, method="simulation", simulations=60_000, reindex=False)
    a5 = float(fc.variance.to_numpy()[-1, 4]) / 1e4
    assert v5 == pytest.approx(a5, rel=0.07), (v5, a5)


# ------------------------------------------------------------------ anchor 5: parameter recovery
def test_parameter_recovery_from_arch_simulator():
    am = arch_model(None, mean="Constant", vol="GARCH", p=1, q=1, dist="t")
    am.distribution = StudentsT(seed=np.random.RandomState(3))
    # percent units: unconditional daily vol = sqrt(0.02 / (1-0.98)) = 1%
    sim = am.simulate([0.05, 0.02, 0.08, 0.90, 6.0], nobs=5000, burn=500)
    y = sim["data"].to_numpy() / SCALE
    fit = GARCH().fit(y)
    p = fit.params
    # asymptotic SEs at n=5000 are ~0.02 (alpha), ~0.03 (beta): 0.05 is about 2 SE; fixed seed
    assert abs(p["alpha"] - 0.08) < 0.05, p
    assert abs(p["beta"] - 0.90) < 0.05, p
    assert abs(p["nu"] - 6.0) / 6.0 < 0.30, p
    assert abs(p["omega"] * 1e4 - 0.02) < 0.03, p


# ------------------------------------------------------------------ anchor 6: stationarity
@pytest.mark.parametrize("cls,params", [
    (GARCH, {"alpha": 0.10, "beta": 0.95}),
    (GJRGARCH, {"alpha": 0.05, "beta": 0.90, "gamma": 0.12}),
    (EGARCH, {"alpha": 0.1, "beta": 1.02, "gamma": -0.05, "omega": -0.1}),
])
def test_nonstationary_override_raises(cls, params):
    base = {"mu": 0.0003, "omega": 2e-6, "alpha": 0.05, "beta": 0.9, "gamma": 0.0, "nu": 8.0,
            "last_var": 1e-4, "last_resid": 0.0}
    base.update(params)
    if cls is GARCH:
        base.pop("gamma")
    with pytest.raises(ValueError, match="non-stationary: persistence .* ≥ 1"):
        cls().simulate(FitResult(params=base), S0, 5, 10, 1)


def test_near_unit_root_warns():
    p = {"mu": 0.0, "omega": 1e-7, "alpha": 0.05, "beta": 0.9475, "nu": 8.0,
         "last_var": 1e-4, "last_resid": 0.0}
    res = GARCH().simulate(FitResult(params=p), S0, 5, 10, 1)
    assert any("persistence" in w for w in res.warnings)


# ------------------------------------------------------------------ properties
def test_invalid_params_and_unsupported_flags():
    eng = GARCH()
    good = {"mu": 0.0, "omega": 1e-6, "alpha": 0.05, "beta": 0.9, "nu": 8.0,
            "last_var": 1e-4, "last_resid": 0.0}
    for bad in ({"omega": -1e-6}, {"nu": 2.0}, {"alpha": -0.1}, {"omega": 1.0, "last_var": 5.0}):
        with pytest.raises(ValueError):
            eng.simulate(FitResult(params={**good, **bad}), S0, 5, 10, 1)
    with pytest.raises(ValueError):
        eng.simulate(FitResult(params=good), S0, 5, 10, 1, qmc=True)
    with pytest.raises(ValueError):
        eng.simulate(FitResult(params={**good, "bogus": 1.0}), S0, 5, 10, 1)
    with pytest.raises(ValueError):
        eng.fit(make_returns(400))


def test_normal_innovations_and_params_only():
    p = {"mu": 0.0, "omega": 1e-6, "alpha": 0.05, "beta": 0.9, "nu": None}   # no last_var: fallback
    res = GARCH().simulate(FitResult(params=p), S0, 4, 20_000, 2)
    assert any("unconditional" in w for w in res.warnings)
    r = _log_returns(res.paths)[:, 0]
    # Start state is last_var = uncond var U = omega/(1-a-b) = 2e-5 and last_resid = 0, so the
    # step-1 variance is exactly omega + beta*U = 1.9e-5 (NOT U: the 1.86-1.89e-5 seen earlier was
    # this analytic value, not a bias). Paths are independent at step 1 and normal, so the sample
    # variance has SE = s2*sqrt(2/(n-1)) = 0.8%; allow 4 SE.
    s2_1 = 1e-6 + 0.9 * 2e-5
    assert r.var(ddof=1) == pytest.approx(s2_1, rel=4 * math.sqrt(2 / 19_999))
    # drift: E[r_1] = mu - s2_1/2 (sd of the mean = sqrt(s2_1/n))
    assert abs(r.mean() - (0.0 - 0.5 * s2_1)) < 4 * math.sqrt(s2_1 / 20_000)


def test_chunk_invariance_and_antithetic(monkeypatch, rets):
    eng = GJRGARCH()
    fit = eng.fit(rets)
    a = eng.simulate(fit, S0, 30, 3000, 5).paths
    monkeypatch.setattr(garch_mod, "MAX_CHUNK_CELLS", 30 * 512)
    b = eng.simulate(fit, S0, 30, 3000, 5).paths
    assert np.array_equal(a, b)
    anti = eng.simulate(fit, S0, 30, 2000, 5, antithetic=True)
    r1 = _log_returns(anti.paths)[:, 0]
    v1 = anti.extra["variance_paths"][:, 1].astype(np.float64)
    m = (r1[:1000] + r1[1000:]) / 2.0               # symmetric pair: eps cancels exactly
    assert np.allclose(m, fit.params["mu"] - 0.5 * v1[0], atol=2e-6)
    assert anti.extra["variance_paths"].dtype == np.float32


def test_integrated_garch_fit_is_simulable():
    # IGARCH data (alpha + beta = 1): the optimiser lands on the boundary; fit must still give a
    # stationary, simulable model (shrunk to 0.9999) rather than crash later.
    rng = np.random.default_rng(1)
    n, v, y = 3000, 1e-4, np.empty(3000)
    for t in range(n):
        y[t] = math.sqrt(v) * rng.standard_t(5) * math.sqrt(3 / 5)
        v = 2e-7 + 0.08 * y[t] ** 2 + 0.92 * v
    for cls in (GARCH, GJRGARCH, EGARCH):
        eng = cls()
        fit = eng.fit(y)
        assert fit.params["persistence"] < 1.0
        res = eng.simulate(fit, S0, 20, 100, 3)
        assert np.isfinite(res.paths).all()


@pytest.mark.parametrize("cls", [GARCH, GJRGARCH, EGARCH])
def test_fitted_mu_is_sample_arithmetic_drift(rets, cls):
    fit = cls().fit(rets)
    r = rets.to_numpy()
    assert fit.params["mu"] == pytest.approx(r.mean() + 0.5 * r.var(ddof=1), abs=1e-12, rel=0)
    assert fit.params["last_resid"] == pytest.approx(r[-1] - r.mean(), abs=1e-12, rel=0)
    assert "mu_arch_location" in fit.history


def test_heavy_tail_warning_in_fit_and_simulate():
    base = {"mu": 0.0, "omega": 1e-6, "alpha": 0.05, "beta": 0.9, "last_var": 1e-4,
            "last_resid": 0.0}
    res = GARCH().simulate(FitResult(params={**base, "nu": 3.2}), S0, 5, 50, 1)
    assert any("ν=3.2 < 4" in w and "median and quantiles" in w for w in res.warnings)
    res = GARCH().simulate(FitResult(params={**base, "nu": 4.5}), S0, 5, 50, 1)
    assert not any("< 4" in w for w in res.warnings)
    # fit: heavy-tailed data (t(3) shocks) -> fitted nu < 4 -> warning
    rng = np.random.default_rng(9)
    y = 0.01 * rng.standard_t(3.0, 3000) / math.sqrt(3.0)
    fit = GARCH().fit(y)
    assert fit.params["nu"] < 4.0
    assert any("< 4" in w for w in fit.warnings)


@pytest.mark.parametrize("cls", [GARCH, GJRGARCH, EGARCH])
def test_fit_is_reproducible_and_rounded(rets, cls):
    f1, f2 = cls().fit(rets), cls().fit(rets)
    assert f1.params == f2.params
    for k in ("omega", "alpha", "beta", "nu"):
        v = f1.params[k]
        assert v == float(f"{v:.10g}")


def test_fit_identical_across_thread_counts():
    import json
    import os
    import subprocess
    import sys
    from pathlib import Path

    code = (
        "import json, sys\n"
        "sys.path.insert(0, 'tests')\n"
        "from engine_conformance import make_returns\n"
        "from engines.garch import GARCH, GJRGARCH, EGARCH\n"
        "r = make_returns()\n"
        "print(json.dumps({c.name: c().fit(r).params for c in (GARCH, GJRGARCH, EGARCH)}))\n"
    )
    backend = Path(__file__).resolve().parents[1]
    outs = []
    for n in ("1", "4"):
        env = {**os.environ}
        for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
                  "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
            env[k] = n
        out = subprocess.run([sys.executable, "-c", code], cwd=backend, env=env,
                             capture_output=True, text=True, check=True).stdout
        outs.append(json.loads(out.strip().splitlines()[-1]))
    assert outs[0] == outs[1]


def _sample_spy_returns():
    from datetime import date

    from core.types import log_returns
    from data import load_prices

    pdx = load_prices("SPY", date(2015, 1, 1), date(2025, 12, 31), source="sample")
    return log_returns(pdx.frame["adj_close"]).to_numpy()


def test_gjr_fit_with_negative_alpha_plus_gamma_is_projected_and_simulable():
    # Regression (found by scanning rolling 1500-return windows of SAMPLE SPY): arch returned
    # alpha + gamma < 0 for GJR on r[1145:2645], which simulate() rejected.
    w = _sample_spy_returns()[1145:2645]
    ref = _arch_ref(w, "GJR")
    assert float(ref.params["alpha[1]"] + ref.params["gamma[1]"]) < 0     # the trigger is real
    eng = GJRGARCH()
    fit = eng.fit(w)
    assert fit.params["alpha"] + fit.params["gamma"] >= 0
    assert fit.params["persistence"] < 1
    assert any("projected" in x and "gamma" in x for x in fit.warnings)
    res = eng.simulate(fit, S0, 10, 50, 1)
    assert np.isfinite(res.paths).all()


def test_egarch_degenerate_window_fails_loudly_or_simulates():
    # Regression: on r[1009:2509] of SAMPLE SPY arch's EGARCH gave alpha ~ -747 and last_var ~ 187;
    # fit must never return something simulate() rejects: either a valid fit or a ValueError.
    w = _sample_spy_returns()[1009:2509]
    eng = EGARCH()
    try:
        fit = eng.fit(w)
    except ValueError as exc:
        assert "degenerate" in str(exc)
    else:
        assert abs(fit.params["alpha"]) <= 5 and fit.params["last_var"] < 0.25
        eng.simulate(fit, S0, 10, 50, 1)


def test_fit_history_and_json(rets):
    import json
    for cls in (GARCH, GJRGARCH, EGARCH):
        eng = cls()
        fit = eng.fit(rets)
        json.dumps({"p": fit.params, "h": fit.history})
        assert set(eng.param_keys) <= set(fit.params)
        for k in ("persistence", "half_life_days", "long_run_vol_annualised_252", "loglik", "converged"):
            assert k in fit.history
        # mean-fit sanity on the synthetic series (true long-run daily vol 1.2%)
        assert fit.history["long_run_vol_daily"] == pytest.approx(0.012, rel=0.25)
