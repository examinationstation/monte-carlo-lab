"""Causal position sizing. Every value at row t uses data up to the CLOSE of row t only.

  fixed       size = target
  (defaults: SIZING_DEFAULTS, matching schemas.BacktestRequest.sizing_params)
  vol_target  size = target * min(1, target_vol / realised_vol); realised_vol = annualised std of
              close-to-close simple returns over `lookback` rows (NaN during warm-up -> flat)
  kelly       size = sign(target) * clip(mu / var, 0, cap) where mu, var are the mean and variance
              (ddof=1) of the trailing `lookback` per-bar asset returns (signal-agnostic).
              A non-positive trailing mean gives 0 (flat); warm-up -> flat
  half_kelly  0.5 * kelly
Result is clipped to [-1, 1].
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

SIZING_DEFAULTS: dict[str, dict[str, float]] = {
    "fixed": {},
    "vol_target": {"target_vol": 0.15, "lookback": 63},
    "kelly": {"lookback": 252, "cap": 1.0},
    "half_kelly": {"lookback": 252, "cap": 1.0},
}
DEFAULTS = SIZING_DEFAULTS


def _params(sizing: str, sizing_params: dict | None) -> dict[str, Any]:
    if sizing not in DEFAULTS:
        raise ValueError(f"unknown sizing '{sizing}'; choose from {sorted(DEFAULTS)}")
    p = dict(DEFAULTS[sizing])
    for k, v in (sizing_params or {}).items():
        if k not in p:
            raise ValueError(f"unknown sizing param '{k}' for '{sizing}'")
        p[k] = v
    return p


def apply_sizing(frame: pd.DataFrame, target: pd.Series, sizing: str,
                 sizing_params: dict | None, ppy: int) -> pd.Series:
    p = _params(sizing, sizing_params)
    t = target.reindex(frame.index).astype(float).fillna(0.0)
    if sizing == "fixed":
        return t.clip(-1.0, 1.0)
    if "lookback" in p:
        lbv = p["lookback"]
        if isinstance(lbv, bool) or int(lbv) != lbv or not (2 <= lbv <= 2520):
            raise ValueError("lookback must be an integer in [2, 2520]")
    if "target_vol" in p and not (0 < float(p["target_vol"]) <= 2):
        raise ValueError("target_vol must be in (0, 2]")
    if "cap" in p and not (0 < float(p["cap"]) <= 1):
        raise ValueError("cap must be in (0, 1]")
    if sizing == "fixed":
        return t.clip(-1.0, 1.0)
    lb = int(p["lookback"])
    ret = frame["adj_close"].astype(float).pct_change(fill_method=None)
    ret = ret.replace([np.inf, -np.inf], np.nan)
    if sizing == "vol_target":
        vol = ret.rolling(lb, min_periods=lb).std() * np.sqrt(ppy)
        scale = (float(p["target_vol"]) / vol).where(vol > 0).clip(upper=1.0)
        scale = scale.fillna(0.0)
        return (t * scale).clip(-1.0, 1.0)
    mu = ret.rolling(lb, min_periods=lb).mean()
    var = ret.rolling(lb, min_periods=lb).var()
    k = (mu / var).where(var > 0).clip(lower=0.0, upper=float(p["cap"])).fillna(0.0)
    if sizing == "half_kelly":
        k = 0.5 * k
    return (np.sign(t) * k).clip(-1.0, 1.0)
