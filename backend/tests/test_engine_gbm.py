"""Known-answer tests for the GBM engine (contract rev 3)."""
import time

import numpy as np
import pandas as pd
import pytest
from scipy.stats import norm

from core.types import FitResult
from engines.gbm import GBM
from engines.registry import available, get_engine
from engines.summary import summarise

S0, MU, SIG, H = 100.0, 0.0004, 0.012, 252


def fr(mu=MU, sigma=SIG, **extra):
    return FitResult(params={"mu": mu, "sigma": sigma, **extra})


def sim(n, seed=7, mu=MU, sigma=SIG, h=H, **kw):
    return GBM().simulate(fr(mu, sigma), S0, h, n, seed, **kw)


def bs_call(S, K, r, sigma, T):
    d1 = (np.log(S / K) + (r + 0.5 * sigma**2) * T) / (sigma * np.sqrt(T))
    d2 = d1 - sigma * np.sqrt(T)
    return S * norm.cdf(d1) - K * np.exp(-r * T) * norm.cdf(d2)


def test_protocol_attributes():
    g = GBM()
    assert g.name == "gbm" and g.param_keys == frozenset({"mu", "sigma"})
    assert g.supports_antithetic and g.supports_qmc and not g.multi_asset and g.min_obs == 2


def test_mean_known_answer():
    st = sim(200_000).paths[:, -1].astype(np.float64)
    se = st.std(ddof=1) / np.sqrt(st.size)
    assert abs(st.mean() - S0 * np.exp(MU * H)) < 3 * se


def test_log_return_variance():
    st = sim(200_000).paths[:, -1].astype(np.float64)
    v = np.var(np.log(st / S0), ddof=1)
    assert abs(v / (SIG**2 * H) - 1) < 0.03


@pytest.mark.parametrize("mode", ["pseudo", "antithetic", "qmc"])
def test_black_scholes(mode):
    r, sd, K, n = 0.03, 0.2 / np.sqrt(252), 100.0, 2**18
    kw = {"antithetic": mode == "antithetic", "qmc": mode == "qmc"}
    res = GBM().simulate(fr(r / 252, sd), 100.0, 252, n, 11, **kw)
    st = res.paths[:, -1].astype(np.float64)
    mc = np.exp(-r) * np.maximum(st - K, 0).mean()
    bs = bs_call(100.0, K, r, 0.2, 1.0)
    err = abs(mc / bs - 1)
    print(f"BS[{mode}] n={st.size} mc={mc:.4f} bs={bs:.4f} rel_err={err:.5%}")
    assert err < 0.01


def test_fit_recovers():
    rng = np.random.default_rng(3)
    m, s = 0.0003, 0.015
    r = pd.Series(rng.normal(m, s, 20_000))
    f = GBM().fit(r)
    assert isinstance(f, FitResult) and f.state is None
    assert abs(f.params["sigma"] - s) / s < 0.03
    assert abs(f.params["mu"] - (m + s * s / 2)) < 4 * s / np.sqrt(20_000)
    assert f.params["n_obs"] == 20_000


def test_fit_guards():
    with pytest.raises(ValueError, match="need >= 2"):
        GBM().fit(pd.Series([0.01]))
    with pytest.raises(ValueError, match="NaN"):
        GBM().fit(pd.Series([0.01, np.nan, 0.02]))
    with pytest.raises(ValueError, match="single-asset"):
        GBM().fit(pd.DataFrame({"a": [0.1, 0.2], "b": [0.1, 0.2]}))


def test_reproducibility():
    a, b = sim(500, seed=5).paths, sim(500, seed=5).paths
    c = sim(500, seed=6).paths
    assert np.array_equal(a, b)
    assert not np.array_equal(a, c)


def test_shape_dtype_values():
    p = sim(1000).paths
    assert p.dtype == np.float32 and p.shape == (1000, H + 1)
    assert (p[:, 0] == S0).all()
    assert np.isfinite(p).all() and (p > 0).all()


@pytest.mark.parametrize("kw", [{}, {"antithetic": True}, {"qmc": True}])
def test_chunking_does_not_change_paths(monkeypatch, kw):
    import engines.gbm as g
    n = 1024 if kw.get("qmc") else 1700
    a = sim(n, h=50, **kw).paths
    monkeypatch.setattr(g, "MAX_CHUNK_CELLS", 100)       # tiny chunks (floors at one RNG block)
    b = sim(n, h=50, **kw).paths
    assert np.array_equal(a, b)


def test_progress_called():
    calls = []
    sim(3000, h=20, progress=lambda p, s: calls.append((p, s)))
    assert calls and calls[-1][0] == 100.0 and calls[-1][1] == "simulating"
    assert len(calls) <= 51


def test_guards():
    with pytest.raises(ValueError, match="annualised or in percent"):
        sim(10, sigma=20)
    with pytest.raises(ValueError, match="sigma"):
        sim(10, sigma=-0.1)
    with pytest.raises(ValueError, match="unknown"):
        GBM().simulate(fr(0, 0.01, kappa=1), S0, 5, 10, 1)
    with pytest.raises(ValueError, match="missing"):
        GBM().simulate(FitResult(params={"mu": 0.0}), S0, 5, 10, 1)


def test_n_obs_extra_is_tolerated():
    assert sim(10, h=5).paths.shape == (10, 6)
    assert GBM().simulate(fr(n_obs=100), S0, 5, 10, 1).paths.shape == (10, 6)


def test_high_sigma_warning():
    r = sim(50, h=5, sigma=0.2)
    assert any("unusually high" in w and "annualised" in w for w in r.warnings)
    assert not any("unusually high" in w for w in sim(50, h=5).warnings)


def test_analytic_var95_and_p_up():
    n, T = 200_000, H
    p = sim(n).paths
    out = summarise(p, S0)["stats"]
    m, s = (MU - SIG**2 / 2) * T, SIG * np.sqrt(T)
    var_true = 1 - np.exp(m + s * norm.ppf(0.05))
    # SE of an empirical quantile of R: sqrt(a(1-a)/n)/f(q)
    q = np.exp(m + s * norm.ppf(0.05))  # S_T/S0 at the 5% point
    f = norm.pdf(norm.ppf(0.05)) / (s * q)
    se_var = np.sqrt(0.05 * 0.95 / n) / f
    assert abs(out["var95"] - var_true) < 3 * se_var
    pu = norm.cdf(m / s)
    se_pu = np.sqrt(pu * (1 - pu) / n)
    assert abs(out["p_up"] - pu) < 3 * se_pu


def test_registry_gbm():
    assert "gbm" in available()
    assert get_engine("gbm").name == "gbm"


def test_edge_inputs():
    r = sim(1, h=1)
    assert r.paths.shape == (1, 2)
    r = sim(200, sigma=0.0)
    assert np.allclose(r.paths[:, -1], S0 * np.exp(MU * H), rtol=1e-5)


def test_performance():
    t = time.perf_counter()
    r = sim(10_000)
    out = summarise(r.paths, S0, target=110, stop=90)
    dt = time.perf_counter() - t
    print(f"PERF 10k x 252 simulate+summarise: {dt:.3f}s")
    assert dt < 4.0 and out["stats"]["p_touch_target"] is not None
