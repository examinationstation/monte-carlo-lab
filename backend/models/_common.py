"""Shared helpers for every forecasting model (contract rev 4, see core/types.py).

Target: y_k = log(adj_close[t+k] / adj_close[t]), k = 1..h, t = LAST row of the frame given to fit.

Helpers
-------
target_paths(adj_close, horizon)        realised y_k per origin row, (T, h), NaN beyond the end
log_returns(frame)                      daily log returns of adj_close (first NaN dropped)
validate_frame(frame, min_obs, name)    ValueError("need >= N observations") + sanity checks
forecast_from_samples(model, samples, point="median", notes=None) -> ForecastOut
normal_path_samples / student_t_path_samples
                                        cumulative sums of independent steps, (n, h) float64
check_fitted(self)                      ValueError if predict is called before fit
ReturnsModel                            optional base class: fit() validates and hands log
                                        returns to `_fit`, predict() validates and calls `_predict`

Convention for check_fitted: a model is fitted iff `self._fitted` is truthy; fit() must set it
LAST (after everything that can raise).
"""
from __future__ import annotations

import contextlib
import contextvars
from typing import Any, Callable, Optional

import numpy as np
import pandas as pd

from core.types import FORECAST_QUANTILES, ForecastOut

# Ambient cancel hook: rolling_origin(cancel=...) installs it, long fits (deep models, per epoch)
# and nested rolling_origin calls (ensemble calibration) poll it. Raises backtest.Cancelled.
_CANCEL: contextvars.ContextVar[Optional[Callable[[], bool]]] = contextvars.ContextVar("model_cancel", default=None)


def check_cancel() -> None:
    fn = _CANCEL.get()
    if fn is not None and fn():
        from backtest import Cancelled
        raise Cancelled("cancelled")


@contextlib.contextmanager
def cancel_hook(fn: Optional[Callable[[], bool]]):
    """Install `fn` as the ambient cancel hook (None keeps an already installed one)."""
    if fn is None:
        yield
        return
    tok = _CANCEL.set(fn)
    try:
        yield
    finally:
        _CANCEL.reset(tok)
from core.types import log_returns as _price_log_returns


# --------------------------------------------------------------------------- targets / returns
def target_paths(adj_close, horizon: int) -> np.ndarray:
    """Realised cumulative log returns per origin row.

    out[t, k-1] = log(p[t+k] / p[t]) for k = 1..horizon; NaN where t+k is beyond the end (or a
    price is NaN). Shape (T, horizon) float64. `adj_close` is a Series/array of prices.
    """
    if int(horizon) < 1:
        raise ValueError("horizon must be >= 1")
    h = int(horizon)
    p = np.asarray(adj_close, dtype=float)
    if p.ndim != 1:
        raise ValueError("adj_close must be 1-D")
    with np.errstate(invalid="ignore", divide="ignore"):
        lp = np.log(np.where(p > 0, p, np.nan))
    T = len(lp)
    out = np.full((T, h), np.nan)
    for k in range(1, h + 1):
        if T > k:
            out[: T - k, k - 1] = lp[k:] - lp[: T - k]
    return out


def log_returns(frame: pd.DataFrame | pd.Series) -> pd.Series:
    """Daily log returns of `adj_close` (first NaN dropped). Rejects non-positive prices."""
    prices = frame["adj_close"] if isinstance(frame, pd.DataFrame) else frame
    return _price_log_returns(prices)


def validate_frame(frame: pd.DataFrame, min_obs: int, name: str = "model") -> np.ndarray:
    """Return adj_close as float64 after checking length (>= min_obs rows) and positivity."""
    if not isinstance(frame, pd.DataFrame) or "adj_close" not in frame.columns:
        raise ValueError(f"{name}: fit needs a price frame with an 'adj_close' column")
    if len(frame) < min_obs:
        raise ValueError(f"{name}: need >= {min_obs} observations, got {len(frame)}")
    p = frame["adj_close"].to_numpy(dtype=float)
    if not np.isfinite(p).all() or (p <= 0).any():
        raise ValueError(f"{name}: adj_close must be finite and > 0")
    return p


def check_fitted(self) -> None:
    """Raise ValueError if `self._fitted` is not truthy (predict before fit)."""
    if not getattr(self, "_fitted", False):
        raise ValueError(f"{getattr(self, 'name', type(self).__name__)}: predict called before fit")


def check_predict_args(horizon: int, n_samples: int) -> tuple[int, int]:
    h, n = int(horizon), int(n_samples)
    if h < 1:
        raise ValueError("horizon must be >= 1")
    if n < 2:
        raise ValueError("n_samples must be >= 2")
    return h, n


# --------------------------------------------------------------------------- JSON safety
def json_safe(obj: Any) -> Any:
    """Recursively convert numpy scalars/arrays/NaN to JSON-safe python (NaN/inf -> None)."""
    if isinstance(obj, dict):
        return {str(k): json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [json_safe(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return json_safe(obj.tolist())
    if isinstance(obj, (np.floating, float)):
        v = float(obj)
        return v if np.isfinite(v) else None
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    return obj


# --------------------------------------------------------------------------- forecast building
def forecast_from_samples(model, samples: np.ndarray, point="median", notes: dict | None = None,
                          warnings: list[str] | None = None) -> ForecastOut:
    """Build a ForecastOut whose quantiles are EXACT empirical quantiles of `samples`.

    model:   the model name (str) or an object with `.name`.
    samples: (n, h) cumulative log returns; must be finite. Stored as float64 C-contiguous.
    point:   "median" (default) | "mean" | an (h,) array supplied by the model (e.g. a closed-form
             median). notes["point"] is set to "median"/"mean" accordingly ("median" if an array is
             given and notes has no "point" entry; the caller should set it truthfully).
    Quantile keys are the exact floats of FORECAST_QUANTILES.
    """
    s = np.ascontiguousarray(samples, dtype=np.float64)
    if s.ndim != 2 or s.shape[0] < 2:
        raise ValueError("samples must be (n_samples >= 2, horizon)")
    if not np.isfinite(s).all():
        raise ValueError("samples contain non-finite values")
    qs = np.quantile(s, FORECAST_QUANTILES, axis=0)            # (5, h)
    quantiles = {q: np.ascontiguousarray(qs[i], dtype=np.float64) for i, q in enumerate(FORECAST_QUANTILES)}
    notes = dict(notes or {})
    if isinstance(point, str):
        if point == "median":
            pt = quantiles[0.5].copy()
        elif point == "mean":
            pt = s.mean(axis=0)
        else:
            raise ValueError("point must be 'median', 'mean' or an array")
        notes["point"] = point
    else:
        pt = np.asarray(point, dtype=np.float64).copy()
        if pt.shape != (s.shape[1],):
            raise ValueError("point array must have shape (horizon,)")
        notes.setdefault("point", "median")
    name = model if isinstance(model, str) else getattr(model, "name", str(model))
    return ForecastOut(model=name, point=pt, quantiles=quantiles, samples=s,
                       warnings=list(warnings or []), notes=json_safe(notes))


def _step_param(x, h: int, what: str) -> np.ndarray:
    a = np.asarray(x, dtype=float)
    if a.ndim == 0:
        return np.full(h, float(a))
    if a.shape != (h,):
        raise ValueError(f"{what} must be a scalar or shape ({h},), got {a.shape}")
    return a


def normal_path_samples(mu_daily, sigma_daily, horizon: int, n: int, rng: np.random.Generator) -> np.ndarray:
    """Cumulative sums of independent N(mu_k, sigma_k^2) daily steps -> (n, horizon) float64.

    mu_daily / sigma_daily: scalar or (horizon,) (per-step values). y_k = sum_{j<=k} step_j."""
    h = int(horizon)
    mu = _step_param(mu_daily, h, "mu_daily")
    sd = _step_param(sigma_daily, h, "sigma_daily")
    if (sd < 0).any() or not np.isfinite(sd).all() or not np.isfinite(mu).all():
        raise ValueError("sigma_daily must be finite and >= 0, mu_daily finite")
    steps = mu[None, :] + sd[None, :] * rng.standard_normal((int(n), h))
    return np.cumsum(steps, axis=1)


def student_t_path_samples(mu_daily, sigma_daily, horizon: int, n: int, rng: np.random.Generator,
                           df: float = 5.0) -> np.ndarray:
    """Like normal_path_samples but steps are Student-t(df) rescaled to UNIT variance
    (z = t * sqrt((df-2)/df)), so sigma_daily is the step standard deviation. Needs df > 2."""
    if df <= 2.0:
        raise ValueError("df must be > 2 for a finite variance")
    h = int(horizon)
    mu = _step_param(mu_daily, h, "mu_daily")
    sd = _step_param(sigma_daily, h, "sigma_daily")
    if (sd < 0).any() or not np.isfinite(sd).all() or not np.isfinite(mu).all():
        raise ValueError("sigma_daily must be finite and >= 0, mu_daily finite")
    z = rng.standard_t(df, size=(int(n), h)) * np.sqrt((df - 2.0) / df)
    return np.cumsum(mu[None, :] + sd[None, :] * z, axis=1)


# --------------------------------------------------------------------------- optional base class
class ReturnsModel:
    """Base for models that need only the daily log returns of the train window.

    Subclass sets `name`, `min_obs`, `uses_features = False`, implements
    `_fit(returns: np.ndarray, ppy: int) -> None` (must set its own state) and
    `_predict(horizon, n_samples, rng) -> ForecastOut`. fit() validates the frame, and sets
    `self._fitted` last. Nothing about the frame is kept except what `_fit` stores."""

    name: str = "model"
    min_obs: int = 30
    uses_features: bool = False

    def fit(self, frame: pd.DataFrame, ppy: int):
        p = validate_frame(frame, self.min_obs, self.name)
        self._fitted = False
        self.ppy = int(ppy)
        self.n_rows_ = len(p)
        self._fit(np.diff(np.log(p)), self.ppy)
        self._fitted = True
        return self

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        check_fitted(self)
        h, n = check_predict_args(horizon, n_samples)
        return self._predict(h, n, np.random.default_rng(seed))

    def _fit(self, returns: np.ndarray, ppy: int) -> None:  # pragma: no cover - abstract
        raise NotImplementedError

    def _predict(self, horizon: int, n_samples: int, rng: np.random.Generator) -> ForecastOut:  # pragma: no cover
        raise NotImplementedError
