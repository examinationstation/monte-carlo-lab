"""Known-answer tests for the Levy engines (VG, NIG). Anchors are theoretical moments, closed-form
densities and scipy's independent norminvgauss implementation, never the engine's own formulas."""
from __future__ import annotations

import numpy as np
import pytest
from scipy import integrate, stats
from scipy.special import k1

from core.types import FitResult
from engines.levy import NIG, VarianceGamma, vg_logpdf, vg_mom

VG_P = {"mu": 0.0004, "sigma": 0.01, "nu": 0.5, "theta": -0.003}
NIG_P = {"mu": 0.0004, "alpha": 80.0, "beta": -10.0, "delta": 0.012}


def _log_increments(eng, params, n, seed):
    res = eng.simulate(FitResult(params=params), 1.0, 1, n, seed)
    return np.log(res.paths[:, 1].astype(np.float64))


# ------------------------------------------------------------------ 1. martingale
@pytest.mark.parametrize("eng,params", [(VarianceGamma(), VG_P), (NIG(), NIG_P)])
def test_martingale_mean_terminal_price(eng, params):
    S0, T, n = 100.0, 252, 40_000
    res = eng.simulate(FitResult(params=params), S0, T, n, 11)
    ST = res.paths[:, -1].astype(np.float64)
    se = ST.std(ddof=1) / np.sqrt(n)
    target = S0 * np.exp(params["mu"] * T)
    assert abs(ST.mean() - target) < 3 * se, (ST.mean(), target, se)


# ------------------------------------------------------------------ 2. VG moments
def test_vg_one_step_moments():
    s, nu, th = VG_P["sigma"], VG_P["nu"], VG_P["theta"]
    # analytic cumulants (Cont & Tankov), written out independently of engines.levy
    var = th ** 2 * nu + s ** 2
    skew = (2 * th ** 3 * nu ** 2 + 3 * s ** 2 * th * nu) / var ** 1.5
    kurt = (3 * s ** 4 * nu + 12 * s ** 2 * th ** 2 * nu ** 2 + 6 * th ** 4 * nu ** 3) / var ** 2
    n, nb = 1_000_000, 10
    x = _log_increments(VarianceGamma(), VG_P, n, 5)
    assert abs(x.var(ddof=1) / var - 1) < 0.02
    # mean of increment is theta + omega; omega from the martingale condition (E e^X = e^mu)
    omega = VG_P["mu"] + np.log(1 - th * nu - 0.5 * s ** 2 * nu) / nu
    se_mean = x.std() / np.sqrt(n)
    assert abs(x.mean() - (th + omega)) < 4 * se_mean
    # tolerance for skew/kurtosis = 4 x the batch-to-batch standard error (10 batches of 1e5)
    sk_b = np.array([stats.skew(b) for b in np.split(x, nb)])
    ku_b = np.array([stats.kurtosis(b) for b in np.split(x, nb)])
    assert abs(stats.skew(x) - skew) < 4 * sk_b.std(ddof=1) / np.sqrt(nb) + 1e-3
    assert abs(stats.kurtosis(x) - kurt) < 4 * ku_b.std(ddof=1) / np.sqrt(nb) + 1e-3
    # and the engine's own helper agrees with the hand formulas
    from engines.levy import vg_cumulants
    _, v2, s2, k2 = vg_cumulants(s, nu, th)
    assert np.allclose([v2, s2, k2], [var, skew, kurt])


def test_vg_density_matches_gamma_mixture_integral():
    s, nu, th, c = 0.01, 0.5, -0.003, 0.0002
    for x in (-0.03, -0.005, 0.0, 0.004, 0.02):
        def integrand(g):
            return (stats.norm.pdf(x, c + th * g, s * np.sqrt(g))
                    * stats.gamma.pdf(g, 1 / nu, scale=nu))
        ref, _ = integrate.quad(integrand, 0, np.inf, limit=400)
        assert np.isclose(np.exp(vg_logpdf(np.array([x]), s, nu, th, c))[0], ref, rtol=1e-5)


# ------------------------------------------------------------------ 3. NIG distribution
def _scipy_nig(p):
    d = p["delta"]
    gamma = np.sqrt(p["alpha"] ** 2 - p["beta"] ** 2)
    m = p["mu"] - d * (gamma - np.sqrt(p["alpha"] ** 2 - (p["beta"] + 1) ** 2))
    return stats.norminvgauss(p["alpha"] * d, p["beta"] * d, loc=m, scale=d), m, gamma


def test_nig_one_step_vs_scipy():
    ref, m, gamma = _scipy_nig(NIG_P)
    x = _log_increments(NIG(), NIG_P, 50_000, 3)
    assert stats.kstest(x, ref.cdf).pvalue > 0.01
    var_an = NIG_P["delta"] * NIG_P["alpha"] ** 2 / gamma ** 3
    big = _log_increments(NIG(), NIG_P, 400_000, 4)
    assert abs(big.var(ddof=1) / var_an - 1) < 0.02
    assert np.isclose(ref.var(), var_an, rtol=1e-9)


def test_nig_scipy_parameter_mapping():
    """scipy (a, b, loc, scale) <-> (alpha, beta, delta, m): a = alpha*delta, b = beta*delta,
    scale = delta, loc = m. Checked against the textbook Bessel-K density."""
    alpha, beta, delta, m = 60.0, 8.0, 0.015, 0.001
    gamma = np.sqrt(alpha ** 2 - beta ** 2)
    ref = stats.norminvgauss(alpha * delta, beta * delta, loc=m, scale=delta)
    x = np.linspace(-0.08, 0.08, 17)
    q = np.sqrt(delta ** 2 + (x - m) ** 2)
    dens = alpha * delta * k1(alpha * q) / (np.pi * q) * np.exp(delta * gamma + beta * (x - m))
    assert np.allclose(ref.pdf(x), dens, rtol=1e-8)
    assert np.isclose(ref.mean(), m + delta * beta / gamma)


# ------------------------------------------------------------------ 4. NIG fit recovery
def test_nig_fit_recovery():
    a, b, d, m = 80.0, -25.0, 0.012, 0.0003
    x = stats.norminvgauss(a * d, b * d, loc=m, scale=d).rvs(5000, random_state=1)
    f = NIG().fit(x)
    p = f.params
    # Parametric bootstrap (20 refits at n=5000, seeds 100-119) gave relative-error SDs of
    # alpha 4.7%, beta 13.3%, delta 3.2% (max |err| 11%, 27%, 7%). Tolerances: alpha 20% (~4 SE),
    # delta 15% (~4.6 SE), beta 25% (~1.9 SE: the skew parameter is weakly identified; the
    # fixed seed makes this deterministic and the seed-1 error is 7%).
    assert abs(p["alpha"] / a - 1) < 0.20
    assert abs(p["beta"] / b - 1) < 0.25
    assert abs(p["delta"] / d - 1) < 0.15
    # fitted-parameter-implied mean equals the sample mean (location shift in fit)
    gamma = np.sqrt(p["alpha"] ** 2 - p["beta"] ** 2)
    mu_f = f.history["mu_fitted"]
    # gamma - sqrt(alpha^2-(beta+1)^2) written cancellation-free: (2 beta + 1)/(gamma + sqrt(..))
    gap = (2 * p["beta"] + 1) / (gamma + np.sqrt(p["alpha"] ** 2 - (p["beta"] + 1) ** 2))
    mean_fit = mu_f - p["delta"] * gap + p["delta"] * p["beta"] / gamma
    assert np.isclose(mean_fit, x.mean(), rtol=0, atol=1e-9)
    assert set(f.history) >= {"skew_fitted", "excess_kurtosis_fitted", "loglik", "mu_fitted"}


# ------------------------------------------------------------------ drift comparability
@pytest.mark.parametrize("eng", [VarianceGamma(), NIG()])
def test_fitted_mu_is_sample_drift(eng):
    from engine_conformance import make_returns
    r = make_returns()
    f = eng.fit(r)
    assert abs(f.params["mu"] - (r.mean() + r.var(ddof=1) / 2)) < 1e-12
    assert "mu_fitted" in f.history


# ------------------------------------------------------------------ 5. VG MoM recovery / MLE
def _vg_sample(n, seed, s=0.01, nu=0.5, th=-0.003, c=0.0005):
    rng = np.random.default_rng(seed)
    G = rng.gamma(1 / nu, nu, n)
    return th * G + s * np.sqrt(G) * rng.standard_normal(n) + c


def test_vg_mom_recovery_20000():
    # Bootstrap (20 draws, n=20000): relative-error SD of MoM sigma 0.6%, nu 6.2%, theta 10.2%
    # (max |err| 1%, 11%, 21%). 20% is ~3x SD for nu, ~2 SD for theta (weakly identified; the
    # fixed seed is deterministic and its theta error is ~7%).
    x = _vg_sample(20_000, 3)
    sg, nu, th = vg_mom(x.var(ddof=1), stats.skew(x), stats.kurtosis(x))
    assert abs(sg / 0.01 - 1) < 0.20 and abs(nu / 0.5 - 1) < 0.20 and abs(th / -0.003 - 1) < 0.20


def test_vg_fit_mle_recovery_and_warnings(monkeypatch):
    x = _vg_sample(20_000, 3)
    f = VarianceGamma().fit(x)
    p = f.params
    # Bootstrap SDs of MLE relative errors (20 draws): sigma 0.5%, nu 4.4%, theta 7.5%, so the
    # 10% / 20% / 25% tolerances are ~18 / 4.6 / 3.3 SD.
    assert f.history["method"] == "mle" and not f.warnings
    assert abs(p["sigma"] / 0.01 - 1) < 0.1 and abs(p["nu"] / 0.5 - 1) < 0.2
    assert abs(p["theta"] / -0.003 - 1) < 0.25
    # fallback to MoM with a warning when the optimiser blows up
    import engines.levy as lv

    def boom(*a, **k):
        raise RuntimeError("boom")

    monkeypatch.setattr(lv.optimize, "minimize", boom)
    f2 = VarianceGamma().fit(x)
    assert f2.history["method"] == "mom" and any("MLE failed" in w for w in f2.warnings)


# ------------------------------------------------------------------ 6. constraints
def test_constraint_violations_raise():
    bad_nig = [{**NIG_P, "beta": 80.0}, {**NIG_P, "beta": -90.0}, {**NIG_P, "delta": 0.0},
               {**NIG_P, "alpha": 10.5, "beta": 9.8},          # |beta|<alpha but alpha < |beta+1|
               {**NIG_P, "alpha": -1.0}]
    for p in bad_nig:
        with pytest.raises(ValueError):
            NIG().simulate(FitResult(params=p), 100.0, 5, 10, 1)
    bad_vg = [{**VG_P, "theta": -0.5, "nu": 2.0},              # 1 - theta nu - s^2 nu/2 = 2 > 0 ok -> use below
              {**VG_P, "theta": 5.0, "nu": 0.5},               # 1 - 2.5 < 0
              {**VG_P, "nu": 0.0}, {**VG_P, "sigma": -0.01}, {**VG_P, "sigma": 0.9}]
    for p in bad_vg[1:]:
        with pytest.raises(ValueError):
            VarianceGamma().simulate(FitResult(params=p), 100.0, 5, 10, 1)
    for eng, p in ((VarianceGamma(), VG_P), (NIG(), NIG_P)):
        with pytest.raises(ValueError):
            eng.simulate(FitResult(params=p), 100.0, 5, 10, 1, antithetic=True)
        with pytest.raises(ValueError):
            eng.simulate(FitResult(params=p), 100.0, 5, 10, 1, qmc=True)
        with pytest.raises(ValueError):
            eng.simulate(FitResult(params={**p, "bogus": 1.0}), 100.0, 5, 10, 1)


def test_chunk_invariance_and_params_only(monkeypatch):
    import engines.levy as lv
    for eng, p in ((VarianceGamma(), VG_P), (NIG(), NIG_P)):
        a = eng.simulate(FitResult(params=p), 100.0, 40, 3000, 7).paths
        monkeypatch.setattr(lv, "MAX_CHUNK_CELLS", 40 * 512)
        b = eng.simulate(FitResult(params=p), 100.0, 40, 3000, 7).paths
        monkeypatch.undo()
        assert np.array_equal(a, b)
