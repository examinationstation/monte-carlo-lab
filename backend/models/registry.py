"""Declarative model registry. Imports are lazy so a missing/broken model only affects itself.

Only this file lists models; adding one is a single line in `_SPECS` ("module:Class").
Mirrors engines/registry.py. The map is wave3.json's "registry".
"""
from __future__ import annotations

import importlib
from functools import lru_cache
from typing import Any

from core.types import Model

_SPECS: dict[str, str] = {
    "random_walk": "models.baselines:RandomWalk",
    "drift": "models.baselines:Drift",
    "hist_mean": "models.baselines:HistMean",
    "arima": "models.classical:ARIMAModel",
    "ets": "models.classical:ETSModel",
    "garch_vol": "models.volmodels:GarchVol",
    "bayes_drift": "models.volmodels:BayesDrift",
    "hybrid_mc": "models.volmodels:HybridMC",
    "quantile_reg": "models.ml:QuantileReg",
    "lightgbm": "models.ml:LightGBMQuantile",
    "random_forest": "models.ml:RandomForestQuantile",
    "ensemble": "models.ensemble:Ensemble",
    "lstm": "models.deep:LSTM",
    "gru": "models.deep:GRU",
    "tft_lite": "models.deep:TFTLite",
}

# Shown by describe() when the class cannot be imported (otherwise the class's own
# `description` attribute / docstring is used).
_DESCRIPTIONS: dict[str, str] = {
    "random_walk": "Zero-drift random walk with recent-window volatility (the baseline to beat).",
    "drift": "Random walk with the recent-window sample drift and volatility.",
    "hist_mean": "Random walk with the full-history mean and expanding standard deviation.",
    "arima": "ARIMA on daily log returns, order chosen on the train window.",
    "ets": "Exponential smoothing on daily log returns.",
    "garch_vol": "GARCH-family conditional volatility with a sample-drift mean.",
    "bayes_drift": "Bayesian shrunk drift with posterior-predictive uncertainty.",
    "hybrid_mc": "GARCH volatility plus a bootstrap Monte Carlo hybrid.",
    "quantile_reg": "Linear quantile regression of y_k on technical features.",
    "lightgbm": "LightGBM quantile regression on technical features.",
    "random_forest": "Random forest quantile forecast on technical features.",
    "ensemble": "Combination of the other models' samples.",
    "lstm": "LSTM sequence model (deep, optional dependency).",
    "gru": "GRU sequence model (deep, optional dependency).",
    "tft_lite": "Small Temporal-Fusion-style transformer (deep, optional dependency).",
}


def _load_class(name: str):
    """Import and return the model class, or raise NotImplementedError."""
    module, _, cls = _SPECS[name].partition(":")
    try:
        mod = importlib.import_module(module)
    except ModuleNotFoundError as exc:
        if exc.name == module:
            raise NotImplementedError(f"model {name} not implemented yet") from exc
        raise NotImplementedError(f"model {name} not implemented yet (import failed: {exc})") from exc
    except ImportError as exc:
        raise NotImplementedError(f"model {name} not implemented yet (import failed: {exc})") from exc
    try:
        return getattr(mod, cls)
    except AttributeError as exc:
        raise NotImplementedError(f"model {name} not implemented yet") from exc


def get_model(name: str, **options: Any) -> Model:
    """Instantiate model `name` with constructor `options`.

    KeyError: unknown name. NotImplementedError: known name whose module/class is not there yet."""
    if name not in _SPECS:
        raise KeyError(f"unknown model {name!r}; known models: {list(_SPECS)}")
    return _load_class(name)(**options)


@lru_cache(maxsize=1)
def _available() -> tuple[str, ...]:
    ok = []
    for name in _SPECS:
        try:
            _load_class(name)
        except NotImplementedError:
            continue
        ok.append(name)
    return tuple(ok)


def available() -> list[str]:
    """Names (in _SPECS order) whose module imports and whose class exists. Cached."""
    return list(_available())


available.cache_clear = _available.cache_clear  # type: ignore[attr-defined]


def names() -> list[str]:
    """All declared model names (available or not), in _SPECS order."""
    return list(_SPECS)


def describe(name: str) -> dict[str, Any]:
    """{name, available, uses_features, min_obs, description}. For a model that is not available
    uses_features and min_obs are None. KeyError for an unknown name."""
    if name not in _SPECS:
        raise KeyError(f"unknown model {name!r}; known models: {list(_SPECS)}")
    try:
        cls = _load_class(name)
    except NotImplementedError:
        return {"name": name, "available": False, "uses_features": None, "min_obs": None,
                "description": _DESCRIPTIONS.get(name, "")}
    try:
        inst = cls()
    except Exception:                      # constructor needs arguments: fall back to class attrs
        inst = cls
    doc = (getattr(cls, "description", None) or (cls.__doc__ or "").strip().split("\n")[0]
           or _DESCRIPTIONS.get(name, ""))
    return {"name": name, "available": True,
            "uses_features": bool(getattr(inst, "uses_features", False)),
            "min_obs": int(getattr(inst, "min_obs", 0)) or None,
            "description": str(doc)}
