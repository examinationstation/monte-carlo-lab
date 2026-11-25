"""Parametrised over every model that exists (registry.available()); new models are covered
automatically as soon as their module lands."""
import numpy as np
import pytest

from core.types import ForecastOut
from model_conformance import make_frame, run_model_conformance
from models import registry
from models.registry import available

NAMES = available()


@pytest.mark.parametrize("name", NAMES)
def test_model_conforms(name):
    out = run_model_conformance(name)
    print(f"{name}: {out['checks']}")


def test_frame_fixture_is_realistic():
    f = make_frame()
    assert len(f) == 1500 and f.index.tz is not None
    assert (f["high"] >= f[["open", "close"]].max(axis=1)).all()
    assert (f["low"] <= f[["open", "close"]].min(axis=1)).all()
    assert (f["volume"] > 0).all()
    assert make_frame(100, ppy=365).index.freqstr == "D"


# --- the harness itself must catch violations -------------------------------------------------
class _Base:
    name = "bad_x"
    min_obs = 30
    uses_features = False

    def __init__(self):
        self._fitted = False

    def fit(self, frame, ppy):
        if len(frame) < self.min_obs:
            raise ValueError("need >= 30 observations")
        self._r = np.diff(np.log(frame["adj_close"].to_numpy()))
        self._fitted = True
        return self

    def predict(self, horizon, n_samples, seed):
        if not self._fitted:
            raise ValueError("not fitted")
        from models._common import forecast_from_samples, normal_path_samples
        rng = np.random.default_rng(seed)
        s = normal_path_samples(0.0, self._r.std(), horizon, n_samples, rng)
        return self._make(s, horizon)

    def _make(self, s, horizon):
        from models._common import forecast_from_samples
        return forecast_from_samples(self.name, s, point="median")


class _Float32(_Base):
    def _make(self, s, horizon):
        out = super()._make(s, horizon)
        out.samples = out.samples.astype(np.float32)
        return out


class _BadQuantile(_Base):
    def _make(self, s, horizon):
        out = super()._make(s, horizon)
        out.quantiles[0.95] = out.quantiles[0.95] + 5 * s.std()      # inconsistent with samples
        return out


class _Cheat(_Base):
    """Peeks at the future through the numpy buffer a sliced frame is a view of."""

    def fit(self, frame, ppy):
        super().fit(frame, ppy)
        a = frame["adj_close"].to_numpy()
        base = a.base
        col = list(frame.columns).index("adj_close")
        full = base[col] if base is not None and base.ndim == 2 else a
        i = len(frame) - 1                    # frame is frame_full.iloc[:i+1] (same start)
        self._fut = np.log(full[i + 1:i + 6] / full[i])
        return self

    def predict(self, horizon, n_samples, seed):
        if not self._fitted:
            raise ValueError('not fitted')
        rng = np.random.default_rng(seed)
        fut = np.zeros(horizon)
        m = min(horizon, len(self._fut))
        fut[:m] = self._fut[:m]
        s = fut[None, :] + 1e-4 * rng.standard_normal((n_samples, horizon))
        return self._make(s, horizon)

class _NoRaiseBeforeFit(_Base):
    def predict(self, horizon, n_samples, seed):
        self._fitted = True
        self._r = np.array([0.01, -0.01])
        return super().predict(horizon, n_samples, seed)


def _register(monkeypatch, cls):
    monkeypatch.setitem(registry._SPECS, "bad_x", f"test_model_conformance:{cls.__name__}")


def test_harness_passes_a_good_model(monkeypatch):
    _register(monkeypatch, _Base)
    assert "lookahead" in run_model_conformance("bad_x")["checks"]


@pytest.mark.parametrize("cls,msg", [
    (_Float32, "float64"), (_BadQuantile, "quantile inconsistent"),
    (_Cheat, "LOOKAHEAD"), (_NoRaiseBeforeFit, "before fit"),
])
def test_harness_catches_violations(monkeypatch, cls, msg):
    _register(monkeypatch, cls)
    with pytest.raises(AssertionError, match=msg):
        run_model_conformance("bad_x")
