"""Regression tests for the engines/metrics audit (E1, E2, E5, E7-E10, A3-03, A3-09, A3-10)."""
from __future__ import annotations

import tracemalloc
import warnings

import numpy as np
import pandas as pd
import pytest

from core.types import FitResult
from engines import _util
from engines.bootstrap import IIDBootstrap
from engines.fhs import FHS
from engines.garch import GJRGARCH
from engines.gbm import GBM
from engines.hmm import HMM
from engines.heston import Heston
from engines.rng import Streams
from engines.summary import summarise
from metrics.backtest import pbo_cscv, perf_metrics
from metrics.forecast import crps_normal


def _rets(n=1000, sd=0.03, seed=0, ppy=252):
    s = pd.Series(np.random.default_rng(seed).normal(0.0, sd, n))
    s.attrs["periods_per_year"] = ppy
    return s


# ------------------------------------------------------------------------------- E1
def test_e1_gjr_variance_capped():
    p = {"mu": 0.0, "omega": 1e-5, "alpha": 0.5, "gamma": 0.0, "beta": 0.49, "nu": 3.0,
         "last_var": 0.2, "last_resid": 0.9}
    res = GJRGARCH().simulate(FitResult(params=p), 100.0, 300, 300, seed=1)
    assert float(res.extra["variance_paths"].max()) <= _util.VAR_CAP_DAILY * (1 + 1e-6)
    assert (res.paths > 0).all()
    assert any("cap" in w for w in res.warnings)


def test_e1_fhs_variance_capped():
    z = np.random.default_rng(0).standard_normal(500)
    z[0] = 40.0                                       # one huge standardised shock in the pool
    fit = FitResult(params={"mu": 0.0, "omega": 1e-5, "alpha": 0.3, "gamma": 0.0, "beta": 0.6},
                    state={"z": z, "eps_T": 0.5, "sigma2_T": 1.0})
    res = FHS().simulate(fit, 100.0, 200, 300, seed=2)
    assert float(res.extra["variance_paths"].max()) <= _util.VAR_CAP_DAILY * (1 + 1e-6)
    assert (res.paths > 0).all()


def test_e1_underflow_floored_with_warning():
    warns: list[str] = []
    out = _util.log_paths_to_price(100.0, np.array([[-600.0, 0.0, 0.0]]), warns)
    assert (out > 0).all() and out.dtype == np.float32
    assert _util.UNDERFLOW_WARNING in warns


# ------------------------------------------------------------------------------- E2
def test_e2_bootstrap_history_uses_ppy():
    r = _rets(ppy=365)
    h = IIDBootstrap().fit(r).history
    assert h["hist_vol_ann"] == pytest.approx(r.std(ddof=1) * np.sqrt(365))
    assert h["hist_mean_ann"] == pytest.approx(r.mean() * 365)


def test_e2_gbm_warning_uses_ppy():
    r = _rets(sd=0.2, ppy=365)
    fit = GBM().fit(r)
    res = GBM().simulate(fit, 100.0, 5, 10, seed=0)
    assert any(f"{fit.params['sigma'] * np.sqrt(365):.0%} annualised" in w for w in res.warnings)


def test_e2_garch_heston_siblings_use_ppy():
    r = _rets(n=1500, sd=0.02, ppy=365)
    h = GJRGARCH().fit(r).history
    assert h["long_run_vol_annualised"] == pytest.approx(h["long_run_vol_daily"] * np.sqrt(365))
    hh = Heston().fit(r).history
    assert hh["long_run_vol_ann"] == pytest.approx(hh["long_run_vol_ann_252"] * np.sqrt(365 / 252))


# ------------------------------------------------------------------------------- E5 / A3-09
def _pm(r, ppy=252):
    r = np.asarray(r, dtype=float)
    z = np.zeros_like(r)
    return perf_metrics(r, r, z, np.ones_like(r), None, ppy)


def test_e5_cagr_none_on_short_sample():
    with pytest.warns(UserWarning, match="CAGR"):
        m = _pm([0.5])
    assert m["cagr"] is None


def test_a309_cagr_overflow_is_none_not_crash():
    with pytest.warns(UserWarning):
        m = _pm([50.0] * 25)         # +5000% per bar for 25 bars
    assert m["cagr"] is None


def test_e5_cagr_normal_sample_unchanged():
    m = _pm([0.01] * 252)
    assert m["cagr"] == pytest.approx(1.01 ** 252 - 1)


# ------------------------------------------------------------------------------- E7
def test_e7_fan_and_var_use_same_sample():
    rng = np.random.default_rng(0)
    n = 30_000
    paths = np.empty((n, 3), dtype=np.float32)
    paths[:, 0] = 100.0
    paths[:, 1:] = 100.0 * np.exp(rng.normal(0, 0.1, (n, 2)).cumsum(axis=1))
    out = summarise(paths, 100.0, display_paths=5)
    implied_loss = 1.0 - out["quantiles"]["p05"][-1] / 100.0
    assert implied_loss == pytest.approx(out["stats"]["var95"], abs=1e-6)


# ------------------------------------------------------------------------------- E8
@pytest.mark.parametrize("kw", [{"antithetic": True}, {"qmc": True}])
def test_e8_se_approximation_warning(kw):
    _, warns, _ = Streams(1).normal_chunks("z", 64, 4, **kw)
    assert any("standard error" in w for w in warns)
    _, warns, _ = Streams(1).normal_chunks("z", 64, 4)
    assert not any("standard error" in w for w in warns)


# ------------------------------------------------------------------------------- E9
@pytest.mark.parametrize("eng", [Heston(), HMM()])
def test_e9_constant_history_warns(eng):
    s = pd.Series(np.zeros(1000))
    fit = eng.fit(s)
    assert any("constant" in w for w in fit.warnings)


# ------------------------------------------------------------------------------- E10
def test_e10_crps_sigma_zero_is_absolute_error():
    assert crps_normal(0.0, 0.0, 0.3) == pytest.approx(0.3)
    assert np.isfinite(crps_normal(np.zeros(2), np.array([0.0, 1.0]), np.array([1.0, 0.0]))).all()


def test_e10_bar_return_below_minus_one_clipped():
    r = np.array([0.01] * 30 + [-1.5] + [0.01] * 5)
    with pytest.warns(UserWarning, match="below -100%"):
        m = _pm(r)
    assert m["max_drawdown"] <= 1.0 and m["net_return"] >= -1.0


# ------------------------------------------------------------------------------- A3-03 / A3-10
def test_a303_pbo_memory_bounded_and_result_stable():
    rng = np.random.default_rng(0)
    M = rng.normal(0, 0.01, (800, 400))
    tracemalloc.start()
    pbo, logits = pbo_cscv(M)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert logits.shape == (12870,)
    assert peak < 150e6          # the unchunked version peaks above 400 MB at N=400
    assert 0.0 <= pbo <= 1.0


def test_a303_pbo_chunking_bit_identical(monkeypatch):
    import metrics.backtest as mb
    rng = np.random.default_rng(1)
    M = np.round(rng.normal(0, 0.01, (640, 30)), 3)       # rounding creates ties
    a = pbo_cscv(M)
    monkeypatch.setattr(mb, "PBO_CHUNK", 10**9)
    b = pbo_cscv(M)
    assert a[0] == b[0] and np.array_equal(a[1], b[1])


def test_a310_pbo_short_blocks_warn():
    M = np.random.default_rng(0).normal(0, 0.01, (40, 3))
    with pytest.warns(UserWarning, match="rows"):
        pbo_cscv(M)
    M2 = np.random.default_rng(0).normal(0, 0.01, (16 * 25, 3))
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        pbo_cscv(M2)
