"""Known-answer tests for the FHS engine (GJR-GARCH filtered historical simulation).

Independent anchors: arch's own `forecast(horizon=1)` for the one-step variance, bootstrap
confidence intervals for pool moments, and the theoretical drift identity E[S_t] = S0 e^{mu t}.
"""
import numpy as np
import pandas as pd
import pytest

import engines.fhs as fhs_mod
from core.types import FitResult
from engine_conformance import make_returns
from engines._arch import _single_thread
from engines.fhs import FHS

S0 = 100.0


def _skew_kurt(x):
    d = x - x.mean()
    v = np.mean(d * d)
    return np.mean(d ** 3) / v ** 1.5, np.mean(d ** 4) / v ** 2 - 3.0


def _gjr_history(z, seed_unused=0, n=None):
    """Daily log returns from a GJR-GARCH(1,1) driven by the given standardised shocks."""
    n = len(z)
    omega, alpha, gamma, beta = 0.012 ** 2 * 0.04, 0.04, 0.08, 0.88
    r = np.empty(n)
    var = omega / (1 - alpha - beta - gamma / 2)
    for t in range(n):
        e = np.sqrt(var) * z[t]
        r[t] = 0.0003 + e
        var = omega + (alpha + gamma * (e < 0)) * e * e + beta * var
    return pd.Series(r, index=pd.bdate_range("2012-01-02", periods=n, tz="UTC"))


@pytest.fixture(scope="module")
def eng():
    return FHS()


@pytest.fixture(scope="module")
def fit_default(eng):
    return eng.fit(make_returns())


@pytest.fixture(scope="module")
def fit_t4(eng):
    rng = np.random.default_rng(11)
    z = rng.standard_t(4, 3000) / np.sqrt(2.0)          # var(t4) = 2
    return eng.fit(_gjr_history(z))


@pytest.fixture(scope="module")
def fit_skew(eng):
    rng = np.random.default_rng(12)
    z = -(rng.gamma(4.0, 1.0, 3000) - 4.0) / 2.0        # skew -1, var 1
    return eng.fit(_gjr_history(z))


def _one_step(eng, fit, n, seed=1):
    res = eng.simulate(fit, S0, 1, n, seed)
    r = np.log(res.paths[:, 1].astype(np.float64) / S0)
    s2 = float(res.extra["variance_paths"][0, 1])
    return r, s2, res


def _boot_sd(pool, n, stat, B=200, seed=3):
    rng = np.random.default_rng(seed)
    return np.std([stat(pool[rng.integers(0, pool.size, n)]) for _ in range(B)])


# --------------------------------------------------------------- 1. pool moments
def test_pool_is_exactly_standardised(fit_default):
    z = fit_default.state["z"]
    assert abs(z.mean()) < 1e-12
    assert abs(z.std() - 1.0) < 1e-12
    assert fit_default.history["n_resid"] == z.size


def test_resampled_z_has_mean0_std1(eng, fit_default):
    n = 200_000
    r, s2, _ = _one_step(eng, fit_default, n)
    p = fit_default.params
    z = (r - p["mu"] + 0.5 * s2) / np.sqrt(s2)
    assert abs(z.mean()) < 3 / np.sqrt(n)                        # SE of mean = 1/sqrt(n)
    kurt_pool = _skew_kurt(fit_default.state["z"])[1] + 3
    se_sd = np.sqrt((kurt_pool - 1) / (4 * n))                   # SE of sample sd
    assert abs(z.std() - 1.0) < 3 * se_sd


# --------------------------------------------------------------- 2. analytic one-step variance
def test_step1_variance_matches_arch_forecast(eng, fit_default):
    from arch import arch_model
    r_hist = make_returns()
    with _single_thread():
        res = arch_model(r_hist.to_numpy() * 100, mean="Constant", vol="GARCH", p=1, o=1, q=1,
                         dist="t", rescale=False).fit(disp="off", show_warning=False)
    pa = res.params
    # Analytic one-step GJR forecast from arch's fitted params and sigma2_T. eps_T is taken about
    # the sample mean (the engine's residual convention), not arch's t-location.
    eps_T = float(r_hist.iloc[-1] - r_hist.mean())
    s2_T = float(res.conditional_volatility[-1]) ** 2 / 1e4
    f1 = (pa["omega"] / 1e4 + (pa["alpha[1]"] + pa["gamma[1]"] * (eps_T < 0)) * eps_T ** 2
          + pa["beta[1]"] * s2_T)
    # and arch's own forecast (location-centred eps_T) must agree to within the location shift
    f_arch = float(res.forecast(horizon=1).variance.iloc[-1, 0]) / 1e4
    assert f1 == pytest.approx(f_arch, rel=0.05)
    n = 400_000
    r, s2, _ = _one_step(eng, fit_default, n)
    assert s2 == pytest.approx(f1, rel=1e-5)                     # engine's deterministic sigma2_1
    kurt_pool = _skew_kurt(fit_default.state["z"])[1] + 3
    se = f1 * np.sqrt((kurt_pool - 1) / n)                       # SE of a sample variance
    assert abs(r.var(ddof=1) - f1) < 3 * se


# --------------------------------------------------------------- 3. fat tails
def test_fat_tails_follow_pool_not_normal(eng, fit_t4):
    pool = fit_t4.state["z"]
    pool_k = _skew_kurt(pool)[1]
    assert pool_k > 1.0                                          # t(4) history is leptokurtic
    n = 300_000
    r, _, _ = _one_step(eng, fit_t4, n)
    sim_k = _skew_kurt(r)[1]
    # otherwise identical GJR 1-step simulation with normal innovations
    zn = np.random.default_rng(5).standard_normal(n)
    normal_k = _skew_kurt(zn)[1]
    assert sim_k > normal_k + 1.0
    # sim is n draws from the pool: its kurtosis differs from the pool's only by sampling noise
    sd = _boot_sd(pool, n, lambda x: _skew_kurt(x)[1])
    assert abs(sim_k - pool_k) < 4 * sd, (sim_k, pool_k, sd)


# --------------------------------------------------------------- 4. skew preservation
def test_skew_preserved(eng, fit_skew):
    pool = fit_skew.state["z"]
    pool_s = _skew_kurt(pool)[0]
    assert pool_s < -0.5
    n = 300_000
    r, _, _ = _one_step(eng, fit_skew, n)
    sim_s = _skew_kurt(r)[0]
    assert sim_s < 0
    sd = _boot_sd(pool, n, lambda x: _skew_kurt(x)[0])
    assert abs(sim_s - pool_s) < 4 * sd, (sim_s, pool_s, sd)
    assert fit_skew.history["resid_skew"] == pytest.approx(pool_s)


# --------------------------------------------------------------- 5. determinism and chunking
def test_seed_determinism(eng, fit_default):
    a = eng.simulate(fit_default, S0, 30, 1500, 7)
    b = eng.simulate(fit_default, S0, 30, 1500, 7)
    c = eng.simulate(fit_default, S0, 30, 1500, 8)
    assert np.array_equal(a.paths, b.paths)
    assert not np.array_equal(a.paths, c.paths)


def test_chunk_invariance(eng, fit_default, monkeypatch):
    a = eng.simulate(fit_default, S0, 20, 2000, 4)
    monkeypatch.setattr(fhs_mod, "MAX_CHUNK_CELLS", 5000)       # forces 512-path chunks
    b = eng.simulate(fit_default, S0, 20, 2000, 4)
    assert np.array_equal(a.paths, b.paths)
    assert np.array_equal(a.extra["variance_paths"], b.extra["variance_paths"])


# --------------------------------------------------------------- drift
def test_arithmetic_drift(eng, fit_default):
    h, n = 20, 100_000
    res = eng.simulate(fit_default, S0, h, n, 21)
    ST = res.paths[:, -1].astype(np.float64)
    target = S0 * np.exp(fit_default.params["mu"] * h)
    se = ST.std(ddof=1) / np.sqrt(n)
    assert abs(ST.mean() - target) < 4 * se + 1e-3 * target     # 4 SE + tiny 2nd-order slack


def test_mu_is_sample_arithmetic_drift_on_skewed_history(eng, fit_skew):
    rng = np.random.default_rng(12)
    z = -(rng.gamma(4.0, 1.0, 3000) - 4.0) / 2.0
    r = _gjr_history(z).to_numpy()
    mu = fit_skew.params["mu"]
    assert abs(mu - (r.mean() + 0.5 * r.var(ddof=1))) < 1e-12
    assert "mu_arch_location" in fit_skew.history
    h, n = 20, 100_000
    ST = eng.simulate(fit_skew, S0, h, n, 31).paths[:, -1].astype(np.float64)
    target = S0 * np.exp(mu * h)
    assert abs(ST.mean() - target) < 4 * ST.std(ddof=1) / np.sqrt(n) + 1e-3 * target


def test_fit_identical_across_blas_threads():
    import json
    import os
    import subprocess
    import sys
    from pathlib import Path

    code = (
        "import sys, json; sys.path[:0]=['.','tests']\n"
        "from engine_conformance import make_returns\n"
        "from engines.fhs import FHS\n"
        "f = FHS().fit(make_returns())\n"
        "print('OUT' + json.dumps({k: repr(v) for k, v in f.params.items()}))\n"
    )
    backend = Path(__file__).resolve().parents[1]
    outs = []
    for n in ("1", "4"):
        env = {**os.environ, "OMP_NUM_THREADS": n, "OPENBLAS_NUM_THREADS": n, "MKL_NUM_THREADS": n}
        p = subprocess.run([sys.executable, "-c", code], cwd=backend, env=env,
                           capture_output=True, text=True, timeout=300)
        assert p.returncode == 0, p.stderr[-500:]
        outs.append(json.loads(p.stdout.split("OUT", 1)[1]))
    assert outs[0] == outs[1]


# --------------------------------------------------------------- fit / validation
def test_fit_outputs(fit_default):
    p = fit_default.params
    assert set(FHS.param_keys) <= set(p)
    assert p["alpha"] + p["beta"] + p["gamma"] / 2 < 1
    assert 0.05 < fit_default.history["long_run_vol_annualised"] < 0.6
    assert fit_default.history["persistence"] == pytest.approx(p["persistence"])


def test_requires_residuals(eng, fit_default):
    bare = FitResult(params=fit_default.params, state=None)
    with pytest.raises(ValueError, match="fhs requires the fitted residuals"):
        eng.simulate(bare, S0, 5, 10, 1)


def test_invalid_inputs(eng, fit_default):
    def mod(**kw):
        return FitResult(params={**fit_default.params, **kw}, state=fit_default.state)

    with pytest.raises(ValueError, match="non-stationary"):
        eng.simulate(mod(beta=0.99, alpha=0.05), S0, 5, 10, 1)
    with pytest.raises(ValueError, match="omega"):
        eng.simulate(mod(omega=-1e-6), S0, 5, 10, 1)
    with pytest.raises(ValueError, match="unknown fhs params"):
        eng.simulate(mod(bogus=1.0), S0, 5, 10, 1)
    with pytest.raises(ValueError):
        eng.simulate(fit_default, S0, 5, 10, 1, antithetic=True)
    with pytest.raises(ValueError):
        eng.simulate(fit_default, S0, 5, 10, 1, qmc=True)
    with pytest.raises(ValueError):
        eng.simulate(fit_default, -1.0, 5, 10, 1)
    with pytest.raises(ValueError, match="need >= 500"):
        eng.fit(make_returns(n=499))
    with pytest.raises(ValueError):
        eng.fit(pd.DataFrame({"a": make_returns(), "b": make_returns(seed=1)}))


def test_override_uses_params_and_minimal(eng, fit_default):
    res = eng.simulate(FitResult(params={**fit_default.params, "omega": fit_default.params["omega"] * 4},
                                 state=fit_default.state), S0, 1, 1, 3)
    base = eng.simulate(fit_default, S0, 1, 1, 3)
    assert res.extra["variance_paths"][0, 1] > base.extra["variance_paths"][0, 1]
    assert res.paths.shape == (1, 2) and res.paths[0, 0] == np.float32(S0)


# --------------------------------------------------------------- IGARCH boundary (BTC/USD 10y 422)
@pytest.fixture(scope="module")
def fit_igarch(eng):
    """IGARCH-like history (alpha + beta = 1): arch's fit lands on persistence >= 1."""
    rng = np.random.default_rng(21)
    n = 3000
    z = rng.standard_t(4, n) / np.sqrt(2.0)
    omega, alpha, beta = 2e-6, 0.09, 0.91
    var, r = 0.03 ** 2, np.empty(n)
    for t in range(n):
        e = np.sqrt(var) * z[t]
        r[t] = 0.0005 + e
        var = omega + alpha * e * e + beta * var
    return eng.fit(pd.Series(r, index=pd.bdate_range("2012-01-02", periods=n, tz="UTC")))


def test_igarch_fit_projected_and_simulates(eng, fit_igarch):
    from engines.garch import BOUNDARY_PERSISTENCE
    p = fit_igarch.params
    pers = p["alpha"] + p["beta"] + p["gamma"] / 2
    assert pers == pytest.approx(BOUNDARY_PERSISTENCE, abs=1e-9) and pers < 1.0
    assert p["persistence"] == pytest.approx(pers)
    assert fit_igarch.history["persistence"] == pytest.approx(pers)
    assert fit_igarch.history["long_run_vol_annualised"] is None
    msgs = [w for w in fit_igarch.warnings if "unit-root boundary" in w]
    assert len(msgs) == 1 and "shrunk to persistence 0.9999" in msgs[0]
    assert "1.0000" in msgs[0] or "1.00000" in msgs[0]            # original persistence is stated
    res = eng.simulate(fit_igarch, S0, 30, 500, 5)                 # previously ValueError "non-stationary"
    assert np.isfinite(res.paths).all() and res.paths.shape == (500, 31)


def test_genuinely_broken_params_still_rejected(eng, fit_igarch):
    # the stationarity check in simulate is unchanged: user/override params >= 1 are refused
    bad = FitResult(params={**fit_igarch.params, "alpha": 0.2, "beta": 0.9}, state=fit_igarch.state)
    with pytest.raises(ValueError, match="non-stationary"):
        eng.simulate(bad, S0, 5, 10, 1)
