"""Known-answer tests for the Merton jump-diffusion engine (contract rev 3)."""
import time
from math import exp, factorial, log, sqrt

import numpy as np
import pandas as pd
import pytest
from scipy.stats import norm

import engines.merton as merton_mod
from core.types import FitResult
from engines.merton import Merton, truncation_mass
from engines.registry import available, get_engine

S0 = 100.0
MU, SIG, LAM, MJ, SJ = 0.0004, 0.01, 0.02, -0.03, 0.04


def fr(mu=MU, sigma=SIG, lam=LAM, mu_j=MJ, sigma_j=SJ, **extra):
    return FitResult(params={"mu": mu, "sigma": sigma, "lam": lam, "mu_j": mu_j, "sigma_j": sigma_j, **extra})


def sim(n, h=252, seed=7, S0_=S0, **kw):
    p = {k: kw.pop(k) for k in ("mu", "sigma", "lam", "mu_j", "sigma_j") if k in kw}
    return Merton().simulate(fr(**p), S0_, h, n, seed, **kw)


def bs_call(S, K, r, sigma, T):
    d1 = (log(S / K) + (r + 0.5 * sigma ** 2) * T) / (sigma * sqrt(T))
    d2 = d1 - sigma * sqrt(T)
    return S * norm.cdf(d1) - K * exp(-r * T) * norm.cdf(d2)


def merton_call(S, K, r, sigma, lam, mu_j, sigma_j, T, n_max=50):
    """Merton (1976) series: Poisson-weighted Black-Scholes prices (time unit = one step)."""
    kappa = exp(mu_j + 0.5 * sigma_j ** 2) - 1.0
    lam_p = lam * (1.0 + kappa)
    total = 0.0
    for n in range(n_max + 1):
        sig_n = sqrt(sigma ** 2 + n * sigma_j ** 2 / T)
        r_n = r - lam * kappa + n * log(1.0 + kappa) / T
        w = exp(-lam_p * T) * (lam_p * T) ** n / factorial(n)
        total += w * bs_call(S, K, r_n, sig_n, T)
    return total


def test_declared_and_registered():
    assert "merton" in available()
    e = get_engine("merton")
    assert e.name == "merton" and e.param_keys == {"mu", "sigma", "lam", "mu_j", "sigma_j"}
    assert e.supports_antithetic and not e.supports_qmc and e.min_obs == 250


# 1. European call vs the Merton closed-form series (independent anchor)
def test_call_price_matches_merton_series():
    T, r = 252, 0.03 / 252
    sigma, lam, mu_j, sigma_j, K = 0.15 / sqrt(252), 5.0 / 252, -0.05, 0.08, 100.0
    res = sim(2 ** 18, h=T, seed=11, mu=r, sigma=sigma, lam=lam, mu_j=mu_j, sigma_j=sigma_j)
    ST = res.paths[:, -1].astype(np.float64)
    pay = np.maximum(ST - K, 0.0) * exp(-r * T)
    mc, se = pay.mean(), pay.std(ddof=1) / sqrt(pay.size)
    exact = merton_call(100.0, K, r, sigma, lam, mu_j, sigma_j, T)
    rel = abs(mc - exact) / exact
    print(f"merton call: MC {mc:.4f} +- {se:.4f} (SE) vs series {exact:.4f}, rel err {rel:.4%}")
    assert rel < 0.02
    assert abs(mc - exact) < 4 * se          # statistically consistent too (SE ~0.03 of price)


# 2. E[S_T] = S0 exp(mu T)
def test_mean_terminal_price():
    T, n = 252, 200_000
    res = sim(n, h=T, seed=3)
    ST = res.paths[:, -1].astype(np.float64)
    se = ST.std(ddof=1) / sqrt(n)
    target = S0 * exp(MU * T)
    print(f"mean S_T {ST.mean():.4f} vs {target:.4f}, SE {se:.4f}")
    assert abs(ST.mean() - target) < 3 * se


# 3. one-step variance and excess kurtosis from theoretical cumulants
def test_one_step_variance_and_kurtosis():
    sigma, lam, mu_j, sigma_j = 0.01, 0.05, -0.02, 0.03
    res = sim(1_000_000, h=1, seed=5, mu=0.0, sigma=sigma, lam=lam, mu_j=mu_j, sigma_j=sigma_j)
    x = np.log(res.paths[:, 1].astype(np.float64) / S0)
    k2 = sigma ** 2 + lam * (mu_j ** 2 + sigma_j ** 2)
    k4 = lam * (mu_j ** 4 + 6 * mu_j ** 2 * sigma_j ** 2 + 3 * sigma_j ** 4)
    kurt_th = k4 / k2 ** 2
    c = x - x.mean()
    var = float((c ** 2).mean())
    kurt = float((c ** 4).mean() / var ** 2 - 3.0)
    print(f"1-step var {var:.4e} vs {k2:.4e}; excess kurtosis {kurt:.3f} vs {kurt_th:.3f}")
    assert abs(var / k2 - 1) < 0.02
    assert abs(kurt / kurt_th - 1) < 0.05


# 4. parameter recovery. Jumps are ~4 sigma wide and ~200 of them are expected in 5000 days, so
# lam has Poisson-count SE ~7% before the mixture-ambiguity inflation; 40% on lam and 15% on
# sigma (diffusion sigma is contaminated by small jumps) are conservative bounds.
def test_parameter_recovery():
    sigma, lam, mu_j, sigma_j, mu = 0.008, 0.04, -0.01, 0.03, 0.0004
    rng = np.random.default_rng(2024)
    n = 5000
    cnt = rng.poisson(lam, n)
    kappa = exp(mu_j + 0.5 * sigma_j ** 2) - 1
    r = (mu - 0.5 * sigma ** 2 - lam * kappa) + sigma * rng.standard_normal(n) \
        + cnt * mu_j + np.sqrt(cnt) * sigma_j * rng.standard_normal(n)
    t0 = time.perf_counter()
    f = Merton().fit(pd.Series(r))
    dt = time.perf_counter() - t0
    p = f.params
    print(f"recovery fit {dt:.2f}s: sigma {p['sigma']:.5f} (true {sigma}), lam {p['lam']:.4f} (true {lam}), "
          f"mu_j {p['mu_j']:.4f}, sigma_j {p['sigma_j']:.4f}, loglik {p['loglik']:.1f}, warnings {f.warnings}")
    assert abs(p["sigma"] / sigma - 1) < 0.15
    assert abs(p["lam"] / lam - 1) < 0.40
    assert p["n_obs"] == n and np.isfinite(p["loglik"]) and p["jumps_per_year"] == pytest.approx(p["lam"] * 252)
    assert set(Merton.param_keys) <= set(p)
    # fitted likelihood must beat the no-jump Gaussian fit
    gauss = float(norm.logpdf(r, r.mean(), r.std()).sum())
    assert p["loglik"] > gauss + 10


# 5. mean jump count per path = lam * T
def test_jump_counts():
    T, n = 252, 100_000
    res = sim(n, h=T, seed=21)
    jc = res.extra["jump_counts"]
    assert jc.dtype == np.int32 and jc.shape == (n,)
    se = jc.std(ddof=1) / sqrt(n)
    print(f"mean jumps {jc.mean():.4f} vs {LAM * T:.4f}, SE {se:.4f}")
    assert abs(jc.mean() - LAM * T) < 3 * se
    assert jc.var(ddof=1) == pytest.approx(LAM * T, rel=0.05)   # Poisson: variance = mean


# ---- extra properties
def test_mu_is_sample_drift():
    r = pd.Series(np.random.default_rng(8).standard_t(4, 1500) * 0.01 + 0.0005)
    f = Merton().fit(r)
    a = r.to_numpy()
    assert abs(f.params["mu"] - (a.mean() + 0.5 * a.var(ddof=1))) < 1e-12
    assert np.isfinite(f.history["mu_mle"])


def test_truncation_mass_negligible():
    assert truncation_mass(merton_mod.LAM_HI) < 1e-9


def test_lam_zero_is_gbm_like():
    res = sim(50_000, h=252, seed=2, lam=0.0)
    assert (res.extra["jump_counts"] == 0).all()
    ST = res.paths[:, -1].astype(float)
    se = ST.std(ddof=1) / sqrt(ST.size)
    assert abs(ST.mean() - S0 * exp(MU * 252)) < 3 * se


def test_chunk_invariance(monkeypatch):
    a = sim(3000, h=40, seed=9)
    monkeypatch.setattr(merton_mod, "MAX_CHUNK_CELLS", 512 * 40)   # 512-path chunks
    b = sim(3000, h=40, seed=9)
    assert np.array_equal(a.paths, b.paths)
    assert np.array_equal(a.extra["jump_counts"], b.extra["jump_counts"])


def test_antithetic_diffusion_only():
    res = sim(4000, h=30, seed=4, antithetic=True)
    assert res.paths.shape == (4000, 31)
    assert any("antithetic" in w for w in res.warnings)
    base = sim(4000, h=30, seed=4)
    assert not np.array_equal(res.paths, base.paths)
    # jump counts are independent of the pairing: identical to the plain run
    assert np.array_equal(res.extra["jump_counts"], base.extra["jump_counts"])


@pytest.mark.parametrize("bad", [
    {"sigma": -0.01}, {"sigma": 0.5}, {"sigma": 0.25 * 16}, {"sigma_j": -0.1}, {"lam": -0.1}, {"lam": 1.5},
    {"lam": 5.0}, {"mu": float("nan")}, {"mu_j": 50.0},
])
def test_invalid_params_raise(bad):
    with pytest.raises(ValueError):
        sim(10, h=5, **bad)


def test_qmc_and_unknown_keys_and_inputs():
    with pytest.raises(ValueError, match="qmc"):
        sim(10, h=5, qmc=True)
    with pytest.raises(ValueError, match="unknown"):
        Merton().simulate(FitResult(params={"mu": 0, "sigma": .01, "lam": .01, "mu_j": 0, "sigma_j": .02, "bogus": 1}),
                          S0, 5, 5, 1)
    with pytest.raises(ValueError, match="missing"):
        Merton().simulate(FitResult(params={"mu": 0, "sigma": .01}), S0, 5, 5, 1)
    with pytest.raises(ValueError):
        sim(10, h=0)
    with pytest.raises(ValueError):
        sim(10, S0_=-1.0)
    with pytest.raises(ValueError):
        Merton().fit(pd.Series(np.zeros(300)))                    # zero variance
    with pytest.raises(ValueError, match="need"):
        Merton().fit(pd.Series(np.random.default_rng(0).normal(0, .01, 100)))
    with pytest.raises(ValueError):
        Merton().fit(pd.Series([0.01] * 299 + [np.nan]))


def test_fit_pure_gaussian_hits_lam_lower_bound_or_small():
    r = np.random.default_rng(5).normal(0.0003, 0.01, 2500)
    f = Merton().fit(pd.Series(r))
    assert f.params["sigma"] == pytest.approx(0.01, rel=0.1)
    assert f.params["lam"] < 0.1 or any("lam" in w for w in f.warnings)


def test_performance(capsys):
    r = np.random.default_rng(1).standard_t(4, 2500) * 0.008
    t0 = time.perf_counter()
    f = Merton().fit(pd.Series(r))
    t_fit = time.perf_counter() - t0
    t0 = time.perf_counter()
    res = Merton().simulate(f, S0, 252, 10_000, 1)
    t_sim = time.perf_counter() - t0
    print(f"merton perf: fit(2500) {t_fit:.2f}s, simulate 10k x 252 {t_sim:.2f}s")
    assert t_fit < 5.0 and t_sim < 2.0
    assert res.paths.shape == (10_000, 253)
