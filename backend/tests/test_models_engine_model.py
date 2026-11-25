"""EngineModel: conformance (gbm, garch, bootstrap_block, hmm), calibration on a GBM DGP, error paths.

EngineModel is not a ModelName, so the conformance harness (which builds models through
models.registry) is pointed at it by registering "mc:<engine>" in registry._SPECS for the test.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from core.types import FORECAST_QUANTILES, PRICE_COLUMNS
from models import registry
from models.engine_model import EngineModel
from models.evaluate import origin_seed
from model_conformance import make_frame, run_model_conformance


@pytest.fixture()
def registered(monkeypatch):
    for e in ("gbm", "garch", "bootstrap_block", "hmm"):
        monkeypatch.setitem(registry._SPECS, f"mc:{e}", "models.engine_model:EngineModel")


@pytest.mark.parametrize("engine", [
    "gbm", "bootstrap_block", "garch",
    pytest.param("hmm", marks=pytest.mark.slow),
])
def test_conformance(registered, engine):
    res = run_model_conformance(f"mc:{engine}", {"engine": engine})
    assert "lookahead" in res["checks"] and "determinism" in res["checks"]


def _gbm_frame(n: int, seed: int, mu: float = 0.0004, sigma: float = 0.01) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    p = 100.0 * np.exp(np.cumsum(mu - 0.5 * sigma ** 2 + sigma * rng.standard_normal(n)))
    idx = pd.bdate_range("2000-01-03", periods=n, tz="UTC")
    return pd.DataFrame({c: p for c in PRICE_COLUMNS}, index=idx)


def test_calibration_gbm_dgp_cov90():
    """GBM engine on a true GBM series: the 90% band of y_h must cover ~90%.
    h = step = 10 -> 400 NON-overlapping targets, so coverage ~ Binomial(400, 0.9): SE =
    sqrt(.9*.1/400) = 0.015. Band [0.85, 0.95] is +-3.3 SE; fitted-sigma error (~3% from >= 250
    returns) moves true coverage by < 0.5 pp and 2000 samples make the quantile noise negligible."""
    h, n_org, step = 10, 400, 10
    n = 260 + n_org * step + h
    frame = _gbm_frame(n, seed=123)
    lp = np.log(frame["adj_close"].to_numpy())
    hit = 0
    for j in range(n_org):
        i = 259 + j * step
        out = EngineModel("gbm").fit(frame.iloc[: i + 1], 252).predict(h, 2000, origin_seed(7, i))
        y = lp[i + h] - lp[i]
        hit += out.quantiles[0.05][-1] <= y <= out.quantiles[0.95][-1]
    cov = hit / n_org
    assert n_org >= 200 and 0.85 <= cov <= 0.95, cov


def test_known_answer_gbm_median_matches_sample_drift():
    """Median of y_h = h * (mu - sigma^2/2) = h * mean(r) for the sample-drift GBM (project rule);
    SE of the sample median ~ 1.2533 * sigma*sqrt(h) / sqrt(n) with n = 20000."""
    frame = _gbm_frame(800, seed=5)
    r = np.diff(np.log(frame["adj_close"].to_numpy()))
    h, n = 20, 20000
    out = EngineModel("gbm").fit(frame, 252).predict(h, n, 1)
    se = 1.2533 * r.std(ddof=1) * np.sqrt(h) / np.sqrt(n)
    assert abs(out.point[-1] - h * r.mean()) < 5 * se
    assert set(out.quantiles) == set(FORECAST_QUANTILES)


def test_errors_and_properties():
    m = EngineModel("gbm")
    assert m.name == "mc:gbm" and m.min_obs >= 2 and m.uses_features is False
    with pytest.raises(ValueError):
        m.predict(5, 10, 0)                                  # before fit
    with pytest.raises(ValueError):
        EngineModel("gbm").fit(make_frame(m.min_obs - 1), 252)   # short frame
    with pytest.raises(ValueError, match="multi-asset"):
        EngineModel("copula")
    with pytest.raises(KeyError):
        EngineModel("nope")
    f = EngineModel("gbm").fit(make_frame(400), 252)
    with pytest.raises(ValueError):
        f.predict(0, 10, 0)
    out = f.predict(1, 1, 0)                                  # minimal
    assert out.samples.shape == (1, 1) and out.point.shape == (1,)


def test_engine_min_obs_is_rows():
    from engines.registry import get_engine
    for e in ("gbm", "garch", "bootstrap_block"):
        assert EngineModel(e).min_obs == get_engine(e).min_obs + 1


def test_ppy_stamped_for_crypto():
    """garch long-run vol annualises with ppy: the fit must see ppy=365, not the default 252."""
    seen = {}
    m = EngineModel("gbm")
    real = m._engine.fit

    def spy(r):
        seen["ppy"] = r.attrs.get("periods_per_year")
        return real(r)

    m._engine.fit = spy
    m.fit(make_frame(400, ppy=365), 365)
    assert seen["ppy"] == 365
