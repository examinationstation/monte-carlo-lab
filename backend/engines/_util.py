"""Helpers shared by engines."""
from __future__ import annotations

from typing import Any, Iterable

import numpy as np
import pandas as pd

_FMAX = float(np.finfo(np.float32).max)
_FTINY = float(np.finfo(np.float32).tiny)
OVERFLOW_WARNING = "prices exceeded float32 range and were clipped"
UNDERFLOW_WARNING = "prices fell below the float32 range and were floored at the smallest positive value"
VAR_CAP_DAILY = 4.0           # cap on conditional variance (daily sd 200%), as EGARCH caps ln var at ln 4
VAR_CAP_WARNING = ("conditional variance hit the cap (daily sd 200%) on some paths; "
                   "the volatility recursion exploded, treat tail results with care")


CONSTANT_WARNING = ("history is constant or nearly constant (daily std below 1e-8): the fitted "
                    "parameters are clipped or degenerate and carry no information")
CONSTANT_STD = 1e-8


def is_near_constant(r: np.ndarray) -> bool:
    return bool(np.std(r) < CONSTANT_STD)


def ppy_from_fit(fit: Any) -> int:
    """Periods per year recorded by fit() in history (default 252 when absent)."""
    h = getattr(fit, "history", None) or {}
    try:
        return int(h.get("periods_per_year", 252))
    except (TypeError, ValueError):
        return 252


def check_returns(returns: pd.Series | pd.DataFrame | np.ndarray, min_obs: int) -> np.ndarray:
    """Validate DAILY LOG returns and return them as a float64 array (1-D for a Series,
    2-D for a DataFrame). Raises ValueError on NaN/inf or fewer than `min_obs` rows."""
    arr = np.asarray(returns, dtype=float)
    if arr.ndim not in (1, 2):
        raise ValueError("returns must be a Series or a DataFrame")
    if arr.shape[0] < min_obs:
        raise ValueError(f"need >= {min_obs} returns, got {arr.shape[0]}")
    if not np.isfinite(arr).all():
        raise ValueError("returns contain NaN or inf; clean the data first")
    return arr


def log_paths_to_price(
    S0: float, log_increments_chunk: np.ndarray, warnings: list[str] | None = None
) -> np.ndarray:
    """Per-step log increments (rows, cols) -> float32 prices at steps 1..cols (rows, cols).

    S_t = S0 * exp(cumsum(increments)). The caller writes column 0 (= S0) itself. Prices above
    the float32 range are clipped and OVERFLOW_WARNING is appended once to `warnings`."""
    lp = np.cumsum(log_increments_chunk, axis=1, dtype=np.float64)
    lp += np.log(float(S0))
    np.exp(lp, out=lp)
    if lp.max() > _FMAX or not np.isfinite(lp).all():
        np.nan_to_num(lp, copy=False, nan=_FMAX, posinf=_FMAX)
        np.minimum(lp, _FMAX, out=lp)
        if warnings is not None and OVERFLOW_WARNING not in warnings:
            warnings.append(OVERFLOW_WARNING)
    if lp.min() < _FTINY:
        np.maximum(lp, _FTINY, out=lp)
        if warnings is not None and UNDERFLOW_WARNING not in warnings:
            warnings.append(UNDERFLOW_WARNING)
    return lp.astype(np.float32)


def validate_overrides(
    params: dict[str, Any], param_keys: Iterable[str], allow: Iterable[str] = ()
) -> None:
    """Raise ValueError if `params` has a key outside param_keys (plus `allow`)."""
    ok = set(param_keys) | set(allow)
    unknown = sorted(set(params) - ok)
    if unknown:
        raise ValueError(f"unknown engine params {unknown}; allowed: {sorted(set(param_keys))}")


def annualised(sigma_daily: float, ppy: int) -> float:
    """Daily volatility -> annualised volatility."""
    return float(sigma_daily) * float(np.sqrt(ppy))
