"""Parametrised over every engine that exists (registry.available()); new engines are
covered automatically as soon as their module lands."""
import numpy as np
import pytest

from core.types import EngineResult, FitResult
from engine_conformance import make_returns, run_conformance
from engines.registry import _SPECS, available, get_engine

NAMES = available()


@pytest.mark.parametrize("name", NAMES)
def test_engine_conforms(name):
    out = run_conformance(name)
    print(f"{name}: {out['checks']}")


def test_registry_specs_and_errors():
    assert set(_SPECS) == {
        "gbm", "merton", "heston", "garch", "gjr_garch", "egarch", "bootstrap_iid", "bootstrap_block",
        "fhs", "hmm", "copula", "vg", "nig",
    }
    assert "gbm" in available()
    with pytest.raises(KeyError, match="gbm"):
        get_engine("nope")
    for name in _SPECS:
        if name not in available():
            with pytest.raises(NotImplementedError, match="not implemented yet"):
                get_engine(name)


def test_fixture_is_clustered_heavy_tailed():
    r = make_returns()
    assert len(r) == 2500 and r.index.tz is not None
    x = r.to_numpy()
    kurt = np.mean((x - x.mean()) ** 4) / x.var() ** 2
    assert kurt > 3.5                                    # fat tails
    assert np.corrcoef(x[1:] ** 2, x[:-1] ** 2)[0, 1] > 0.05   # vol clustering
    assert make_returns(n_assets=3).shape == (2500, 3)


class _BadEngine:
    """Violates the contract (float64 paths): the harness must catch it."""
    name = "bad"
    param_keys = frozenset({"mu"})
    supports_antithetic = False
    supports_qmc = False
    multi_asset = False
    min_obs = 2

    def fit(self, returns):
        if len(returns) < 2:
            raise ValueError("need >= 2 returns")
        return FitResult(params={"mu": 0.0})

    def simulate(self, fit, S0, horizon, n_paths, seed, antithetic=False, qmc=False, progress=None):
        return EngineResult(paths=np.full((n_paths, horizon + 1), S0, dtype=np.float64), params={})


def test_harness_catches_violations():
    with pytest.raises(AssertionError, match="float32"):
        run_conformance("bad", engine=_BadEngine())
