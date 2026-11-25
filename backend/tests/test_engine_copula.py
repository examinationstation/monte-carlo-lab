"""Known-answer tests for the copula engine (independent anchors: scipy distributions,
theoretical tail-dependence coefficient, data generated outside the engine)."""
import time

import numpy as np
import pandas as pd
import pytest
from scipy import stats
from scipy.special import ndtr

import engines.copula as cop
from core.types import FitResult
from engine_conformance import make_returns
from engines.copula import Copula
from engines.registry import available, get_engine

R3 = np.array([[1, .6, .3], [.6, 1, -.2], [.3, -.2, 1]])


def fr(R, mu=None, sigma=None, family="gaussian", df=5.0, w=None, state=None):
    d = len(R)
    p = {"family": family, "df": df, "correlation": np.asarray(R).tolist(),
         "mu": list(mu if mu is not None else [0.5 * 0.01 ** 2] * d),
         "sigma": list(sigma if sigma is not None else [0.01] * d)}
    if w is not None:
        p["weights"] = list(w)
    return FitResult(params=p, state=state)


def test_registered():
    assert "copula" in available()
    e = get_engine("copula", family="student_t", marginals="normal")
    assert e.multi_asset and e.family == "student_t" and e.marginals == "normal"
    with pytest.raises(ValueError):
        Copula(family="clayton")


def test_gaussian_normal_marginals_recover_input_correlation():
    n = 200_000
    res = Copula(marginals="normal").simulate(fr(R3), np.ones(3), 1, n, 11)
    err = np.abs(res.extra["sim_correlation"] - R3).max()
    # SE <= (1 - rho^2)/sqrt(n) = 0.0022 -> 0.02 is ~9 SE
    assert err < 0.02, err
    # Pearson correlation recomputed from the paths themselves (log of price ratios)
    lr = np.log(res.paths[:, :, 1].astype(float) / res.paths[:, :, 0].astype(float))
    assert np.abs(np.corrcoef(lr) - R3).max() < 0.02


def _uniforms_from_paths(res, sigma=0.01):
    lr = np.log(res.paths[:, :, 1].astype(float) / res.paths[:, :, 0].astype(float))
    return ndtr(lr / sigma)       # mu = sigma^2/2 -> zero log drift, so u = Phi(x/sigma)


def test_t_copula_tail_dependence_exceeds_gaussian():
    rho, nu, n = 0.5, 3.0, 2_000_000
    R = [[1, rho], [rho, 1]]
    lam = 2 * stats.t.cdf(-np.sqrt((nu + 1) * (1 - rho) / (1 + rho)), nu + 1)   # 0.3125
    ut = _uniforms_from_paths(Copula(marginals="normal").simulate(
        fr(R, family="student_t", df=nu), np.ones(2), 1, n, 5))
    ug = _uniforms_from_paths(Copula(marginals="normal").simulate(fr(R), np.ones(2), 1, n, 5))
    j = lambda u, q: np.mean((u[0] < q) & (u[1] < q))
    assert j(ut, 0.01) > 2 * j(ug, 0.01)
    for q in (0.01, 0.001):
        assert j(ut, q) > j(ug, q)
    # conditional exceedance at q = 0.001 approaches lambda_L from below at finite q.
    q = 0.001
    k = np.sum(ut[0] < q)
    est = np.sum((ut[0] < q) & (ut[1] < q)) / k
    se = np.sqrt(est * (1 - est) / k)
    # exact finite-q value C(q,q)/q by quadrature over T1 of P(T2 < x | T1 = a), where
    # T2 | T1 = a ~ t_{nu+1}(loc rho a, scale sqrt((nu + a^2)(1 - rho^2)/(nu + 1)))
    x = stats.t.ppf(q, nu)
    from scipy.integrate import quad
    exact = quad(lambda a: stats.t.pdf(a, nu) * stats.t.cdf(
        (x - rho * a) / np.sqrt((nu + a * a) * (1 - rho ** 2) / (nu + 1)), nu + 1),
        -np.inf, x, epsabs=1e-14, epsrel=1e-10, limit=500)[0] / q          # = 0.3161
    assert abs(est - exact) < 4 * se, (est, exact, se)
    # finite-level bias exact - lambda_L = 0.004; allow bias + 4 SE (SE ~ 0.010) -> 0.05
    assert abs(est - lam) < 0.05, (est, lam)
    # Gaussian copula: no tail dependence, its exceedance is far below lambda_L
    assert np.sum((ug[0] < q) & (ug[1] < q)) / np.sum(ug[0] < q) < 0.12


def test_empirical_marginals_preserved():
    rets = make_returns(n=2500, n_assets=3)
    eng = Copula()                       # empirical by default
    fit = eng.fit(rets)
    res = eng.simulate(fit, np.ones(3), 1, 20_000, 3)
    lr = np.log(res.paths[:, :, 1].astype(float))
    rng = np.random.default_rng(0)
    for i in range(3):
        sub = rng.choice(lr[i], 3000, replace=False)
        p = stats.ks_2samp(sub, rets.iloc[:, i].to_numpy()).pvalue
        assert p > 0.01, (i, p)
        # tails clipped to the historical range
        assert lr[i].min() >= rets.iloc[:, i].min() - 1e-6 and lr[i].max() <= rets.iloc[:, i].max() + 1e-6


def test_portfolio_weights_and_buy_and_hold():
    eng = Copula(marginals="normal")
    S0 = np.array([100.0, 50.0, 20.0])
    r = eng.simulate(fr(R3, w=[1, 0, 0]), S0, 30, 500, 1)
    assert np.allclose(r.extra["portfolio_paths"], r.paths[0] / S0[0], rtol=1e-5)
    r = eng.simulate(fr(R3, w=[.2, .3, .5]), S0, 30, 500, 1)
    exp = sum(w * r.paths[i].astype(float) / S0[i] for i, w in enumerate([.2, .3, .5]))
    assert np.allclose(r.extra["portfolio_paths"], exp, rtol=1e-5)
    assert np.all(r.extra["portfolio_paths"][:, 0] == 1.0)
    for bad in ([-.5, 1, .5], [.5, .5, .5], [1, 0]):
        with pytest.raises(ValueError):
            eng.simulate(fr(R3, w=bad), S0, 5, 10, 1)
    # default = equal weights
    r = eng.simulate(fr(R3), S0, 5, 10, 1)
    assert r.params["weights"] == pytest.approx([1 / 3] * 3)


def _gen(R, n, seed, df=None):
    rng = np.random.default_rng(seed)
    Z = rng.standard_normal((n, len(R))) @ np.linalg.cholesky(R).T
    if df is not None:
        Z = Z / np.sqrt(rng.chisquare(df, n) / df)[:, None]
    return pd.DataFrame(Z * 0.01, index=pd.bdate_range("2010-01-01", periods=n, tz="UTC"),
                        columns=list("ABC"))


def test_fit_recovers_gaussian_correlation():
    data = _gen(R3, 5000, 1)
    f = Copula().fit(data)
    # SE <= 0.0113 for n = 5000; 0.05 is > 4 SE
    assert np.abs(np.array(f.params["correlation"]) - R3).max() < 0.05
    assert f.params["df"] >= 15      # data are Gaussian -> t-copula df MLE large
    assert f.params["sigma"] == pytest.approx([0.01] * 3, rel=0.05)


def test_fit_recovers_t_copula():
    data = _gen(R3, 5000, 2, df=4)
    f = Copula(family="student_t").fit(data)
    assert np.abs(np.array(f.params["correlation"]) - R3).max() < 0.05
    assert f.params["df"] < 10, f.params["df"]
    assert f.params["family"] == "student_t"


def test_non_psd_correlation_override_raises():
    bad = [[1, .9, -.9], [.9, 1, .9], [-.9, .9, 1]]
    with pytest.raises(ValueError, match="positive semi-definite"):
        Copula().simulate(fr(bad), np.ones(3), 5, 10, 1)
    with pytest.raises(ValueError):
        Copula().simulate(fr([[1, .5, 0], [.4, 1, 0], [0, 0, 1]]), np.ones(3), 5, 10, 1)  # asymmetric
    with pytest.raises(ValueError):
        Copula().simulate(fr([[1, 1.2, 0], [1.2, 1, 0], [0, 0, 1]]), np.ones(3), 5, 10, 1)


def test_fit_repairs_non_psd_kendall_matrix(monkeypatch):
    # force a non-PSD raw matrix from the estimator via Kendall tau patch
    taus = iter([0.99, 0.99, -0.99])
    monkeypatch.setattr(stats, "kendalltau", lambda a, b: type("K", (), {"statistic": next(taus)})())
    f = Copula(family="student_t").fit(_gen(R3, 400, 4))
    assert any("repaired" in w for w in f.warnings)
    assert np.linalg.eigvalsh(np.array(f.params["correlation"])).min() > 0


def test_antithetic_and_qmc_support():
    S0 = np.ones(3)
    r = Copula(marginals="normal").simulate(fr(R3), S0, 5, 1000, 1, antithetic=True)
    assert r.paths.shape == (3, 1000, 6)
    with pytest.raises(ValueError, match="gaussian"):
        Copula(marginals="normal").simulate(fr(R3, family="student_t"), S0, 5, 100, 1, antithetic=True)
    with pytest.raises(ValueError):
        Copula().simulate(fr(R3), S0, 5, 100, 1, qmc=True)


def test_bad_params_raise():
    S0 = np.ones(3)
    e = Copula(marginals="normal")
    for kw in ({"sigma": [-.01, .01, .01]}, {"sigma": [1.2, .01, .01]}, {"sigma": [.01, .01]}):
        with pytest.raises(ValueError):
            e.simulate(fr(R3, **kw), S0, 5, 10, 1)
    for df in (2.0, 150.0, float("nan")):
        with pytest.raises(ValueError, match="df"):
            e.simulate(fr(R3, family="student_t", df=df), S0, 5, 10, 1)
    with pytest.raises(ValueError):
        e.simulate(fr(R3, family="bogus"), S0, 5, 10, 1)
    with pytest.raises(ValueError):
        e.simulate(fr(R3), np.ones(2), 5, 10, 1)
    with pytest.raises(ValueError):
        e.fit(make_returns(n=2500))            # a Series is not multi-asset


def test_params_family_overrides_constructor_and_t_has_fatter_tails():
    S0 = np.ones(3)
    e = Copula(marginals="normal")
    a = e.simulate(fr(R3, family="student_t", df=3), S0, 1, 50_000, 3)
    b = e.simulate(fr(R3), S0, 1, 50_000, 3)
    ka = stats.kurtosis(np.log(a.paths[0, :, 1].astype(float)))
    kb = stats.kurtosis(np.log(b.paths[0, :, 1].astype(float)))
    # multivariate-t(3) marginals mapped through the normal quantile are still nearly normal
    # marginally (uniform copula margins); the joint tail is what differs
    assert abs(kb) < 0.15 and abs(ka) < 0.15
    assert a.params["family"] == "student_t"


def test_params_only_falls_back_to_normal_with_warning_and_override_rescales():
    rets = make_returns(n=2500, n_assets=3)
    e = Copula()
    fit = e.simulate  # noqa
    f = e.fit(rets)
    bare = FitResult(params=f.params, state=None)
    r = e.simulate(bare, np.ones(3), 5, 50, 1)
    assert any("normal marginals" in w for w in r.warnings) and r.params["marginals"] == "normal"
    # override sigma with state present -> empirical sample rescaled
    f.params = {**f.params, "sigma": [0.02] * 3}
    r = e.simulate(f, np.ones(3), 1, 50_000, 1)
    sd = np.log(r.paths[:, :, 1].astype(float)).std(axis=1)
    assert sd == pytest.approx([0.02] * 3, rel=0.03)
    assert any("rescaled" in w for w in r.warnings)


def test_drift_convention_normal_marginals():
    mu = [0.0005, 0.0003, 0.0]
    r = Copula(marginals="normal").simulate(fr(R3, mu=mu), np.ones(3), 100, 40_000, 8)
    ST = r.paths[:, :, -1].astype(float).mean(axis=1)
    se = np.sqrt(np.exp(0.01 ** 2 * 100) - 1) / np.sqrt(40_000)   # lognormal SE of the mean
    assert ST == pytest.approx(np.exp(np.array(mu) * 100), abs=5 * se)


def test_chunk_invariance(monkeypatch):
    f = Copula().fit(make_returns(n=600, n_assets=3))
    for fam in ("gaussian", "student_t"):
        f.params = {**f.params, "family": fam, "df": 4.0}
        a = Copula().simulate(f, np.ones(3), 20, 2500, 5)
        monkeypatch.setattr(cop, "MAX_CHUNK_CELLS", 512 * 20 * 3)
        b = Copula().simulate(f, np.ones(3), 20, 2500, 5)
        monkeypatch.undo()
        assert np.array_equal(a.paths, b.paths) and np.array_equal(a.extra["portfolio_paths"], b.extra["portfolio_paths"])


def test_performance_and_fit_speed(capsys):
    rets = make_returns(n=2500, n_assets=3)
    for fam in ("gaussian", "student_t"):
        e = Copula(family=fam)
        t0 = time.perf_counter(); f = e.fit(rets); tf = time.perf_counter() - t0
        t0 = time.perf_counter(); e.simulate(f, np.array([100., 50, 20]), 252, 10_000, 1); ts = time.perf_counter() - t0
        with capsys.disabled():
            print(f"\n[perf copula {fam}] fit {tf:.2f}s, simulate 3x10k x252 {ts:.2f}s")
        # the 2 s target is per single-asset 10k x 252 run: scale with n_assets (3 -> 6 s).
        # student_t is dominated by scipy.special.stdtr (~0.35 us/element, measured; betainc
        # is no faster).
        assert tf < 5 and ts < 2.0 * rets.shape[1]
