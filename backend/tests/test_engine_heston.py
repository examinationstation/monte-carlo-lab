"""Known-answer tests for the Heston engine (QE scheme).

Scaling of annualised -> daily parameters (T in years, 252 days/year):
    kappa_d = kappa_a/252, theta_d = theta_a/252, v0_d = v0_a/252, mu_d = r/252,
    xi_d = xi_a/252 (dv_d = dv_a/252 and dW_year = sqrt(1/252) Z_day give noise
    xi_a sqrt(252 v_d) sqrt(1/252) / 252 = (xi_a/252) sqrt(v_d)), rho unchanged.
Anchor: semi-analytic Heston call (Heston 1993; Albrecher et al. "little trap" CF; Gil-Pelaez
integration via scipy.integrate.quad), implemented here independently of the engine.
"""
import numpy as np
import pandas as pd
import pytest
from scipy.integrate import quad

from core.types import FitResult
from engines.heston import FELLER_WARNING, Heston
from engines.registry import available

S0, R, T_DAYS = 100.0, 0.03, 252
KAPPA_A, THETA_A, XI_A, RHO, V0_A = 2.0, 0.04, 0.3, -0.7, 0.04
PARAMS = {
    "mu": R / 252, "kappa": KAPPA_A / 252, "theta": THETA_A / 252,
    "xi": XI_A / 252, "rho": RHO, "v0": V0_A / 252,
}
N = 2 ** 17


def heston_call(S, K, r, T, kappa, theta, xi, rho, v0):
    """European call, annualised parameters, little-trap characteristic function."""
    def phi(u):
        iu = 1j * u
        b = kappa - rho * xi * iu
        d = np.sqrt(b * b + xi * xi * (iu + u * u))
        g = (b - d) / (b + d)
        edt = np.exp(-d * T)
        C = r * iu * T + kappa * theta / xi**2 * ((b - d) * T - 2 * np.log((1 - g * edt) / (1 - g)))
        D = (b - d) / xi**2 * (1 - edt) / (1 - g * edt)
        return np.exp(C + D * v0 + iu * np.log(S))

    f0 = phi(-1j)

    def integrand(u, j):
        w = phi(u - 1j) / f0 if j == 1 else phi(u)
        return (np.exp(-1j * u * np.log(K)) * w / (1j * u)).real

    P = [0.5 + quad(integrand, 1e-10, 200, args=(j,), limit=500)[0] / np.pi for j in (1, 2)]
    return S * P[0] - K * np.exp(-r * T) * P[1]


@pytest.fixture(scope="module")
def big():
    res = Heston(substeps=2).simulate(FitResult(params=dict(PARAMS)), S0, T_DAYS, N, 11)
    return res


def mc_call(res, K):
    pay = np.maximum(res.paths[:, -1].astype(np.float64) - K, 0.0) * np.exp(-R)
    return pay.mean(), pay.std(ddof=1) / np.sqrt(pay.size)


def test_protocol():
    h = Heston()
    assert h.name == "heston" and h.param_keys == frozenset({"mu", "kappa", "theta", "xi", "rho", "v0"})
    assert h.supports_antithetic and not h.supports_qmc and not h.multi_asset and h.min_obs == 500
    assert "heston" in available()


@pytest.mark.parametrize("K,tol", [(100.0, 0.02), (110.0, 0.03)])
def test_call_price_vs_semi_analytic(big, K, tol):
    ref = heston_call(S0, K, R, 1.0, KAPPA_A, THETA_A, XI_A, RHO, V0_A)
    mc, se = mc_call(big, K)
    assert abs(mc / ref - 1) < tol, f"K={K}: mc={mc:.4f} (se {se:.4f}) analytic={ref:.4f}"


def test_terminal_mean_martingale(big):
    st = big.paths[:, -1].astype(np.float64)
    se = st.std(ddof=1) / np.sqrt(st.size)
    assert abs(st.mean() - S0 * np.exp(PARAMS["mu"] * T_DAYS)) < 3 * se


@pytest.mark.parametrize("t", [21, 126, 252])
def test_variance_mean_analytic(big, t):
    v = big.extra["variance_paths"][:, t].astype(np.float64)
    assert v.min() >= 0
    th, k, v0 = PARAMS["theta"], PARAMS["kappa"], PARAMS["v0"]
    exact = th + (v0 - th) * np.exp(-k * t)
    se = v.std(ddof=1) / np.sqrt(v.size)
    assert abs(v.mean() - exact) < 3 * se, (v.mean(), exact, se)


def test_feller_violated_nonnegative_and_warns():
    p = dict(PARAMS, xi=0.06, kappa=0.01, theta=1e-4, v0=1e-4)   # 2*k*th = 2e-6 < xi^2 = 3.6e-3
    assert 2 * p["kappa"] * p["theta"] < p["xi"] ** 2
    res = Heston().simulate(FitResult(params=p), S0, 100, 4000, 3)
    v = res.extra["variance_paths"]
    assert np.isfinite(v).all() and (v >= 0).all() and np.isfinite(res.paths).all()
    assert FELLER_WARNING in res.warnings
    assert (v == 0).any()    # variance really touches 0


def test_small_xi_approaches_gbm():
    th = 1.44e-4
    p = dict(mu=0.0003, kappa=0.02, theta=th, xi=1e-6, rho=-0.5, v0=th)
    res = Heston(substeps=1).simulate(FitResult(params=p), S0, 252, 20000, 5)
    lr = np.log(res.paths[:, -1].astype(np.float64) / S0)
    assert abs(lr.std(ddof=1) / np.sqrt(th * 252) - 1) < 0.03


def test_antithetic_and_qmc_flags():
    fit = FitResult(params=dict(PARAMS))
    r = Heston().simulate(fit, S0, 10, 1000, 1, antithetic=True)
    assert r.paths.shape == (1000, 11)
    with pytest.raises(ValueError):
        Heston().simulate(fit, S0, 10, 100, 1, qmc=True)


@pytest.mark.parametrize("bad", [
    {"kappa": 0.0}, {"theta": 0.0}, {"xi": -1e-3}, {"rho": 1.0}, {"rho": -1.0}, {"v0": -1e-6},
    {"theta": 0.25}, {"kappa": float("nan")},
])
def test_invalid_params(bad):
    with pytest.raises(ValueError):
        Heston().simulate(FitResult(params=dict(PARAMS, **bad)), S0, 5, 10, 1)


def test_missing_and_unknown_params():
    p = dict(PARAMS)
    p.pop("xi")
    with pytest.raises(ValueError):
        Heston().simulate(FitResult(params=p), S0, 5, 10, 1)
    with pytest.raises(ValueError):
        Heston().simulate(FitResult(params=dict(PARAMS, bogus=1.0)), S0, 5, 10, 1)


def test_fit_on_synthetic_returns():
    from engine_conformance import make_returns
    r = make_returns()
    f = Heston().fit(r)
    assert set(Heston.param_keys) <= set(f.params)
    assert any("approximate" in w for w in f.warnings)
    assert 0.5 * f.params["theta"] ** 0.5 < 0.05 and f.params["theta"] ** 0.5 < 0.03
    for k in ("feller_ok", "half_life_days", "long_run_vol_ann_252", "clipped"):
        assert k in f.history
    # long-run daily vol should be near the generating ~1.2%
    assert abs(np.sqrt(f.params["theta"]) / 0.012 - 1) < 0.35
    with pytest.raises(ValueError):
        Heston().fit(r.iloc[:499])
    with pytest.raises(ValueError):
        Heston().fit(pd.DataFrame({"a": r, "b": r}))


def test_determinism_and_progress():
    calls = []
    fit = FitResult(params=dict(PARAMS))
    a = Heston(substeps=1).simulate(fit, S0, 30, 3000, 4, progress=lambda p, s: calls.append(p))
    assert calls and calls[-1] == pytest.approx(100.0)
    b = Heston(substeps=1).simulate(fit, S0, 30, 3000, 4)
    assert np.array_equal(a.paths, b.paths)
