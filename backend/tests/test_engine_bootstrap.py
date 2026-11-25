"""Known-answer tests for the IID and stationary block bootstrap engines.

Independent anchors: sample moments of the history (numpy/scipy), statsmodels' ACF, and the
geometric-block renewal identity (blocks per path = 1 + Binomial(H-1, p))."""
import time

import numpy as np
import pandas as pd
import pytest
from scipy.stats import kurtosis
from statsmodels.tsa.stattools import acf

import engines.bootstrap as bs
from core.types import FitResult
from engines.bootstrap import BlockBootstrap, IIDBootstrap, stationary_indices
from engines.registry import available

S0 = 100.0


def garch_history(n=4000, seed=3, omega=2e-6, alpha=0.2, beta=0.75):
    """Gaussian GARCH(1,1) with strong clustering (ACF of squares at lag 1 well above 0.2)."""
    rng = np.random.default_rng(seed)
    z = rng.standard_normal(n)
    r = np.empty(n)
    var = omega / (1 - alpha - beta)
    for t in range(n):
        r[t] = np.sqrt(var) * z[t] + 0.0003
        var = omega + alpha * (r[t] - 0.0003) ** 2 + beta * var
    return pd.Series(r, index=pd.bdate_range("2005-01-03", periods=n, tz="UTC"))


@pytest.fixture(scope="module")
def hist():
    h = garch_history()
    assert acf(h.to_numpy() ** 2, nlags=1)[1] > 0.2, "fixture must have strong vol clustering"
    return h


def sim_log_returns(eng, fit, n, h, seed=11, **over):
    f = FitResult(params={**fit.params, **over}, state=fit.state)
    res = eng.simulate(f, S0, h, n, seed)
    return np.diff(np.log(res.paths.astype(np.float64)), axis=1)


def test_registered():
    assert {"bootstrap_iid", "bootstrap_block"} <= set(available())


def test_iid_matches_historical_moments(hist):
    eng = IIDBootstrap()
    fit = eng.fit(hist)
    x = hist.to_numpy()
    r = sim_log_returns(eng, fit, 2000, 100).ravel()
    N = r.size
    # draws are iid from the empirical distribution: mean ~ N(m, s^2/N), var SE = s^2 sqrt((k-1)/N)
    m, v = x.mean(), x.var()  # ddof=0 = variance of the empirical distribution
    assert abs(r.mean() - m) < 3 * np.sqrt(v / N)
    k = kurtosis(x, fisher=False)
    assert abs(r.var() - v) < 3 * v * np.sqrt((k - 1) / N)


def test_iid_no_acf_of_squares(hist):
    eng = IIDBootstrap()
    r = sim_log_returns(eng, eng.fit(hist), 2000, 200).ravel()
    a = acf(r ** 2, nlags=5)[1:]
    assert np.all(np.abs(a) < 3 / np.sqrt(r.size)), a


def test_block_preserves_acf_of_squares(hist):
    x = hist.to_numpy()
    h_acf = acf(x ** 2, nlags=5)[1:]
    assert h_acf[0] > 0.2
    blk, iid = BlockBootstrap(), IIDBootstrap()
    fit = blk.fit(hist)
    r = sim_log_returns(blk, fit, 400, 1000).ravel()
    b_acf = acf(r ** 2, nlags=5)[1:]
    # 0.05 tolerance: stationary-bootstrap ACF is the history ACF attenuated by ~(1-1/L)^k
    # (<= ~0.03 of a 0.3 ACF for L>=10) plus sampling error of ~0.01 over 400k draws.
    assert np.all(np.abs(b_acf - h_acf) < 0.05), (b_acf, h_acf)
    ri = sim_log_returns(iid, iid.fit(hist), 400, 1000).ravel()
    assert np.all(np.abs(acf(ri ** 2, nlags=5)[1:]) < 3 / np.sqrt(ri.size))


def test_auto_block_length_and_diagnostics(hist):
    fit = BlockBootstrap().fit(hist)
    L = fit.params["block_length"]
    assert 2.0 <= L <= 250.0
    assert L > 3.0  # clustered history needs longer blocks than the iid case
    d = fit.history
    x = hist.to_numpy()
    assert d["block_length"] == L and d["n_hist"] == len(x)
    assert d["hist_mean_ann"] == pytest.approx(x.mean() * 252)
    assert d["hist_vol_ann"] == pytest.approx(x.std(ddof=1) * np.sqrt(252))
    assert d["acf_sq_lag1"] == pytest.approx(acf(x ** 2, nlags=1)[1], abs=1e-9)
    assert fit.params["window"] == len(x) and fit.params["mu_adjust"] == "none"
    iid = IIDBootstrap().fit(hist)
    assert "block_length" not in iid.params and iid.history["block_length"] == L


def test_mean_block_length_is_geometric_mean():
    n, H, rows, L = 2000, 2000, 512, 20.0
    idx = stationary_indices(np.random.default_rng(5), rows, H, n, 1.0 / L)
    # a block continues iff idx[t] == idx[t-1]+1 (mod n); a fresh draw mimics that w.p. 1/n
    cont = idx[:, 1:] == (idx[:, :-1] + 1) % n
    blocks = rows + (~cont).sum()           # one block per path start + one per break
    mean_len = rows * H / blocks
    # E[blocks per path] = 1 + (H-1)p, so expected measured length = H/(1+(H-1)/L) ~ 19.8
    expect = H / (1 + (H - 1) / L)
    assert abs(mean_len - expect) / expect < 0.05
    assert abs(mean_len - L) / L < 0.05


def test_deterministic_and_chunk_invariant(hist, monkeypatch):
    for eng in (IIDBootstrap(), BlockBootstrap()):
        fit = eng.fit(hist)
        a = eng.simulate(fit, S0, 50, 1000, 42).paths
        b = eng.simulate(fit, S0, 50, 1000, 42).paths
        big = eng.simulate(fit, S0, 50, 5000, 42).paths
        assert np.array_equal(a, b)
        assert np.array_equal(a, big[:1000])
        assert not np.array_equal(a, eng.simulate(fit, S0, 50, 1000, 43).paths)
        monkeypatch.setattr(bs, "MAX_CHUNK_CELLS", 512 * 50)  # force 512-row chunks
        small = eng.simulate(fit, S0, 50, 1000, 42).paths
        monkeypatch.undo()
        assert np.array_equal(a, small)


def test_mu_adjust_demean(hist):
    eng = IIDBootstrap()
    fit = eng.fit(hist)
    r = sim_log_returns(eng, fit, 2000, 100, mu_adjust="demean").ravel()
    se = hist.to_numpy().std() / np.sqrt(r.size)
    assert abs(r.mean()) < 3 * se
    # default "none" replays the historical drift instead
    r0 = sim_log_returns(eng, fit, 2000, 100).ravel()
    assert abs(r0.mean() - hist.mean()) < 3 * se


def test_mu_adjust_target_arithmetic_drift(hist):
    eng = IIDBootstrap()
    fit = eng.fit(hist)
    x = hist.to_numpy()
    mu = x.mean() + 0.5 * x.var(ddof=1)     # GBM-style arithmetic drift of the history
    # use a short window so the shift is non-trivial
    r = sim_log_returns(eng, fit, 4000, 100, mu_adjust="target", window=500).ravel()
    g = np.exp(r)
    assert abs(np.log(g.mean()) - mu) < 3 * g.std() / np.sqrt(g.size)


def test_param_validation_and_capabilities(hist):
    eng = BlockBootstrap()
    fit = eng.fit(hist)
    assert (eng.supports_antithetic, eng.supports_qmc, eng.min_obs) == (False, False, 250)
    for kw in ({"antithetic": True}, {"qmc": True}):
        with pytest.raises(ValueError):
            eng.simulate(fit, S0, 10, 10, 1, **kw)
    for bad in ({"mu_adjust": "x"}, {"window": 100}, {"block_length": 0.5}, {"block_length": float("nan")}):
        with pytest.raises(ValueError):
            eng.simulate(FitResult(params={**fit.params, **bad}, state=fit.state), S0, 10, 10, 1)
    with pytest.raises(ValueError, match="requires the fitted history"):
        eng.simulate(FitResult(params=fit.params, state=None), S0, 10, 10, 1)
    with pytest.raises(ValueError):
        eng.fit(hist.iloc[:249])
    # window larger than history -> warning, not error
    res = eng.simulate(FitResult(params={**fit.params, "window": 10_000}, state=fit.state), S0, 5, 10, 1)
    assert any("window" in w for w in res.warnings)


def test_performance(hist):
    rng = np.random.default_rng(0)
    long = pd.Series(rng.standard_normal(2500) * 0.012)
    for eng in (IIDBootstrap(), BlockBootstrap()):
        t0 = time.perf_counter()
        fit = eng.fit(long)
        t_fit = time.perf_counter() - t0
        t0 = time.perf_counter()
        eng.simulate(fit, S0, 252, 10_000, 1)
        t_sim = time.perf_counter() - t0
        print(f"{eng.name}: fit {t_fit:.3f}s, simulate 10k x 252 {t_sim:.3f}s")
        assert t_fit < 5 and t_sim < 2
